// Interviews and company research in the web UI: one long-lived Claude Agent SDK session (streaming input)
// driving the local Claude Code with the user's own login. The repo's CLAUDE.md, slash commands
// (/interview, /prep, /review) and the UserPromptSubmit timing hook apply exactly as in the terminal.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { loadCards } from "./cards.mjs";
import { activeSession } from "./clock.mjs";
import { toRuby } from "./furigana.mjs";
import { targetCompanies } from "./profile.mjs";
import { loadSettings } from "./settings.mjs";
import { DATA, INTERVIEWS, ROOT, loadConfig } from "./store.mjs";

// Claude Code's shell is Bash (Git Bash on Windows) or, on Windows PCs without Git for Windows, PowerShell.
const TOOLS = ["Read", "Glob", "Grep", "Write", "Edit", "Bash", "PowerShell", "WebSearch", "WebFetch"];
const SHELLS = new Set(["Bash", "PowerShell"]);
const READ_ONLY = new Set(["Read", "Glob", "Grep", "WebSearch", "WebFetch"]);
const BAD_SHELL = /[;&|`$<>()]/;

export const WEB_NOTE = `
# Hanaseru Web
本会话由 Hanaseru 的本地 Web 界面驱动。用户在浏览器里看你的文字（日语会自动加注音，你不要输出 <ruby> 或假名注音），
可以点输入框旁的麦克风按钮用日语说话（浏览器语音识别），也可以打字。开场说明里不要提 Win+H，改说"点麦克风按钮说日语"。
工具调用不会显示给用户。只能运行 \`node scripts/*.mjs\`（工作目录已经是仓库根目录，不要加 cd），只能写 data/ 下的文件。
如果你的 shell 是 PowerShell（没有 Bash）：heredoc（<<'EOF'）不能用，需要给脚本传多行文本时，先用 Write 把内容写进 data/tmp/ 下的 UTF-8 文件，
再用 --file 传给脚本，例如 node scripts/session.mjs log --file data/tmp/log.md、node scripts/study-card.mjs --file data/tmp/cards.json。`;

/** Claude Code executable: hanaseru.config.json web.claudePath, else ~/.local/bin/claude(.exe), else the SDK's own. */
export function claudePath() {
  const configured = loadConfig().web?.claudePath;
  if (configured) return configured;
  const local = path.join(os.homedir(), ".local", "bin", process.platform === "win32" ? "claude.exe" : "claude");
  return fs.existsSync(local) ? local : undefined;
}

// When this server is itself started from inside a Claude Code session, don't leak that session's
// variables (host auth, gateway URL…) into the child: it must use the user's own login.
export function childEnv() {
  const env = { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: "hanaseru/0.1" };
  // The workflows run `node scripts/…`: make sure that is this Node, also when it is the portable one in
  // runtime/ that setup downloaded (not on the user's PATH).
  const key = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  const dir = path.dirname(process.execPath);
  if (!String(env[key] ?? "").split(path.delimiter).some((p) => path.resolve(p || ".") === dir)) env[key] = dir + path.delimiter + (env[key] ?? "");
  if (process.env.CLAUDECODE) for (const k of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC)/.test(k) && k !== "CLAUDE_AGENT_SDK_CLIENT_APP") delete env[k];
  return env;
}

const inside = (file, dir) => {
  const rel = path.relative(dir, path.resolve(ROOT, file));
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel);
};

