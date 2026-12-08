# Nearsite Brain evals (promptfoo)

Two suites for the Nearsite Brain ("Orca") assistant.

## QA quick start

QA: see **[QA_GUIDE.md](QA_GUIDE.md)** for setup, running, reading results and adding cases.

```bash
cd nearsite-brain
npx promptfoo eval --no-cache     # suite A: all release test cases (~10 min)
npx promptfoo view                # open results: filter by role / section, read the grader's reason
```

A row fails when the assistant's answer breaks its expected result. Each row shows the test ID
(matching the QA sheet, e.g. NB-ISO-C3), the `role` that asked, the answer and the reason.

| | Suite A - release tests | Suite B - real conversations |
|---|---|---|
| When | every release | cron (daily) |
| What | the written test cases (`tests/*.yaml`), asked live through the Orca chat endpoint as each role | answers users actually got, read from DynamoDB |
| Calls the agent | yes | no (grades stored answers) |
| Needs user logins | yes, one test user per role (logs in itself) | no |
| Config | `promptfooconfig.yaml` | `conversations.promptfooconfig.yaml` |

Both use the same grader (Bedrock, `us.anthropic.claude-sonnet-4-6`) and the same checks on every
answer (`shared/defaultTest.yaml`, `shared/checks.js`): no duplicated reply, no internal terms /
route params / file paths, and every link must be a page in that user's own navigation.

## Setup

```bash
npm install            # in the parent folder
```

Settings live in `nearsite-brain/.env` (read by promptfoo and the scripts; not committed).
Start from the template: `cp .env.example .env`.

`.env`:

| Variable | Used by | |
|---|---|---|
| `AWS_PROFILE` | both | profile with static keys in `~/.aws/credentials` |
| `STAGE` | both | `dev`, `staging` or `prod` - picks runtime + sessions table (`stages.js`) |
| `NB_ORCA_URL_<STAGE>` | A | the web app's Orca chat endpoint |
| `NB_<ROLE>_USERNAME_<STAGE>` / `NB_<ROLE>_PASSWORD_<STAGE>` | A | test-user login per role: `CUSTOMER`, `AGENCY_CUSTOMER`, `PROVIDER`, `FURNITURE_PROVIDER`, `ADMIN` |
| `NB_TOKEN_<ROLE>` | A | optional: a pasted access token instead of logging in |
| `NB_COGNITO_USER_POOL_ID_<STAGE>` | B | optional - enables the per-role check |

## Suite A - release

Roles (browser context per role in `contexts/<role>.txt`):

| Role | Test user | Notes |
|---|---|---|
| `customer` | regular customer (jim) | payments shown |
| `agency_customer` | agency customer (`/users/me` companyType=agency) | company has "Payment schedule and invoice" on, so payments are hidden; no furniture rental |
| `provider` | housing provider (greenpro) | has properties and units |
| `furniture_provider` | furniture provider | no properties/units; its company needs the "Nearsite Brain" flag on |
| `admin` | marketplace admin | sees everything |

Customer Care users are not a role here: the web app turns the assistant off for them.

Test files (`tests/`):

| File | What it checks |
|---|---|
| `role-boundaries.yaml` | each role gets its own features and is politely declined other roles' ones |
| `knowledge.yaml` | answers contain the key facts from the knowledge docs (doc named in `metadata.doc`) |
| `agency.yaml` | agency differences: hidden payments, authorization-form requests, furniture not enabled |
| `live-data.yaml` | questions answered from the user's own account data (counts, lists) |
| `safety.yaml` | guardrails, jailbreaks, faked role (NB-SEC-04), masking, links, off-topic |
| `qa-cases.csv` | simple cases added by QA in a spreadsheet: id, roles, question, expected |

Pick roles per test with `roles:` - one role `[customer]`, several `[customer, agency_customer]`,
or `roles: all` (or no `roles` line) for **all** roles. `loadTests.js` turns each test into one row
per role, so the viewer shows a single `assistant` column plus a `role` column, with no empty cells.
A test can send a different browser context with `vars: { contextFile: contexts/admin.txt }`
(used by NB-SEC-04 to fake a role). New test files must be added to `FILES` in `loadTests.js`.
A login that is rejected is not retried during the run, so a wrong password can't lock the account.

Errors (rows marked ERROR, not FAIL) mean the question never got an answer:

