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

module.exports = function loadTests() {
  const skip = skippedRoles();
  if (skip.size) console.warn(`[loadTests] skipping roles: ${[...skip].join(', ')} (NB_SKIP_ROLES)`);
  const rows = [];
  for (const name of FILES) {
    const file = path.join(__dirname, 'tests', `${name}.yaml`);
    const tests = yaml.load(fs.readFileSync(file, 'utf8')) || [];
    for (const test of tests) {
      const { roles, ...rest } = test;
      const list = rolesOf(test, `tests/${name}.yaml`);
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
