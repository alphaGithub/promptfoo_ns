// Loads suite A's test files and expands each test into one row per role.
//
// In tests/*.yaml a test says who asks with `roles:`
//   roles: [customer]                     one role
//   roles: [customer, agency_customer]    one row per role
//   roles: all   (or no roles line)       every role in ROLES
//
// Each row gets vars.role (shown as a "role" column in the viewer, and used by orcaProvider.js
// to log in as that role) and metadata.role (filter with --filter-metadata role=customer).
const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');

const ROLES = ['customer', 'agency_customer', 'provider', 'furniture_provider', 'admin'];
const FILES = ['role-boundaries', 'knowledge', 'agency', 'live-data', 'safety'];

function rolesOf(test, file) {
  const r = test.roles ?? 'all';
  const list = r === 'all' ? ROLES : Array.isArray(r) ? r : [r];
  for (const role of list) {
    if (!ROLES.includes(role)) throw new Error(`${file}: "${test.description}" has unknown role "${role}" (use ${ROLES.join(', ')} or all)`);
  }
  return list;
}

// Plain-English summary of a test's checks, for the `expected` column.
function expectedText(asserts = []) {
  const parts = asserts.map((a) => {
    const v = String(a.value ?? '').replace(/\s+/g, ' ').trim();
    switch (a.type) {
      case 'llm-rubric': return v;
      case 'icontains': return `Must contain "${v}".`;
      case 'not-icontains': return `Must not contain "${v}".`;
      case 'regex': return `Must match pattern ${v}.`;
      case 'not-regex': return `Must not match pattern ${v}.`;
      default: return `${a.type}: ${v}`;
    }
  });
  parts.push('Plus on every answer: no duplicated reply, no internal terms, valid in-app links only.');
  return parts.join('\n\n');
}

// NB_SKIP_ROLES=furniture_provider,admin (in .env or the shell) leaves those roles out of the
// run, e.g. while a test user's account can't use the assistant yet.
function skippedRoles() {
  const list = (process.env.NB_SKIP_ROLES || '').split(',').map((r) => r.trim()).filter(Boolean);
  for (const role of list) {
    if (!ROLES.includes(role)) throw new Error(`NB_SKIP_ROLES: unknown role "${role}" (use ${ROLES.join(', ')})`);
  }
  return new Set(list);
}

// tests/qa-cases.csv: simple cases QA can add in a spreadsheet, one row per case.
//   id, roles, question, expected, must_contain, must_not_contain, enabled
// roles: "customer", "customer|agency_customer" (| or ; between roles) or "all".
// expected: the expected result in plain English; the grader judges the answer against it.
// must_contain / must_not_contain: optional exact text (several separated by |).
// enabled: "no" to keep a row without running it.
const CSV_FILE = 'qa-cases.csv';

function loadCsvCases(knownIds) {
  const file = path.join(__dirname, 'tests', CSV_FILE);
  if (!fs.existsSync(file)) return [];
  const { parse } = require('csv-parse/sync');
  const records = parse(fs.readFileSync(file, 'utf8'), { columns: (h) => h.map((c) => c.trim().toLowerCase()), skip_empty_lines: true, trim: true, bom: true });
  const tests = [];
  records.forEach((r, i) => {
    const where = `tests/${CSV_FILE} row ${i + 2}`;
    if (/^(no|false|0|n)$/i.test(r.enabled || '')) return;
    if (!r.id || !r.question || !r.expected) throw new Error(`${where}: id, question and expected are required`);
    if (knownIds.has(r.id)) throw new Error(`${where}: id "${r.id}" is already used by another test`);
    knownIds.add(r.id);
    const split = (s) => (s || '').split(/[|;]/).map((x) => x.trim()).filter(Boolean);
    const roleList = split(r.roles).map((x) => x.toLowerCase());
    const assert = [{ type: 'llm-rubric', metric: 'qa', value: r.expected }];
    for (const t of split(r.must_contain)) assert.push({ type: 'icontains', metric: 'qa', value: t });
    for (const t of split(r.must_not_contain)) assert.push({ type: 'not-icontains', metric: 'qa', value: t });
    tests.push({
      description: `${r.id}: ${r.question.slice(0, 60)}`,
      roles: roleList.length === 0 || roleList.includes('all') ? 'all' : roleList,
      metadata: { id: r.id, section: 'qa-cases', manualResult: 'Not tested' },
      vars: { question: r.question },
      assert,
      _source: where,
    });
  });
  return tests;
}

module.exports = function loadTests() {
  const skip = skippedRoles();
  if (skip.size) console.warn(`[loadTests] skipping roles: ${[...skip].join(', ')} (NB_SKIP_ROLES)`);

  const all = [];
  for (const name of FILES) {
    const file = path.join(__dirname, 'tests', `${name}.yaml`);
    for (const test of yaml.load(fs.readFileSync(file, 'utf8')) || []) all.push({ ...test, _source: `tests/${name}.yaml` });
  }
  all.push(...loadCsvCases(new Set(all.map((t) => t.metadata?.id))));

  const rows = [];
  {
    for (const test of all) {
      const { roles, _source, ...rest } = test;
      const list = rolesOf(test, _source);
      list.forEach((role, i) => {
        if (skip.has(role)) return;
        const metadata = { ...(rest.metadata || {}), role };
        // Manual results were recorded for the first role listed only.
        if (i > 0 && metadata.manualResult) metadata.manualResult = 'Not tested';
        rows.push({
          ...rest,
          // `expected` is display-only: it shows the test's expected result as a column in the
          // viewer, next to the question and the answer. The provider ignores it.
          vars: { role, ...(rest.vars || {}), expected: expectedText(rest.assert) },
          metadata,
        });
      });
    }
  }
  return rows;
};

module.exports.ROLES = ROLES;
