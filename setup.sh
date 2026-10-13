#!/bin/sh
# Hanaseru setup for macOS (and Linux). Run `./setup.sh` in Terminal, or double-click setup.command in Finder.
# Safe to run again.
#   1. Node.js 20+: uses the installed one, or downloads the official portable build into runtime/node
#      (no installer, no admin rights, no PATH changes)
#   2. npm install (includes Claude Code and Codex)
#   3. macOS: Hanaseru.app in ~/Applications · Linux: a desktop entry
#   4. starts the web UI and opens it in the browser — everything else is done there
set -e
cd "$(dirname "$0")"
ROOT="$(pwd)"

# Messages go to stderr: install_node's stdout is the path of the node it installed.
say() { printf '%s\n' "$*" >&2; }
fail() { say ""; say "安装失败：$*"; say "检查网络后重新运行 ./setup.sh；还不行的话把上面的信息发到 GitHub Issues。"; exit 1; }

node_major() { "$1" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }

find_node() {
  if [ -x "$ROOT/runtime/node/bin/node" ]; then echo "$ROOT/runtime/node/bin/node"; return; fi
  if command -v node >/dev/null 2>&1 && [ "$(node_major node)" -ge 20 ]; then command -v node; fi
}

install_node() {
  case "$(uname -s)" in Darwin) os=darwin ;; Linux) os=linux ;; *) fail "不支持的系统：$(uname -s)" ;; esac
  case "$(uname -m)" in x86_64|amd64) arch=x64 ;; arm64|aarch64) arch=arm64 ;; *) fail "不支持的 CPU：$(uname -m)" ;; esac
  # index.json: releases newest first; split into one per line and take the newest LTS.
  ver=$(curl -fsSL https://nodejs.org/dist/index.json | tr '{' '\n' | grep '"lts":"' | head -1 | sed 's/.*"version":"\([^"]*\)".*/\1/')
  [ -n "$ver" ] || fail "找不到可下载的 Node.js 版本"
  name="node-$ver-$os-$arch"
  tmp=$(mktemp -d)
  say "  下载 Node.js $ver（nodejs.org 官方便携版，约 30–50 MB）…"
  curl -fL --progress-bar "https://nodejs.org/dist/$ver/$name.tar.gz" -o "$tmp/$name.tar.gz" || fail "下载 Node.js 失败"
  curl -fsSL "https://nodejs.org/dist/$ver/SHASUMS256.txt" -o "$tmp/SHASUMS256.txt" || fail "下载校验文件失败"
  if command -v sha256sum >/dev/null 2>&1; then check="sha256sum -c -"; else check="shasum -a 256 -c -"; fi
  (cd "$tmp" && grep " $name.tar.gz\$" SHASUMS256.txt | $check >/dev/null 2>&1) || fail "Node.js 下载校验失败（SHA-256 不一致），请重试"
  mkdir -p "$ROOT/runtime"
  rm -rf "$ROOT/runtime/node"
  tar -xzf "$tmp/$name.tar.gz" -C "$ROOT/runtime"
  mv "$ROOT/runtime/$name" "$ROOT/runtime/node"
  rm -rf "$tmp"
  echo "$ROOT/runtime/node/bin/node"
}

say ""
say "== Hanaseru（話せる）安装 =="
say "[1/4] Node.js"
NODE=$(find_node)
[ -n "$NODE" ] || NODE=$(install_node | tail -1)
[ -x "$NODE" ] || fail "Node.js 没装好"
say "  ✓ $NODE（v$(node_major "$NODE")）"

say "[2/4] 安装依赖（第一次要 1–3 分钟）"
NODE_DIR=$(dirname "$NODE")
PATH="$NODE_DIR:$PATH"; export PATH
NPM_CLI="$NODE_DIR/../lib/node_modules/npm/bin/npm-cli.js"
if [ -f "$NPM_CLI" ]; then "$NODE" "$NPM_CLI" install --no-fund --no-audit --loglevel=error || fail "npm install 失败"
else npm install --no-fund --no-audit --loglevel=error || fail "npm install 失败"; fi
say "  ✓ 依赖已安装（含 Claude Code 和 Codex）"

say "[3/4] 快捷方式"
chmod +x "$ROOT/launcher/start-web.sh"
if [ "$(uname -s)" = Darwin ]; then
  APP="$HOME/Applications/Hanaseru.app"
  mkdir -p "$APP/Contents/MacOS"
  cat > "$APP/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Hanaseru</string>
  <key>CFBundleIdentifier</key><string>io.github.hanaseru</string>
  <key>CFBundleExecutable</key><string>Hanaseru</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSUIElement</key><true/>
</dict></plist>
EOF
  printf '#!/bin/sh\nexec "%s/launcher/start-web.sh"\n' "$ROOT" > "$APP/Contents/MacOS/Hanaseru"
  chmod +x "$APP/Contents/MacOS/Hanaseru"
  say "  ✓ $APP（在「启动台」或 Spotlight 里搜 Hanaseru）"
else
  mkdir -p "$HOME/.local/share/applications"
  printf '[Desktop Entry]\nType=Application\nName=Hanaseru\nComment=Japanese mock interviews and flashcards\nExec="%s/launcher/start-web.sh"\nTerminal=false\nCategories=Education;\n' "$ROOT" > "$HOME/.local/share/applications/hanaseru.desktop"
  say "  ✓ 应用菜单里的 Hanaseru"
fi

say "[4/4] 启动并打开浏览器"
"$ROOT/launcher/start-web.sh"
say ""
say "完成！接下来在浏览器里按「开始使用」的提示登录 AI 账号即可。"
