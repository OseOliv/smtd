#!/usr/bin/env bash
# Stop the show-me-the-design preview server for a workspace.
#
# Usage: stop-preview.sh <design-dir>
#
# Keeps the design files; removes only runtime state.

set -euo pipefail

DESIGN_DIR="${1:-}"

if [[ -z "$DESIGN_DIR" ]]; then
  printf '{"error":"Usage: stop-preview.sh <design-dir>"}\n'
  exit 1
fi

mkdir -p "$DESIGN_DIR"
DESIGN_DIR="$(cd "$DESIGN_DIR" && pwd)"

STATE_DIR="$DESIGN_DIR/.preview"
PID_FILE="$STATE_DIR/server.pid"
PREVIEW_FILE="$STATE_DIR/preview.json"
LOG_FILE="$STATE_DIR/server.log"

is_managed_pid() {
  local pid="$1"
  [[ -n "$pid" ]] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  local args
  args="$(ps -p "$pid" -o args= 2>/dev/null || true)"
  [[ "$args" == *"preview-server.mjs"* && "$args" == *"$DESIGN_DIR"* ]]
}

if [[ ! -f "$PID_FILE" ]]; then
  rm -f "$PREVIEW_FILE"
  printf '{"status":"not_running"}\n'
  exit 0
fi

pid="$(cat "$PID_FILE" 2>/dev/null || true)"

if is_managed_pid "$pid"; then
  kill "$pid" 2>/dev/null || true
  for _ in $(seq 1 20); do
    if ! kill -0 "$pid" 2>/dev/null; then
      break
    fi
    sleep 0.1
  done
  if kill -0 "$pid" 2>/dev/null; then
    kill -9 "$pid" 2>/dev/null || true
    sleep 0.1
  fi
  if kill -0 "$pid" 2>/dev/null; then
    printf '{"status":"failed","error":"process still running"}\n'
    exit 1
  fi
fi

rm -f "$PID_FILE" "$PREVIEW_FILE" "$LOG_FILE"
printf '{"status":"stopped"}\n'
