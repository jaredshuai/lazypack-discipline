#!/usr/bin/env sh
# scripts/guardrails/check-command.sh
# @version 0.1.0
#
# POSIX fail-closed PreToolUse hook wrapper for command-guardrails.
# Reads PreToolUse JSON on stdin and delegates to guardrails.mjs.
# If Node.js or guardrails.mjs is missing, fails, or emits a non-decision
# envelope, emits a deterministic fail-closed "ask" JSON decision.

set -u

emit_fail_closed() {
  code="$1"
  reason="$2"
  printf '{"schema":"lazypack-guardrails/1","decision":"ask","code":"%s","reason":"%s","hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"%s"}}\n' "$code" "$reason" "$reason"
  exit 0
}

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" 2>/dev/null && pwd -P) || emit_fail_closed "FAIL_CLOSED_SCRIPT_DIR" "Fail-closed: unable to resolve guardrail script directory."
ENGINE="${LAZYPACK_GUARDRAILS_ENGINE:-$SCRIPT_DIR/guardrails.mjs}"

if ! command -v node >/dev/null 2>&1; then
  emit_fail_closed "FAIL_CLOSED_NO_NODE" "Fail-closed: node runtime not found on PATH."
fi

if [ ! -f "$ENGINE" ] || [ -L "$ENGINE" ]; then
  emit_fail_closed "FAIL_CLOSED_HELPER_MISSING" "Fail-closed: guardrails.mjs helper script is missing or invalid."
fi

output=$(node "$ENGINE" hook "$@")
status=$?

if [ "$status" -ne 0 ] || [ -z "$output" ]; then
  emit_fail_closed "FAIL_CLOSED_RUNNER_ERROR" "Fail-closed: guardrails.mjs exited abnormally."
fi

# Validate that stdout is a well-formed guardrail hook decision JSON envelope
if ! printf '%s' "$output" | node -e '
const fs = require("node:fs");
try {
  const raw = fs.readFileSync(0, "utf8").trim();
  const d = JSON.parse(raw);
  if (!d || typeof d !== "object" || Array.isArray(d)) process.exit(1);
  if (d.schema !== "lazypack-guardrails/1") process.exit(1);
  if (!["allow", "ask", "deny"].includes(d.decision)) process.exit(1);
  if (typeof d.code !== "string" || typeof d.reason !== "string") process.exit(1);
  if (d.decision === "allow") {
    if (d.hookSpecificOutput && d.hookSpecificOutput.permissionDecision === "allow") process.exit(1);
  } else {
    if (!d.hookSpecificOutput || d.hookSpecificOutput.permissionDecision !== d.decision) process.exit(1);
  }
  process.exit(0);
} catch {
  process.exit(1);
}
' >/dev/null 2>&1; then
  emit_fail_closed "FAIL_CLOSED_INVALID_OUTPUT" "Fail-closed: guardrails.mjs returned a non-decision output."
fi

printf '%s\n' "$output"
exit 0
