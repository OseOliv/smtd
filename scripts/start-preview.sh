#!/usr/bin/env bash
# Start the show-me-the-design preview server.
#
# Usage: start-preview.sh --design-dir <path> [--port <n>] [--host <host>] [--foreground]
#
# Prints the preview JSON on success, including the gallery URL.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

DESIGN_DIR=""
PORT="0"
HOST="127.0.0.1"
FOREGROUND="false"

usage() {
  cat <<'EOF'
Usage: start-preview.sh --design-dir <path> [--port <n>] [--host <host>] [--foreground]

  --design-dir <path>  Design workspace to serve (created if missing).
  --port <n>           Port to bind. Default: 0 (random free port).
  --host <host>        Bind address. Default: 127.0.0.1.
  --foreground         Run in the foreground instead of backgrounding.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --design-dir)
      DESIGN_DIR="${2:-}"
      shift 2
      ;;
    --design-dir=*)
      DESIGN_DIR="${1#*=}"
      shift
      ;;
    --port)
      PORT="${2:-0}"
      shift 2
      ;;
    --port=*)
      PORT="${1#*=}"
      shift
      ;;
    --host)
      HOST="${2:-127.0.0.1}"
      shift 2
      ;;
    --host=*)
      HOST="${1#*=}"
      shift
      ;;
    --foreground)
      FOREGROUND="true"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      printf '{"error":"Unknown argument: %s"}\n' "$1"
      exit 1
      ;;
  esac
done

if [[ -z "$DESIGN_DIR" ]]; then
  printf '{"error":"Missing --design-dir"}\n'
  exit 1
fi

mkdir -p "$DESIGN_DIR"
DESIGN_DIR="$(cd "$DESIGN_DIR" && pwd)"

STATE_DIR="$DESIGN_DIR/.preview"
PID_FILE="$STATE_DIR/server.pid"
PREVIEW_FILE="$STATE_DIR/preview.json"
LOG_FILE="$STATE_DIR/server.log"
mkdir -p "$STATE_DIR"

is_managed_pid() {
  local pid="$1"
  [[ -n "$pid" ]] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  local args
  args="$(ps -p "$pid" -o args= 2>/dev/null || true)"
  [[ "$args" == *"preview-server.mjs"* && "$args" == *"$DESIGN_DIR"* ]]
}

# Single Node invocation to probe an existing preview.json or wait up to timeoutMs
# for a newly started server PID to write preview.json and pass /__health.
wait_for_health() {
  local preview_file="$1"
  local server_pid="${2:-0}"
  local timeout_ms="${3:-1500}"
  node -e '
    const fs = require("node:fs");
    const http = require("node:http");

    const previewFile = process.argv[1];
    const pid = Number(process.argv[2] || 0);
    const timeoutMs = Number(process.argv[3] || 1500);
    const deadline = Date.now() + timeoutMs;

    function pidAlive() {
      if (!pid) return true;
      try { process.kill(pid, 0); return true; } catch { return false; }
    }

    function probe(url) {
      return new Promise((resolve) => {
        const req = http.get(url, { timeout: 1000 }, (res) => {
          res.resume();
          resolve(res.statusCode === 200);
        });
        req.on("timeout", () => { req.destroy(); resolve(false); });
        req.on("error", () => resolve(false));
      });
    }

    (async () => {
      while (Date.now() <= deadline) {
        if (!pidAlive()) process.exit(2);
        try {
          const raw = fs.readFileSync(previewFile, "utf8");
          const info = JSON.parse(raw);
          if (typeof info.url === "string" && info.url.length > 0) {
            const ok = await probe(info.url.replace(/\/+$/, "") + "/__health");
            if (ok) {
              process.stdout.write(raw);
              process.exit(0);
            }
          }
        } catch {
          // Not written yet or malformed during startup.
        }
        if (timeoutMs <= 1500 && !pid) process.exit(1);
        await new Promise((r) => setTimeout(r, 40));
      }
      process.exit(1);
    })();
  ' "$preview_file" "$server_pid" "$timeout_ms" 2>/dev/null
}

# Reuse a server only when its PID still belongs to this workspace and the HTTP
# health endpoint answers. A live PID alone can be a stale or unrelated process.
if [[ -f "$PID_FILE" ]]; then
  existing_pid="$(cat "$PID_FILE" 2>/dev/null || true)"
  if is_managed_pid "$existing_pid" && [[ -f "$PREVIEW_FILE" ]]; then
    if wait_for_health "$PREVIEW_FILE" 0 1500; then
      exit 0
    fi
  fi
  if is_managed_pid "$existing_pid"; then
    kill "$existing_pid" 2>/dev/null || true
    for _ in $(seq 1 20); do
      if ! kill -0 "$existing_pid" 2>/dev/null; then
        break
      fi
      sleep 0.1
    done
    if kill -0 "$existing_pid" 2>/dev/null; then
      kill -9 "$existing_pid" 2>/dev/null || true
    fi
  fi
  rm -f "$PID_FILE" "$PREVIEW_FILE"
fi

if [[ "$FOREGROUND" == "true" ]]; then
  exec node "$SCRIPT_DIR/preview-server.mjs" \
    --design-dir "$DESIGN_DIR" \
    --port "$PORT" \
    --host "$HOST"
fi

nohup node "$SCRIPT_DIR/preview-server.mjs" \
  --design-dir "$DESIGN_DIR" \
  --port "$PORT" \
  --host "$HOST" \
  >"$LOG_FILE" 2>&1 &
SERVER_PID=$!
disown "$SERVER_PID" 2>/dev/null || true
printf '%s\n' "$SERVER_PID" >"$PID_FILE"

set +e
wait_for_health "$PREVIEW_FILE" "$SERVER_PID" 5000
status=$?
set -e

if [[ "$status" -eq 0 ]]; then
  exit 0
elif [[ "$status" -eq 2 ]]; then
  printf '{"error":"Server exited during startup","log":"%s"}\n' "$LOG_FILE"
  exit 1
else
  printf '{"error":"Server did not become healthy within 5 seconds","log":"%s"}\n' "$LOG_FILE"
  exit 1
fi
