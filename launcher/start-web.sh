#!/bin/sh
# Hanaseru (macOS / Linux): start the local web UI unless it is already running, then open it in the browser.
# Used by Hanaseru.app and setup.sh. First-time setup is setup.sh.
#   --no-browser: only make sure the server is running.
cd "$(dirname "$0")/.." || exit 1
ROOT="$(pwd)"
URL="http://localhost:5173"

running() { curl -fsS -m 2 "$URL/api/health" 2>/dev/null | grep -q '"app":"hanaseru"'; }
alert() {
  if [ "$(uname -s)" = Darwin ]; then osascript -e "display alert \"Hanaseru\" message \"$1\"" >/dev/null 2>&1; fi
  echo "$1" >&2
}

if ! running; then
  if [ -x "$ROOT/runtime/node/bin/node" ]; then NODE="$ROOT/runtime/node/bin/node"; else NODE=$(command -v node); fi
  [ -n "$NODE" ] || { alert "没有找到 Node.js：请先在终端运行 $ROOT/setup.sh"; exit 1; }
  NODE_DIR=$(dirname "$NODE")
  PATH="$NODE_DIR:$PATH"; export PATH
  # Re-run npm install when package.json changed (e.g. after an update).
  if [ ! -f node_modules/.package-lock.json ] || [ package.json -nt node_modules/.package-lock.json ]; then
    NPM_CLI="$NODE_DIR/../lib/node_modules/npm/bin/npm-cli.js"
    if [ -f "$NPM_CLI" ]; then "$NODE" "$NPM_CLI" install --no-fund --no-audit --loglevel=error >/dev/null; else npm install --no-fund --no-audit --loglevel=error >/dev/null; fi
  fi
  mkdir -p data
  nohup "$NODE" scripts/web.mjs >data/web.log 2>data/web-error.log </dev/null &
  i=0
  while [ $i -lt 80 ] && ! running; do sleep 0.25; i=$((i + 1)); done
  running || { alert "Hanaseru 启动失败。详情见 $ROOT/data/web-error.log"; exit 1; }
fi

[ "$1" = "--no-browser" ] && exit 0
if [ "$(uname -s)" = Darwin ]; then open "$URL"; else xdg-open "$URL" >/dev/null 2>&1 || echo "打开 $URL"; fi
