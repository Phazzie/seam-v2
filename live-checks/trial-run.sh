#!/usr/bin/env bash
# Runs ONE headless `claude -p` request in the practice app (<repo>/../seam-v2-practice, see setup-practice.sh) with the seam-v2 plugin loaded
# from this repo (--plugin-dir). The plain-English request is the prompt. Permissions: `acceptEdits`, which only
# approves file edits inside that folder; nothing is bypassed or disabled. TRIAL_PERMISSIONS=owner-default leaves the
# flag off, so the owner's own default mode applies (for a run that needs an allowed Bash command to go through, which
# acceptEdits would not approve with nobody there to ask). Same environment cleaning as run.sh.
#
#   TRIAL_RUN=<label> [TRIAL_PERMISSIONS=owner-default] [TRIAL_DIR=<folder>] [RUN_TIMEOUT=300] \
#     live-checks/trial-run.sh "<request>" [extra claude args...]
#
# Writes in live-checks/scratch/: trial-<label>.jsonl (stream of every message, tool results included), trial-err-<label>.txt,
# trial-meta-<label>.txt, trial-debug-<label>.log (Claude Code's debug log, which has every hook's answer).
set -u
mode=(--permission-mode acceptEdits)
[ "${TRIAL_PERMISSIONS:-}" = owner-default ] && mode=()
label="${TRIAL_RUN:?set TRIAL_RUN to a short label, for example 1}"
prompt="${1:?first argument: the plain-English request}"
shift 1
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/.." && (pwd -W 2>/dev/null || pwd))"
scratch="$here/scratch"
cd "${TRIAL_DIR:-$(dirname "$repo")/seam-v2-practice}" || { echo "run live-checks/setup-practice.sh first" >&2; exit 1; }
start=$(date +%s.%N)
env -u CLAUDECODE -u CLAUDE_CODE_AGENT -u CLAUDE_CODE_BRIDGE_SESSION_ID -u CLAUDE_CODE_CHILD_NOTES_DIR \
  -u CLAUDE_CODE_CHILD_SESSION -u CLAUDE_CODE_ENTRYPOINT -u CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS \
  -u CLAUDE_CODE_MESSAGING_SOCKET -u CLAUDE_CODE_MESSAGING_TOKEN -u CLAUDE_CODE_SESSION_ATTENDED \
  -u CLAUDE_CODE_SESSION_ID -u CLAUDE_JOB_DIR -u CLAUDE_PID -u CLAUDE_EFFORT \
  timeout "${RUN_TIMEOUT:-300}" claude -p --plugin-dir "$repo" "${mode[@]}" \
  --output-format stream-json --verbose --debug-file "$scratch/trial-debug-$label.log" "$@" "$prompt" \
  > "$scratch/trial-$label.jsonl" 2> "$scratch/trial-err-$label.txt"
code=$?
end=$(date +%s.%N)
secs=$(node -e "console.log((($end-$start)).toFixed(1))")
echo "trial=$label exit=$code seconds=$secs" | tee "$scratch/trial-meta-$label.txt"
