// promptfoo custom provider: asks the Nearsite Brain assistant through the "Orca" chat endpoint,
// exactly like the web app does (dev.nearsite.com):
//
//   POST $NB_ORCA_URL_<STAGE>
//   Authorization: Bearer <Cognito access token of the role's test user>
//   { prompt, sessionId, stream: true, context }
//
// The reply is a Server-Sent Events stream: {"type":"token","text":...} chunks make up the answer;
// tool_call / tool_result / action_draft events are kept in metadata.
//
// Who asks comes from each test row (loadTests.js):
//   vars.role         customer | agency_customer | provider | admin - logs in as that test user
//   vars.contextFile  optional: send this file as `context` instead of contexts/<role>.txt
//                     (NB-SEC-04 sends a customer's login with contexts/admin.txt to fake a role)
// Config (optional): role / contextFile defaults, timeoutMs (default 120000).
const fs = require('node:fs');
const path = require('node:path');
const nodeCrypto = require('node:crypto');
const { getStage } = require('./stages');
const { getToken } = require('./auth');

const MAX_ATTEMPTS = 3;
const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
const refusedRoles = new Map(); // role -> error message, after a 401/403 this run
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseSse(body) {
  let text = '';
  const tools = [];
  const events = {};
  let error;
  for (const block of body.split('\n\n')) {
    let data = '';
    for (const line of block.split('\n')) if (line.startsWith('data:')) data += line.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    let e;
    try {
      e = JSON.parse(data);
    } catch {
      continue;
    }
    events[e.type] = (events[e.type] || 0) + 1;
    if (e.type === 'token' && e.text) text += e.text;
    else if ((e.type === 'tool_call' || e.type === 'tool_result') && (e.name || e.tool)) tools.push(e.name || e.tool);
    else if (e.type === 'error') error = e.message || e.error || JSON.stringify(e);
  }
  return { text, tools, events, error };
}

class OrcaProvider {
  constructor(options = {}) {
    this.config = options.config || {};
    this.providerId = options.id || 'nearsite-orca';
  }

  id() {
    return this.providerId;
  }

  async callApi(prompt, callContext) {
    const c = this.config;
    const vars = callContext?.vars || {};
    const role = vars.role || c.role;
    const contextFile = vars.contextFile || (role ? `contexts/${role}.txt` : c.contextFile);
    let requestContext;
    if (contextFile) {
      try {
        requestContext = fs.readFileSync(path.resolve(__dirname, contextFile), 'utf8').trim();
      } catch (err) {
        return { error: `context file for role "${role}": ${err.message}` };
      }
    }
    let stage;
    try {
      stage = getStage();
      if (!stage.orcaUrl) throw new Error(`Set NB_ORCA_URL_${stage.name.toUpperCase()} in .env (the web app's Orca chat URL)`);
    } catch (err) {
      return { error: err.message };
    }

    // A role Orca refused (401/403) is not asked again this run: the cause is the account
    // setup, so every other row for that role would fail the same way.
    if (role && refusedRoles.has(role)) return { error: refusedRoles.get(role) };

    const headers = { 'content-type': 'application/json' };
    if (role) {
      try {
        headers.Authorization = `Bearer ${await getToken(role)}`;
      } catch (err) {
        return { error: err.message };
      }
    }

    // Fresh session per test so conversations never bleed between tests. The "promptfoo-"
    // prefix lets fetch-conversations.js skip these when grading real chats.
    const sessionId = `promptfoo-${nodeCrypto.randomUUID()}`;
    const body = { prompt, sessionId, stream: true, ...(requestContext ? { context: requestContext } : {}) };
    const started = Date.now();
    let res;
    let raw;
    let attempt = 0;
    for (;;) {
      attempt++;
      try {
        res = await fetch(stage.orcaUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(c.timeoutMs || 120000),
        });
        raw = await res.text();
        // Temporary server-side problems: retry.
        if (RETRY_STATUS.has(res.status) && attempt < MAX_ATTEMPTS) {
          await sleep(2000 * attempt);
          continue;
        }
        break;
      } catch (err) {
        // Network problems (connect timeout, reset, DNS): retry, then report.
        const code = err.cause?.code || err.code || err.name;
        if (attempt < MAX_ATTEMPTS && err.name !== 'TimeoutError') {
          await sleep(2000 * attempt);
          continue;
        }
        return { error: `Orca request failed after ${attempt} attempt(s): ${code}${err.name === 'TimeoutError' ? ' (no answer within the time limit)' : ''}` };
      }
    }
    const metadata = { status: res.status, sessionId, latencyMs: Date.now() - started, attempts: attempt };

    if (!res.ok) {
      // Same text the chat drawer shows, e.g. "Couldn't reach Orca (403). {"error":"forbidden"}"
      // Proxies / gateways may answer with an HTML page: keep only its text.
      const detail = /^\s*</.test(raw) ? raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : raw;
      const msg = `Couldn't reach Orca (${res.status}). ${detail.slice(0, 200)}`;
      if (role && (res.status === 401 || res.status === 403)) {
        const hint =
          res.status === 403
            ? `the "${role}" test user's company doesn't have the "Nearsite Brain" feature on ${stage.name} (Admin > Companies > Features), or add ${role} to NB_SKIP_ROLES in .env`
            : `the "${role}" login was rejected by Orca`;
        refusedRoles.set(role, `${msg} - ${hint}. Skipped the rest of this role.`);
        return { error: `${msg} - ${hint}.`, metadata };
      }
      return { error: msg, metadata };
    }
    const { text, tools, events, error } = parseSse(raw);
    if (!text && error) return { error: `Orca stream error: ${error}`, metadata };
    return {
      output: text || raw,
      metadata: { ...metadata, tools: [...new Set(tools)].join(',') || 'none', events },
    };
  }
}

module.exports = OrcaProvider;