/** null when the tool call is allowed, else the reason it is denied (shown to the model). */
export function checkTool(name, input = {}) {
  if (READ_ONLY.has(name)) return null;
  if (name === "Write" || name === "Edit") {
    return input.file_path && inside(input.file_path, DATA) ? null : "只能写 data/ 目录下的文件。";
  }
  if (SHELLS.has(name)) {
    // Heredoc bodies (transcript text for session.mjs log) are data, not shell; check only the command line.
    const cmd = String(input.command ?? "").replace(/<<-?\s*(['"])(\w+)\1[^\n]*\n[\s\S]*?\n\2[ \t]*(?=\n|$)/g, "<<'$2'").trim();
    const m = cmd.match(/^node\s+scripts\/([\w./-]+)\.mjs\b([^\n]*?)(\s*<<'\w+')?$/);
    if (m && !m[1].includes("..") && !m[2].includes("..") && !BAD_SHELL.test(m[2])) return null;
    return "只能运行单条 `node scripts/<名字>.mjs …` 命令（不要加 cd、管道或 &&；需要多行输入时用 <<'EOF' heredoc）。";
  }
  return `这个会话不能使用 ${name}。`;
}

export function toolStatus(name, input = {}) {
  const cmd = String(input.command ?? "");
  const file = String(input.file_path ?? "");
  if (SHELLS.has(name)) {
    if (cmd.includes("session.mjs start")) return "准备面试…";
    if (cmd.includes("session.mjs log")) return "记录中…";
    if (cmd.includes("session.mjs end")) return "面试结束，开始复盘…";
    if (/cards\.mjs|build-review/.test(cmd)) return "生成复盘中…";
    if (cmd.includes("furigana")) return "查读音…";
    if (cmd.includes("study-card")) return "生成卡片…";
    return "运行脚本…";
  }
  if (name === "Write" || name === "Edit") return file.includes("companies") ? "整理调研结果…" : file.includes("interviews") ? "生成复盘中…" : "写入文件…";
  if (name === "WebSearch") return "联网搜索…";
  if (name === "WebFetch") return "阅读网页…";
  return "阅读资料…";
}

// Furigana only for Japanese: a clause (split at punctuation) gets ruby only if it contains kana and no
// character that marks it as Chinese, so Chinese explanations in the same message keep their plain characters.
// Kana alone is not enough: "建议你自己去みん就" mixes a Japanese site name into a Chinese sentence.
const KANA = /[぀-ヿ]/;
// Simplified-only forms and Chinese function words that essentially never occur in Japanese text.
const CHINESE = /[你们这个说时现实际问题记议验种为对过进应该样边从发经关习见觉读写话语认识请谢让给还没吗呢吧么哪啊呀很也里后那]/;
export const isJapaneseClause = (s) => KANA.test(s) && !CHINESE.test(s);
export async function rubyMixed(text) {
  const parts = text.split(/([\s。！？!?、，,：:；;（）()「」『』【】—–\-*#>|]+)/);
  let out = "";
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    // A kanji-only term quoted inside Chinese text (「志望動機」) is Japanese too.
    const quoted = /[「『]$/.test(parts[i - 1] ?? "") && /^[」』]/.test(parts[i + 1] ?? "") && !CHINESE.test(p);
    out += isJapaneseClause(p) || quoted ? `<span lang="ja">${await toRuby(p.replace(/[{}]/g, ""))}</span>` : p;
  }
  return out;
}

// ---------- models ----------
let modelsCache = null;
/** Models the local Claude Code offers (with fast-mode / effort support); cached until asked for fresh. */
export async function supportedModels({ fresh = false } = {}) {
  if (modelsCache && !fresh) return modelsCache;
  async function* idle() { await new Promise(() => {}); }
  const q = query({ prompt: idle(), options: { cwd: ROOT, pathToClaudeCodeExecutable: claudePath(), env: childEnv(), settingSources: ["user"], tools: [] } });
  try {
    const list = await Promise.race([q.supportedModels(), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 20000))]);
    modelsCache = list.map((m) => ({ value: m.value, resolved: m.resolvedModel ?? m.value, name: m.displayName, fast: Boolean(m.supportsFastMode), efforts: m.supportedEffortLevels ?? [] }));
  } finally {
    q.close();
  }
  return modelsCache;
}
const fastCapable = (model, models) => {
  const row = models?.find((m) => m.resolved === model || m.value === model) ?? (model ? null : models?.find((m) => m.value === "default"));
  return row ? row.fast : /opus/.test(model);
};

// ---------- sessions ----------
export class AgentSession {
  constructor({ kind, company, minutes, mode }) {
    this.id = crypto.randomUUID();
    this.createdAt = Date.now();
    this.engine = "claude";
    this.kind = kind; // "interview" | "prep" | "study"
    this.company = company;
    this.minutes = minutes;
    this.mode = mode;
    this.role = { prep: "prep", study: "study" }[kind] ?? "interviewer";
    this.state = "starting"; // starting | busy | idle | closed | error
    this.status = "启动中…";
    this.messages = [];
    this.model = null;
    this.fast = { requested: false, state: null, reason: null };
    this.interviewId = null;
    this.reviewReady = false;
    this.error = null;
    this.stderr = [];
    this.listeners = new Set();
    this.pending = [];
    this.wake = null;
    this.current = null; // bubble receiving streamed text
    this.pendingCards = []; // cards written this turn, shown when the turn ends
  }

  summary() {
    const { id, engine, kind, company, minutes, mode, role, state, status, model, fast, interviewId, reviewReady, error, note, historyId } = this;
    return { id, engine, kind, company, minutes, mode, role, state, status, model, fast, interviewId, reviewReady, error, note: note ?? null, historyId: historyId ?? null };
  }

  emit(type, data) {
    for (const fn of this.listeners) fn(type, data);
  }
  meta(patch) {
    Object.assign(this, patch);
    this.emit("meta", this.summary());
  }

  // Settings store "claude:<model>" (one pool with Codex models); the SDK wants the bare model.
  roleOptions(r, models) {
    const model = String(r.model ?? "").startsWith("codex:") ? "" : String(r.model ?? "").replace(/^claude:/, "");
    const fast = r.fast && fastCapable(model, models);
    return { model: model || undefined, effort: r.effort || undefined, thinking: r.thinking === "disabled" ? { type: "disabled" } : undefined, fast };
  }

  /** Start the engine; with { resume } it continues that earlier Claude Code session instead of a new one. */
  async start(firstMessage, { resume } = {}) {
    const settings = loadSettings().agent;
    const models = await supportedModels().catch(() => null);
    const r = this.roleOptions(settings[this.role], models);
    this.fast.requested = r.fast;
    const options = {
      cwd: ROOT,
      pathToClaudeCodeExecutable: claudePath(),
      env: childEnv(),
      settingSources: ["user", "project", "local"],
      systemPrompt: { type: "preset", preset: "claude_code", append: WEB_NOTE },
      includePartialMessages: true,
      tools: TOOLS,
      permissionMode: "default",
      canUseTool: async (name, input) => {
        const reason = checkTool(name, input);
        return reason ? { behavior: "deny", message: reason } : { behavior: "allow", updatedInput: input };
      },
      // Runs before permission rules, so project/user "allow" rules cannot widen the whitelist.
      hooks: {
        PreToolUse: [{ hooks: [async (h) => {
          const reason = checkTool(h.tool_name, h.tool_input);
          return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: reason ? "deny" : "allow", permissionDecisionReason: reason ?? "Hanaseru whitelist" } };
        }] }],
      },
      model: r.model,
      effort: r.effort,
      thinking: r.thinking,
      settings: r.fast ? { fastMode: true } : undefined,
      ...(resume ? { resume } : {}),
      maxTurns: this.kind === "prep" ? settings.prep.maxTurns ?? undefined : undefined,
      stderr: (d) => { this.stderr.push(d); if (this.stderr.length > 40) this.stderr.shift(); },
    };
    this.q = query({ prompt: this.input(), options });
    if (firstMessage) this.send(firstMessage, { hidden: true });
    this.loop();
  }

  async *input() {
    for (;;) {
      while (this.pending.length) yield this.pending.shift();
      await new Promise((r) => (this.wake = r));
      if (this.state === "closed") return;
    }
  }

  send(text, { hidden = false, audio = null } = {}) {
    if (this.state === "closed" || this.state === "error") throw Object.assign(new Error("会话已结束"), { status: 409 });
    if (!hidden) {
      const msg = { id: crypto.randomUUID(), role: "user", text, done: true, ...(audio?.length ? { audio } : {}) };
      this.messages.push(msg);
      this.emit("bubble", msg);
    }
    this.pending.push({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null });
    this.wake?.();
    this.meta({ state: "busy", status: "思考中…" });
  }

  bubble(apiId) {
    let b = this.messages.find((m) => m.apiId === apiId);
    if (!b) {
      b = { id: crypto.randomUUID(), apiId, role: "assistant", text: "", ruby: null, done: false };
      this.messages.push(b);
      this.emit("bubble", b);
    }
    return b;
  }

  async finalize(b) {
    if (!b.text.trim()) return;
    const text = b.text;
    const ruby = await rubyMixed(text).catch(() => null);
    if (b.text !== text) return; // more text arrived meanwhile; a later call will finish it
    Object.assign(b, { ruby, done: true });
    this.emit("bubble", b);
  }

  // Interview finished → continue in the same SDK session with the review role's model and options.
  async switchRole(role) {
    if (this.role === role) return;
    this.role = role;
    await this.applyModel();
  }

  /**
   * Re-read the current role's model settings and use them from the next message on (the interview turning into
   * the review, or the user changing the model from the chat page). Returns false when the role's model belongs
   * to the other engine: this conversation can't move there.
   */
  async applyModel() {
    const next = loadSettings().agent[this.role];
    // The review continues this conversation, so it stays on this engine: a Codex model chosen for "review"
    // can't take over a Claude interview. Keep the current model in that case.
    if (String(next.model).startsWith("codex:")) {
      if (this.role === "review") this.meta({ note: "复盘设置的是 Codex 模型，复盘接着面试的对话进行，所以继续用面试官的模型。" });
      return false;
    }
    const models = await supportedModels().catch(() => null);
    const r = this.roleOptions(next, models);
    this.fast.requested = r.fast;
    this.meta({});
    try {
      await this.q.setModel(r.model);
      await this.q.applyFlagSettings({ fastMode: r.fast, effortLevel: r.effort ?? null });
      await this.q.setMaxThinkingTokens(r.thinking ? 0 : null);
    } catch (e) {
      console.error("apply model:", e.message);
    }
    return true;
  }

  readFast(m) {
    if (m.fast_mode_state === undefined) return;
    this.fast.state = m.fast_mode_state;
    this.fast.reason = m.fast_mode_disabled_reason ?? null;
  }

  async loop() {
    try {
      for await (const m of this.q) {
        if (this.state === "closed") break;
        if (m.parent_tool_use_id) continue; // subagent traffic
        if (m.type === "system" && m.subtype === "init") {
          this.engineSessionId = m.session_id ?? this.engineSessionId; // to continue this conversation later
          this.readFast(m);
          this.meta({ model: m.model });
        } else if (m.type === "stream_event") {
          const ev = m.event;
          if (ev.type === "message_start") this.current = ev.message.id;
          else if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") {
            const b = this.bubble(this.current);
            b.text += ev.delta.text;
            b.streamed = true;
            b.done = false;
            if (this.status) this.meta({ status: null });
            this.emit("delta", { id: b.id, text: ev.delta.text });
          }
        } else if (m.type === "assistant") {
          const msg = m.message;
          if (msg.model && msg.model !== "<synthetic>" && msg.model !== this.model) this.meta({ model: msg.model });
          for (const block of msg.content ?? []) {
            if (block.type === "text") {
              const b = this.bubble(msg.id);
              if (!b.streamed) b.text += (b.text ? "\n\n" : "") + block.text;
              this.finalize(b);
            } else if (block.type === "tool_use") {
              this.meta({ status: toolStatus(block.name, block.input) });
              if (SHELLS.has(block.name) && String(block.input?.command).includes("session.mjs end")) this.switchRole("review");
            }
          }
          if (m.error) this.meta({ error: m.error });
        } else if (m.type === "user") {
          this.announceCards(m.message?.content);
        } else if (m.type === "result") {
          this.readFast(m);
          for (const b of this.messages) if (b.role === "assistant" && !b.done) this.finalize(b);
          this.flushCards();
          const reviewReady = this.checkReview();
          const error = m.is_error ? (m.result || m.subtype) : null;
          this.meta({ state: "idle", status: null, reviewReady, error });
        } else if (m.type === "system" && m.subtype === "notification") {
          this.meta({ status: m.text ?? m.message ?? null });
        }
      }
      if (this.state !== "closed") this.meta({ state: "closed", status: null });
    } catch (e) {
      const detail = this.stderr.join("").trim().split("\n").slice(-3).join(" ");
      this.meta({ state: "error", status: null, error: `${e.message}${detail ? ` (${detail})` : ""}` });
    }
  }

  // study-card.mjs ends with "HANASERU_CARDS [ids]"; show those cards in the chat once the turn is over,
  // so they come after the explanation even when the AI wrote the cards before its text.
  announceCards(content) {
    for (const block of Array.isArray(content) ? content : []) {
      if (block.type !== "tool_result") continue;
      this.collectCards(typeof block.content === "string" ? block.content : (block.content ?? []).map((c) => c.text ?? "").join("\n"));
    }
  }
  /** Pick up "HANASERU_CARDS [ids]" from a script's output. */
  collectCards(output) {
    // Only the script's own output line counts (not, say, its source printed by `cat`), and a bad match is ignored.
    for (const [, json] of String(output ?? "").matchAll(/^HANASERU_CARDS (\[.*\])\s*$/gm)) {
      let ids = [];
      try { ids = JSON.parse(json); } catch { continue; }
      if (!Array.isArray(ids) || !ids.length) continue;
      const known = new Set(this.pendingCards.map((c) => c.id));
      this.pendingCards.push(...loadCards().filter((c) => ids.includes(c.id) && !known.has(c.id)));
    }
  }
  /** After an interview ends: remember its id and whether review.md exists yet. */
  checkReview() {
    const s = activeSession();
    if (s?.id) this.interviewId = s.id;
    return Boolean(this.interviewId && fs.existsSync(path.join(INTERVIEWS, this.interviewId, "review.md")));
  }
  flushCards() {
    if (!this.pendingCards.length) return;
    const msg = { id: crypto.randomUUID(), role: "cards", cards: this.pendingCards, done: true };
    this.pendingCards = [];
    this.messages.push(msg);
    this.emit("bubble", msg);
  }

  /** A card shown in this chat was deleted from the library. */
  markDeleted(id) {
    for (const m of this.messages) {
      const card = m.role === "cards" && m.cards.find((c) => c.id === id);
      if (card) { card.deleted = true; this.emit("bubble", m); }
    }
  }

  close() {
    if (this.state === "closed") return;
    this.state = "closed";
    this.wake?.();
    try { this.q?.close(); } catch {}
    this.meta({ status: null });
  }
}

// ---------- companies ----------
/** Target companies (settings page and the targets file) plus researched ones. */
export function listCompanies() {
  const dir = path.join(DATA, "companies");
  const prepped = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)) : [];
  return { targets: targetCompanies(), prepped };
}
