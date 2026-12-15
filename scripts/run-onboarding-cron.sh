#!/usr/bin/env bash
set -euo pipefail

# OPS-04: Secure runtime wrapper for /api/cron/onboarding-drip
# - Reads CRON_SECRET at runtime from ENV_FILE (never embedded in crontab)
# - Prevents overlapping runs with an atomic lock directory
# - Applies connect/request timeouts and logs only non-PII status lines

ENV_FILE="${ENV_FILE:-/home/hottn/htdocs/hottn.com/.env.local}"
CRON_URL="${CRON_URL:-https://hottn.com/api/cron/onboarding-drip}"
LOCK_DIR="${LOCK_DIR:-/tmp/hottn-onboarding-cron.lock}"
LOG_FILE="${LOG_FILE:-}"

log_msg() {
  local line
  line="$(date -u '+%Y-%m-%dT%H:%M:%SZ') [onboarding-cron] $1"
  if [ -n "$LOG_FILE" ]; then
    mkdir -p "$(dirname "$LOG_FILE")"
    printf '%s\n' "$line" >> "$LOG_FILE"
  else
    printf '%s\n' "$line"
  fi
}

if [ ! -f "$ENV_FILE" ]; then
  log_msg "ERROR env file not found"
  exit 1
fi

CRON_SECRET="$(grep -m1 '^CRON_SECRET=' "$ENV_FILE" | cut -d= -f2- | tr -d '\r' || true)"
if [ -z "$CRON_SECRET" ]; then
  log_msg "ERROR CRON_SECRET missing in env file"
  exit 1
fi

# Atomic overlap protection (portable across Linux and macOS)
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  if [ -f "$LOCK_DIR/pid" ]; then
    old_pid="$(cat "$LOCK_DIR/pid" 2>/dev/null || true)"
    if [ -n "$old_pid" ] && kill -0 "$old_pid" 2>/dev/null; then
      log_msg "SKIP previous run still active (pid=$old_pid)"
      exit 0
    fi
  fi
  rm -rf "$LOCK_DIR"
  mkdir "$LOCK_DIR"
fi

printf '%s\n' "$$" > "$LOCK_DIR/pid"
trap 'rm -rf "$LOCK_DIR"' EXIT

BODY_FILE="$(mktemp)"
trap 'rm -f "$BODY_FILE"; rm -rf "$LOCK_DIR"' EXIT

HTTP_CODE="$(
  curl -sS -o "$BODY_FILE" -w '%{http_code}' \
    --connect-timeout 10 \
    --max-time 30 \
    -H "Authorization: Bearer ${CRON_SECRET}" \
    "$CRON_URL" || printf '000'
)"

if [ "$HTTP_CODE" = "200" ]; then
  log_msg "OK status=200"
  exit 0
fi

log_msg "FAILED status=${HTTP_CODE}"
exit 1
