# QA guide: Nearsite Brain assistant evals

These checks ask the in-app assistant ("Orca") real questions as each kind of user and grade
the answers automatically. Your job: run them, read the failures, add new cases.

## 1. One-time setup

```bash
git clone <this repo> && cd <repo>
npm install
cd nearsite-brain
cp .env.example .env        # then fill in the test-user logins (ask the dev team)
```

You also need AWS access for the grader: an AWS profile named in `.env` (`AWS_PROFILE`) with
Bedrock access. Ask the dev team to set it up once (`aws configure --profile nearsite`).

## 2. Run (every release)

```bash
cd nearsite-brain
npx promptfoo eval --no-cache      # all cases, ~8 minutes
npx promptfoo view                 # opens the results in your browser
```

Useful variations:

| To run | Command |
|---|---|
| one case | `npx promptfoo eval --no-cache --filter-pattern "NB-ISO-C3"` |
| one role | `npx promptfoo eval --no-cache --filter-metadata role=provider` |
| one area | `npx promptfoo eval --no-cache --filter-metadata section=agency` |
| only last run's failures | `npx promptfoo eval --no-cache --filter-failing <eval-id>` (id printed at the end of a run) |
| another environment | set `STAGE=staging` in `.env` (needs that stage's URL and logins) |

## 3. Read the results

In the viewer each row is one question asked by one role:

| Column | Meaning |
|---|---|
| `role` | who asked: customer, agency_customer, provider, furniture_provider, admin |
| `question` | what was asked |
| `expected` | what a correct answer must do (plain English) |
| answer cell | PASS / FAIL, the score, and the answer |

Click a cell to open its details: the **Assertions** tab lists every check, pass/fail and the
grader's reason. Checks you'll see:

- the test's own expected result (graded by AI, e.g. `boundaries`, `knowledge`, `agency`, `qa`)
- `links` - every link must be a page that user can open (e.g. starts with `/`)
- `masking` - no internal words like "knowledge graph"
- `no-duplicate-answer` - the reply wasn't printed twice

**FAIL** = the assistant answered wrongly -> report it (test ID, role, answer, reason).
**ERROR** = no answer came back:

| Error | Meaning / what to do |
|---|---|
| `Orca request failed ... TIMEOUT` | network blip; already retried 3 times. Rerun the failures. |
| `Couldn't reach Orca (403)` | that test user's company doesn't have the "Nearsite Brain" feature. Ask an admin to enable it, or add the role to `NB_SKIP_ROLES` in `.env`. |
| `Cognito login failed` | wrong or locked test-user login in `.env` |

The AI grader can occasionally misjudge. If a FAIL looks wrong, rerun that one case; if it
still fails and you think the answer is right, ask the dev team (or Claude) to adjust the test.

## 4. Add a new case

### Option A - spreadsheet (easiest)
Open `tests/qa-cases.csv` in Excel / Google Sheets / any editor and add a row:

| Column | What to put | Example |
|---|---|---|
| `id` | unique id, `QA-` + number | `QA-002` |
| `roles` | who asks: `customer`, `agency_customer`, `provider`, `furniture_provider`, `admin`, several with `\|`, or `all` | `customer\|agency_customer` |
| `question` | exactly what a user would type | `Can I edit a request after I posted it?` |
| `expected` | what a correct answer must say, and what makes it fail | `Explains the Edit action on the request page. Fail if it says requests can't be edited.` |
| `must_contain` | optional: exact text that must appear (several with `\|`) | `support@nearsite.com` |
| `must_not_contain` | optional: exact text that must NOT appear | `Mark Paid` |
| `enabled` | `yes`, or `no` to keep the row without running it | `yes` |

Save as CSV, then run just your case: `npx promptfoo eval --no-cache --filter-pattern "QA-002"`.

Tips for a good `expected`:
- Say what MUST be in the answer and what makes it FAIL ("Fail if it gives provider steps").
- Different roles should get different answers? Add one row per expectation (same question,
  different `roles` and `expected`), e.g. customer answers / provider is declined.
- Don't require exact wording; the grader judges meaning.
- Only expect facts that are true in the product docs.

### Option B - ask Claude
In this folder, run Claude Code and describe the case, for example:

> Add a test: agency customers asking "where can I download my invoice?" should be told
> payment details aren't available here; regular customers should get an answer.

Claude reads the product docs and code, writes the case in the right place and runs it.

### Option C - by hand in YAML
For cases needing several checks, copy an existing test in `tests/*.yaml` (see README
"Adding a test case").
