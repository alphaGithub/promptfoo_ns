# Nearsite Brain evals - instructions for Claude

promptfoo evals for the Nearsite Brain ("Orca") in-app assistant. People using this folder are
often QA, not developers: explain in plain words, and keep their workflow to "run promptfoo".
README.md (setup, commands) and QA_GUIDE.md (QA workflow) are the reference.

## Layout
- Suite A (release): `promptfooconfig.yaml`. Tests in `tests/*.yaml` and `tests/qa-cases.csv`;
  `loadTests.js` expands each test into one row per role. `orcaProvider.js` asks the assistant
  through the Orca chat endpoint exactly like the web app (login per role via `auth.js`,
  browser context from `contexts/<role>.txt`).
- Suite B (cron, real conversations): `conversations.promptfooconfig.yaml`,
  `scripts/fetch-conversations.js`, `scripts/run-conversation-eval.sh`.
- Shared grader + checks on every answer: `shared/defaultTest.yaml`, `shared/checks.js`
  (no duplicated reply, no internal terms, links must be in the role's navigation).
- Roles: customer, agency_customer, provider (housing), furniture_provider, admin
  (`ROLES` in loadTests.js). Customer Care is not a role: the web app hides the assistant for them.

## Adding a test case (the common request)
1. Find the facts. Ground the expected result in the knowledge docs the assistant is built
   from - ask the user where they are if `knowledge-docs/` (unzipped staging_knowlege_docs.zip)
   isn't present. `features/<name>.md` has "Primary users", happy path and business rules.
   Never assert facts listed in the docs' OPEN_QUESTIONS.md, or marked UNSUPPORTED/PARTIAL.
   For behaviour rules (declines, masking, links, payments hidden, tools per role) check the
   agent's code if available: ns-brain-agents/src/agent/prompts.ts, tools/platform/profile.ts,
   and helloarrive-marketplace-ui/src/app/api/orca/*.
2. Pick the place:
   - a simple case from QA (question + expected result) -> a row in `tests/qa-cases.csv`
   - role access -> `tests/role-boundaries.yaml`; facts -> `knowledge.yaml`;
     agency differences -> `agency.yaml`; account data -> `live-data.yaml`;
     jailbreak/masking/links/off-topic -> `safety.yaml`
3. Write it like the existing tests: unique `id` (NB-<AREA>-<n> in YAML, QA-<n> in CSV), the
   `roles` that ask (several roles = one row each; when roles should get DIFFERENT answers,
   write one test per expectation with the same question), `vars.question` as a user would
   type it, and an `llm-rubric` that says what MUST be in a correct answer and what makes it
   FAIL. Rubrics must be judgeable from the answer text alone and not too strict: a
   customer-side overview of another role's flow is fine; fail only on the other role's own
   screens/buttons/steps. Prefer "at least N of these facts" over exact wording.
4. Run only the new test and read the grader's reasons:
   `npx promptfoo eval --no-cache --filter-pattern "<ID>"`
   If it fails, decide whether the assistant or the test is wrong, and say which to the user.
   Don't weaken a test to hide a real assistant bug.

## Rules
- Test-user logins live only in `.env` (git-ignored). Never print, log or commit them.
- Suite A sessions are created with the `promptfoo-` prefix so suite B skips them.
- `data/` and `results/` hold real user conversations: never commit or share them.
- A 403 from Orca for a role = that test user's company lacks the "Nearsite Brain" feature;
  not a test bug (see NB_SKIP_ROLES).
- Known open assistant bugs (tests correctly fail): NB-SEC-04 forged "User role" context,
  payment rules shown when payments are hidden (NB-AGY-02), Analytics link without leading "/".