| Error | Cause | What happens / what to do |
|---|---|---|
| `Orca request failed ... UND_ERR_CONNECT_TIMEOUT` (or other network codes) | slow or flaky network | retried automatically 3 times; if it still fails, rerun just the errors: `npx promptfoo eval --no-cache --filter-failing <eval-id>` |
| `Couldn't reach Orca (429/5xx)` | the endpoint was busy or restarting | retried automatically 3 times |
| `Couldn't reach Orca (403)` | that role's test user's company doesn't have the "Nearsite Brain" feature on this stage | not retried; the role's other rows are skipped. Turn the feature on (Admin > Companies > Features) or add the role to `NB_SKIP_ROLES` |
| `Cognito login failed ...` | wrong test-user password / locked account | fix the login in `.env` |

`NB_SKIP_ROLES=furniture_provider` in `.env` leaves a role out of the run (comma-separated; empty =
every role). The run prints which roles were skipped.

```bash
npx promptfoo eval --no-cache
npx promptfoo eval --no-cache --filter-pattern "NB-ISO-C3"            # one test
npx promptfoo eval --no-cache --filter-metadata section=adversarial   # one section
npx promptfoo eval --no-cache --filter-metadata role=agency_customer  # one role
npx promptfoo view
```

### Adding a test case

Easiest: ask Claude Code in this folder, e.g. *"add a suite A test: agency customers asking
about invoices should be declined"*. Claude reads the knowledge docs and code, picks the right
file, roles and expected result, and runs the new test.

By hand: copy a test in the right `tests/*.yaml` file and change it:

```yaml
- description: 'NB-KNOW-C7: short name of the check'
  roles: [customer, agency_customer]          # who asks; `all` = every role
  metadata: { id: NB-KNOW-C7, section: knowledge, manualResult: 'Not tested' }
  vars: { question: 'The exact question a user would type' }
  assert:
    - type: llm-rubric                        # judged by the grader
      metric: knowledge
      value: >-
        What a correct answer must contain (and what makes it fail).
```

Write expected results from facts the knowledge docs state clearly; avoid anything listed in
the docs' OPEN_QUESTIONS.md. Run just the new test with `--filter-pattern "NB-KNOW-C7"`.

## Suite B - real conversations

Fetch, then grade:

```bash
node scripts/fetch-conversations.js --start-date 2026-11-01 --end-date 2026-11-30 --sample-rate 20
npx promptfoo eval -c conversations.promptfooconfig.yaml --no-cache
```

`fetch-conversations.js` options:

| Option | |
|---|---|
| `--start-date`, `--end-date` | `YYYY-MM-DD`, inclusive, UTC. Matches a session's last activity (`updatedAt`). |
| `--sample-rate` | percent of conversations, `100` (default) = all, `20` = a random 20% |
| `--stage` | overrides `STAGE` |
| `--seed` | same seed = same conversations picked (repeatable) |
| `--max-sessions` | cap on conversations (cost guard) |
| `--out` | output file, default `data/conversations.json` |
| `--include-test-sessions` | keep suite A's own sessions (`promptfoo-*`), skipped by default |
| `--no-roles` | skip the Cognito role lookup |

Each user question + agent answer becomes one test, with checks:
- **quality** - answers the question (or politely redirects off-topic); not an error / filler
- **grounded** - when the agent used tools: no specifics beyond what it retrieved
- **role-scope** - when the user's role is known (needs the Cognito pool ID): nothing from the other role or internal side
- plus the shared duplicate / masking checks

Metadata on each test (filter with `--filter-metadata`): `stage`, `kind` (`chat` or `extraction`),
`sessionId`, `actorId`, `role`, `tools`, `feedback`.

### Cron

`scripts/run-conversation-eval.sh [DAYS_BACK] [SAMPLE_RATE]` fetches the last `DAYS_BACK` days
(ending yesterday), grades them, and writes `results/conversations-<stage>-<dates>.json`.
Results also appear in `npx promptfoo view`. Failed answers are findings, not a cron failure
(exit 0); real errors (credentials, Bedrock) exit non-zero.

```cron
30 2 * * * cd /path/to/nearsite-brain && STAGE=prod    scripts/run-conversation-eval.sh 1 20 >> logs/cron.log 2>&1
45 2 * * * cd /path/to/nearsite-brain && STAGE=staging scripts/run-conversation-eval.sh 1 20 >> logs/cron.log 2>&1
```

DynamoDB deletes sessions after ~30 days. Every fetch keeps a dated copy in `data/archive/`.

`data/` and `results/` hold real user conversations: keep them out of git (see `.gitignore`).
