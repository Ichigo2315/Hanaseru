// AI engines the web UI can run sessions on, and their logins.
// Both CLIs ship inside node_modules (Claude Code with the Agent SDK, Codex with @openai/codex), so a fresh
// `npm install` is enough; the user only has to log in. Credentials live where the CLIs keep them
// (~/.claude, ~/.codex) and are shared with any separately installed copy.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { childEnv, claudePath } from "./agent.mjs";
import { ROOT } from "./store.mjs";

const exe = process.platform === "win32" ? ".exe" : "";

/** [command, ...leading args] for each CLI. */
export function cli(provider) {
  if (provider === "claude") {
    const bundled = path.join(ROOT, "node_modules", "@anthropic-ai", `claude-agent-sdk-${process.platform}-${process.arch}`, "claude" + exe);
    const own = claudePath() ?? (fs.existsSync(bundled) ? bundled : null);
    return own ? [own] : null;
  }
  const js = path.join(ROOT, "node_modules", "@openai", "codex", "bin", "codex.js");
  return fs.existsSync(js) ? [process.execPath, js] : null;
}

function run(provider, args, timeout = 20000) {
  const c = cli(provider);
  if (!c) return Promise.resolve({ code: -1, out: "" });
  return new Promise((resolve) => {
    execFile(c[0], [...c.slice(1), ...args], { env: childEnv(), timeout, windowsHide: true }, (err, stdout, stderr) =>
      resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, out: `${stdout}${stderr}` }));
  });
}

let cache = { at: 0, value: null };
/** { claude: {...}, codex: {...} } with installed / version / loggedIn / account, cached for a few seconds. */
export async function providerStatus({ fresh = false } = {}) {
  if (!fresh && cache.value && Date.now() - cache.at < 5000) return withLogin(cache.value);
  const [cv, cs, xv, xs] = await Promise.all([run("claude", ["--version"]), run("claude", ["auth", "status", "--json"]), run("codex", ["--version"]), run("codex", ["login", "status"])]);
  let claudeAuth = {};
  try { claudeAuth = JSON.parse(cs.out.slice(cs.out.indexOf("{"))); } catch {}
  const value = {
    claude: {
      installed: cv.code === 0,
      version: cv.out.trim().split(/\s+/)[0] || null,
      loggedIn: Boolean(claudeAuth.loggedIn),
      account: claudeAuth.email ?? null,
      method: claudeAuth.authMethod ?? null,
    },
    codex: {
      installed: xv.code === 0,
      version: xv.out.trim().replace(/^codex-cli\s*/, "") || null,
      loggedIn: xs.code === 0 && /logged in/i.test(xs.out),
      account: null,
      method: xs.code === 0 ? (xs.out.match(/using (.+)/i)?.[1]?.trim() ?? null) : null,
    },
  };
  cache = { at: Date.now(), value };
  return withLogin(value);
}

// ---------- login ----------
// `claude auth login` / `codex login` print a sign-in URL (and usually open the browser themselves), then wait
// for the browser to finish. Some flows show a code on the web page that has to be typed back into the CLI.
const logins = {}; // provider → { proc, url, output, done, ok }

function withLogin(value) {
  const out = structuredClone(value);
  for (const p of Object.keys(out)) {
    const l = logins[p];
    out[p].login = l ? { running: !l.done, url: l.url, ok: l.ok, output: l.output.slice(-600) } : null;
  }
  return out;
}

export async function startLogin(provider) {
  const c = cli(provider);
  if (!c) throw Object.assign(new Error(`${provider} 没有安装，先运行 npm install`), { status: 409 });
  // `codex login` deletes the stored credentials as soon as it starts, so never start a login over a working one.
  if ((await providerStatus({ fresh: true }))[provider]?.loggedIn) throw Object.assign(new Error("已经登录了，不需要再登录。要换账号请先退出登录。"), { status: 409 });
  logins[provider]?.proc?.kill();
  const args = provider === "claude" ? ["auth", "login", "--claudeai"] : ["login"];
  const proc = spawn(c[0], [...c.slice(1), ...args], { env: childEnv(), windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  const state = (logins[provider] = { proc, url: null, output: "", done: false, ok: null });
  return new Promise((resolve) => {
    const settle = () => resolve(withLogin(cache.value ?? {})?.[provider]?.login ?? { running: true, url: state.url, output: state.output });
    const onData = (d) => {
      state.output += d.toString();
      state.url ??= state.output.match(/https:\/\/\S+/)?.[0]?.replace(/[)>\].,'"]+$/, "") ?? null;
      if (state.url) settle();
    };
    proc.stdout.on("data", onData);
    proc.stderr.on("data", onData);
    proc.on("exit", (code) => {
      Object.assign(state, { done: true, ok: code === 0, proc: null });
      cache.at = 0; // re-check status on the next poll
      settle();
    });
    setTimeout(settle, 15000); // no URL yet: report what the CLI printed so far
  });
}

/** Text the login page asked to paste back into the CLI. */
export function sendLoginCode(provider, code) {
  const l = logins[provider];
  if (!l?.proc) throw Object.assign(new Error("没有进行中的登录"), { status: 409 });
  l.proc.stdin.write(String(code).trim() + "\n");
  return { ok: true };
}

export function cancelLogin(provider) {
  logins[provider]?.proc?.kill();
  delete logins[provider];
  return { ok: true };
}

export async function logout(provider) {
  const r = await run(provider, provider === "claude" ? ["auth", "logout"] : ["logout"]);
  cache.at = 0;
  return { ok: r.code === 0, output: r.out.slice(-400) };
}
