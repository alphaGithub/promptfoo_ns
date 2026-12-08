#!/usr/bin/env bash
# Suite B for cron: fetch real conversations from DynamoDB, then grade them.
#
#   scripts/run-conversation-eval.sh [DAYS_BACK] [SAMPLE_RATE]
#     DAYS_BACK    how many past days to cover, ending yesterday (default 1 = yesterday only)
#     SAMPLE_RATE  percent of conversations to grade (default 20)
#   STAGE comes from .env or the environment.
#
# Example crontab (daily 02:30, staging and prod, 20%):
#   30 2 * * * cd /path/to/nearsite-brain && STAGE=prod    scripts/run-conversation-eval.sh 1 20 >> logs/cron.log 2>&1
#   45 2 * * * cd /path/to/nearsite-brain && STAGE=staging scripts/run-conversation-eval.sh 1 20 >> logs/cron.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/.."

DAYS_BACK="${1:-1}"
SAMPLE_RATE="${2:-20}"
END_DATE="$(date -u -d 'yesterday' +%F)"
START_DATE="$(date -u -d "${DAYS_BACK} days ago" +%F)"
# shellcheck disable=SC1091
STAGE="${STAGE:-$(grep -E '^STAGE=' .env 2>/dev/null | cut -d= -f2)}"
export STAGE
OUT="data/conversations-${STAGE}.json"

mkdir -p results logs
echo "[$(date -u +%FT%TZ)] stage=${STAGE} ${START_DATE}..${END_DATE} sample=${SAMPLE_RATE}%"

set +e
node scripts/fetch-conversations.js --start-date "$START_DATE" --end-date "$END_DATE" \
  --sample-rate "$SAMPLE_RATE" --out "$OUT"
rc=$?
set -e
if [ "$rc" -eq 2 ]; then echo "no conversations in range - nothing to grade"; exit 0; fi
if [ "$rc" -ne 0 ]; then exit "$rc"; fi

# Results are saved to promptfoo's local DB (see `npx promptfoo view`) and as JSON.
# promptfoo exits 100 when some answers fail the checks: that's a finding, not a cron failure.
# Any other non-zero exit (credentials, Bedrock, bad file) is a real error.
set +e
npx promptfoo eval -c conversations.promptfooconfig.yaml -t "$OUT" --no-cache --no-table \
  --description "conversations ${STAGE} ${START_DATE}..${END_DATE} ${SAMPLE_RATE}%" \
  -o "results/conversations-${STAGE}-${START_DATE}_${END_DATE}.json"
rc=$?
set -e
if [ "$rc" -eq 100 ]; then echo "done - some answers failed checks (see results/ or promptfoo view)"; exit 0; fi
exit "$rc"
