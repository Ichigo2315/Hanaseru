// Subscription plan and plan usage of the two engines, for the settings page:
//   claude  the Agent SDK's accountInfo() and the data behind Claude Code's /usage (5-hour / weekly windows)
//   codex   `codex app-server` over stdio: account/read (plan) and account/rateLimits/read (windows)
// Both only read what the logged-in CLI already knows; nothing here touches credentials. Usage is
// reported as percentages of the plan's windows, as the CLIs show it; plans have no published token quota.
import { spawn } from "node:child_process";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { ROOT } from "./store.mjs";
import { childEnv, claudePath } from "./agent.mjs";
import { cli } from "./providers.mjs";

const TTL = 60 * 1000;
const cache = { claude: null, codex: null };

const timeout = (ms, what) => new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} 超时`)), ms));
const pct = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v * 10) / 10)) : null);
const iso = (v) => (v ? new Date(v).toISOString() : null);

// ---------- Claude Code ----------
const CLAUDE_WINDOWS = [
  ["five_hour", "5 小时"],
  ["seven_day", "每周（全部模型）"],
  ["seven_day_opus", "每周 · Opus"],
  ["seven_day_sonnet", "每周 · Sonnet"],
];

async function claudeUsage() {
  async function* idle() { await new Promise(() => {}); }
  const q = query({ prompt: idle(), options: { cwd: ROOT, pathToClaudeCodeExecutable: claudePath(), env: childEnv(), settingSources: ["user"], tools: [] } });
  try {
    const [account, usage] = await Promise.race([
      Promise.all([q.accountInfo(), q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true })]),
      timeout(25000, "读取 Claude 用量"),
    ]);
    const rl = usage.rate_limits ?? {};
    const windows = CLAUDE_WINDOWS.filter(([k]) => rl[k] && rl[k].utilization != null)
      .map(([k, label]) => ({ label, used: pct(rl[k].utilization), resetsAt: iso(rl[k].resets_at) }));
    for (const m of rl.model_scoped ?? []) {
      if (m.utilization != null) windows.push({ label: `每周 · ${m.display_name}`, used: pct(m.utilization), resetsAt: iso(m.resets_at) });
    }
    const x = rl.extra_usage;
    return {
      plan: usage.subscription_type ?? account.subscriptionType ?? null,
      api: account.apiProvider && account.apiProvider !== "firstParty" ? account.apiProvider : account.apiKeySource ? "apiKey" : null,
      available: Boolean(usage.rate_limits_available),
      windows,
      extra: x?.is_enabled ? { used: x.used_credits, limit: x.monthly_limit, currency: x.currency ?? null, utilization: pct(x.utilization) } : null,
    };
  } finally {
    q.close();
  }
}

// ---------- Codex ----------
/** Minimal JSON-RPC client for `codex app-server` (newline-delimited JSON over stdio). */
function codexRpc(calls) {
  const c = cli("codex");
  if (!c) return Promise.reject(new Error("没有找到 Codex CLI"));
  return new Promise((resolve, reject) => {
    const proc = spawn(c[0], [...c.slice(1), "app-server"], { env: childEnv(), windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    const pending = new Map();
    let id = 0, buf = "", stderr = "";
    const done = (fn, v) => { clearTimeout(timer); proc.kill(); fn(v); };
    const timer = setTimeout(() => done(reject, new Error("读取 Codex 用量超时")), 25000);
    const send = (method, params) => new Promise((res, rej) => {
      pending.set(++id, { res, rej });
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
    proc.stdout.setEncoding("utf8").on("data", (d) => {
      buf += d;
      for (let i; (i = buf.indexOf("\n")) >= 0; ) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        const p = msg.id != null && pending.get(msg.id);
        if (!p) continue; // notifications
        pending.delete(msg.id);
        msg.error ? p.rej(new Error(msg.error.message ?? "Codex 出错")) : p.res(msg.result);
      }
    });
    proc.stderr.setEncoding("utf8").on("data", (d) => { stderr = (stderr + d).slice(-1000); });
    proc.on("error", (e) => done(reject, e));
    proc.on("exit", (code) => done(reject, new Error(`codex app-server 退出了（code ${code}）${stderr ? "：" + stderr.trim().split("\n").pop() : ""}`)));
    (async () => {
      await send("initialize", { clientInfo: { name: "hanaseru", title: "Hanaseru", version: "1" }, capabilities: null });
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "initialized" }) + "\n");
      const out = {};
      for (const [key, method, params] of calls) {
        try { out[key] = await send(method, params); } catch (e) { out[key] = { error: e.message }; }
      }
      return out;
    })().then((v) => done(resolve, v), (e) => done(reject, e));
  });
}

const span = (mins) => (!mins ? "" : mins % 10080 === 0 ? (mins === 10080 ? "每周" : `${mins / 10080} 周`) : mins % 1440 === 0 ? `${mins / 1440} 天` : mins % 60 === 0 ? `${mins / 60} 小时` : `${mins} 分钟`);

async function codexUsage() {
  const r = await codexRpc([["account", "account/read", { refreshToken: false }], ["limits", "account/rateLimits/read", { excludeResetCreditDetails: true }]]);
  const acc = r.account?.account ?? null;
  const snapshots = r.limits?.error ? [] : Object.values(r.limits?.rateLimitsByLimitId ?? {}).filter(Boolean);
  if (!snapshots.length && r.limits?.rateLimits) snapshots.push(r.limits.rateLimits);
  const windows = [];
  for (const s of snapshots) {
    const name = s.limitName && snapshots.length > 1 ? ` · ${s.limitName}` : "";
    for (const w of [s.primary, s.secondary]) {
      if (w && typeof w.usedPercent === "number") windows.push({ label: (span(w.windowDurationMins) || "用量") + name, used: pct(w.usedPercent), resetsAt: w.resetsAt ? new Date(w.resetsAt * 1000).toISOString() : null });
    }
  }
  const credits = snapshots.find((s) => s.credits?.hasCredits)?.credits;
  return {
    plan: acc?.type === "chatgpt" ? acc.planType : null,
    api: acc?.type === "apiKey" ? "apiKey" : acc?.type === "amazonBedrock" ? "bedrock" : null,
    available: windows.length > 0,
    windows,
    extra: credits ? { balance: credits.unlimited ? "unlimited" : credits.balance } : null,
    error: r.limits?.error ?? null,
  };
}

/** → { claude: {...} | { error }, codex: {...} | { error } }, each with `at` (ms). Only for logged-in engines. */
export async function planUsage({ fresh = false, claude = true, codex = true } = {}) {
  const one = async (key, fn, on) => {
    if (!on) return null;
    const c = cache[key];
    if (!fresh && c && Date.now() - c.at < TTL) return c;
    try { cache[key] = { ...(await fn()), at: Date.now() }; }
    catch (e) { cache[key] = { error: e.message, at: Date.now() }; }
    return cache[key];
  };
  const [cl, cx] = await Promise.all([one("claude", claudeUsage, claude), one("codex", codexUsage, codex)]);
  return { claude: cl, codex: cx };
}
