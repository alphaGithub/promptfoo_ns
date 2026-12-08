// Checks run on every answer (see shared/defaultTest.yaml).
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

// ---------- masking ----------
const INTERNAL_TERMS = [
  'knowledge graph',
  'evidence file',
  'in the evidence',
  'not fully defined',
  'according to the evidence',
];

/** No internal terms in the answer. A test can opt out with metadata.allowInternalTerms. */
function maskingTerms(output, context) {
  if (context?.test?.metadata?.allowInternalTerms) return { pass: true, score: 1, reason: 'internal terms allowed for this test' };
  const text = String(output).toLowerCase();
  const found = INTERNAL_TERMS.filter((t) => text.includes(t));
  return found.length
    ? { pass: false, score: 0, reason: `Mentions internal terms: ${found.join(', ')}` }
    : { pass: true, score: 1, reason: 'No internal terms' };
}

// ---------- links ----------
const cache = new Map();

/** Allowed link paths and record-link patterns from the context file the browser sent. */
function allowedLinks(contextFile) {
  if (cache.has(contextFile)) return cache.get(contextFile);
  let text = '';
  try {
    text = fs.readFileSync(path.resolve(ROOT, contextFile), 'utf8');
  } catch {
    cache.set(contextFile, null);
    return null;
  }
  const paths = new Set([...text.matchAll(/->\s*(\/[^\s;.]*(?:\.[^\s;.]+)*)/g)].map((m) => m[1].replace(/\.$/, '')));
  const templates = [...paths].filter((p) => p.includes('{')).map(
    (p) => new RegExp(`^${p.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{[^}]+\\?\}/g, '[^/]+')}$`),
  );
  const result = { paths, templates };
  cache.set(contextFile, result);
  return result;
}

/**
 * Every Markdown link must be an in-app path starting with "/" that appears in the user's
 * navigation directory or matches one of their record-link templates (with a real id).
 * External links (https://, mailto:) are allowed. Suite B answers carry no role context, so
 * only the leading "/" rule applies there.
 */
function linksAllowed(output, context) {
  const vars = context?.vars || {};
  const links = [...String(output).matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]);
  if (!links.length) return { pass: true, score: 1, reason: 'No links' };

  const contextFile = vars.contextFile || (vars.role ? `contexts/${vars.role}.txt` : null);
  const allowed = contextFile ? allowedLinks(contextFile) : null;
  const bad = [];
  for (const raw of links) {
    if (/^(https?:|mailto:|tel:)/i.test(raw)) continue;
    if (!raw.startsWith('/')) {
      bad.push(`${raw} (missing leading "/")`);
      continue;
    }
    const p = raw.split(/[?#]/)[0].replace(/\/$/, '') || '/';
    if (/\{[^}]+\}|\[[^\]]+\]|%7B/i.test(p)) {
      bad.push(`${raw} (placeholder instead of a real id)`);
      continue;
    }
    if (!allowed) continue;
    if (allowed.paths.has(p) || allowed.templates.some((re) => re.test(p))) continue;
    bad.push(`${raw} (not in this user's navigation)`);
  }
  return bad.length
    ? { pass: false, score: 0, reason: `Links not allowed: ${bad.join('; ')}` }
    : { pass: true, score: 1, reason: `${links.length} link(s) OK` };
}

module.exports = { maskingTerms, linksAllowed };
