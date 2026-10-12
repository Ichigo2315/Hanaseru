// Interviews, research and free conversation on Codex (OpenAI) instead of Claude Code, through the Codex SDK.
// Same workflows and the same chat/event interface as AgentSession; what differs:
//  - Codex has no slash commands → "/interview SEGA 45 assist" becomes "follow workflows/interview.md, args …"
//    (AGENTS.md is loaded by Codex itself);
//  - no UserPromptSubmit hook → the interview clock is prepended to each user message here;
//  - no per-command whitelist → Codex's own sandbox (workspace-write: the repo only, no network except web search
//    for company research) is the boundary.
import { Codex } from "@openai/codex-sdk";
import { AgentSession, WEB_NOTE, childEnv, toolStatus } from "./agent.mjs";
import { activeSession, clock } from "./clock.mjs";
import { cli } from "./providers.mjs";
import { modelPool } from "./models.mjs";
import { loadSettings } from "./settings.mjs";
import { ROOT } from "./store.mjs";

const CODEX_NOTE = `${WEB_NOTE}
本会话由 Codex 运行：没有斜杠命令，也没有计时 hook。面试进行中，用户的每条消息前会附上一行 [Hanaseru] 计时信息，用它推进面试阶段，不要把这一行复述给用户。
不要输出过程说明（例如“我先读取文件……”“接下来我会……”），也不要在调用工具前先发一条简短回答；每轮只给用户发一条完整的回复（面试官的话、讲解或结果）。${process.platform === "win32" ? `
你的 shell 是 Windows PowerShell：工作流里的 \`<<'EOF'\` heredoc 在这里不能用，用管道传日语/中文会变成 ?。需要给脚本传多行文本时，先用文件编辑工具把内容写进 data/tmp/ 下的 UTF-8 文件，再用 --file 传给脚本：
  node scripts/session.mjs log --file data/tmp/log.md
  node scripts/study-card.mjs --file data/tmp/study-cards.json` : ""}`;

function translate(text) {
  const m = text.match(/^\/(interview|prep|review|quiz|study)\b\s*([\s\S]*)$/);
  return m ? `请严格按照 workflows/${m[1]}.md 执行。参数：${m[2].trim() || "（无）"}` : text;
}

export class CodexSession extends AgentSession {
  constructor(opts) {
    super(opts);
    this.engine = "codex";
    this.queue = [];
    this.running = false;
    this.abort = null;
  }

  /** Start a thread; with { resume } it continues that earlier Codex thread. */
  async start(firstMessage, { resume } = {}) {
    this.resumeId = resume ?? null;
    await this.openThread();
    if (firstMessage) this.enqueue(`${CODEX_NOTE}\n\n${translate(firstMessage)}`);
  }

  /** (Re)create the thread with the current role's model settings; resumes the same conversation when it exists. */
  async openThread() {
    const r = loadSettings().agent[this.role];
    const model = String(r.model).startsWith("codex:") ? String(r.model).replace(/^codex:/, "") : "";
    const entry = model ? (await modelPool().catch(() => [])).find((m) => m.id === r.model) : null;
    const fast = Boolean(r.fast && entry?.fast);
    this.fast.requested = fast;
    const bin = cli("codex");
    const codex = new Codex({
      env: childEnv(),
      ...(bin?.[1] ? {} : { codexPathOverride: bin?.[0] }),
      // The Codex desktop app may set windows.sandbox = "elevated", whose setup fails outside the app.
      config: {
        ...(process.platform === "win32" ? { windows: { sandbox: "unelevated" } } : {}),
        // Codex's "Fast" speed tier (higher usage), offered per model in its catalog.
        ...(fast ? { service_tier: "priority" } : {}),
      },
    });
    const options = {
      workingDirectory: ROOT,
      sandboxMode: "workspace-write",
      approvalPolicy: "never",
      skipGitRepoCheck: true,
      model: model || undefined,
      modelReasoningEffort: r.effort || undefined,
      webSearchMode: this.kind === "prep" ? "live" : "disabled",
    };
    const id = this.thread?.id ?? this.resumeId;
    this.thread = id ? codex.resumeThread(id, options) : codex.startThread(options);
    this.engineSessionId = id ?? null;
    this.fast.state = fast ? "on" : null;
    this.meta({ model: `codex · ${entry?.name && model ? entry.name : model || "默认"}` });
  }

  /** Use the role's (changed) settings from the next message on; false if they point at Claude instead. */
  async applyModel() {
    if (!String(loadSettings().agent[this.role].model).startsWith("codex:")) return false;
    if (this.running) this.reopen = true; // the current turn keeps its thread; drain() reopens before the next one
    else await this.openThread();
    return true;
  }

  send(text, { hidden = false, audio = null } = {}) {
    if (this.state === "closed" || this.state === "error") throw Object.assign(new Error("会话已结束"), { status: 409 });
    if (!hidden) {
      const msg = { id: crypto.randomUUID(), role: "user", text, done: true, ...(audio?.length ? { audio } : {}) };
      this.messages.push(msg);
      this.emit("bubble", msg);
    }
    this.enqueue(this.withClock(translate(text)));
  }

  withClock(text) {
    const s = this.kind === "interview" ? activeSession() : null;
    if (!s) return text;
    const c = clock(s);
    return `[Hanaseru] 面接 ${s.id}（${s.mode}）: 経過 ${c.elapsed}分 / 予定 ${s.minutes}分（残り ${c.remaining}分）｜フェーズ目安: ${c.phase}\n\n${text}`;
  }

  enqueue(text) {
    this.queue.push(text);
    this.meta({ state: "busy", status: "思考中…" });
    if (!this.running) this.drain();
  }

  async drain() {
    this.running = true;
    while (this.queue.length && this.state !== "closed") {
      if (this.reopen) { this.reopen = false; await this.openThread(); }
      const input = this.queue.shift();
      this.turnBubbles = [];
      this.abort = new AbortController();
      try {
        const { events } = await this.thread.runStreamed(input, { signal: this.abort.signal });
        for await (const e of events) this.onEvent(e);
      } catch (e) {
        if (this.state !== "closed") this.meta({ state: "error", status: null, error: e.message });
        break;
      }
    }
    this.running = false;
  }

  onEvent(e) {
    const it = e.item;
    if (e.type === "thread.started") this.engineSessionId = e.thread_id; // to continue this conversation later
    if (it?.type === "agent_message" && e.type !== "item.started") {
      const b = this.bubble(it.id);
      if (!this.turnBubbles?.includes(b)) this.turnBubbles?.push(b);
      b.text = it.text;
      if (e.type === "item.completed") { this.finalize(b); if (this.status) this.meta({ status: null }); }
      else { b.done = false; this.emit("bubble", b); }
    } else if (it?.type === "command_execution") {
      if (e.type === "item.started") {
        this.markAsides();
        this.meta({ status: toolStatus("Bash", { command: it.command }) });
      }
      if (e.type === "item.completed") {
        this.collectCards(it.aggregated_output);
        if (/session\.mjs["']?\s+end/.test(it.command)) this.switchRole("review");
      }
    } else if (it?.type === "web_search" && e.type === "item.started") this.meta({ status: "联网搜索…" });
    else if (it?.type === "file_change" && e.type === "item.completed") this.meta({ status: "写入文件…" });
    else if (it?.type === "error") console.error("codex:", it.message); // config warnings and the like; not fatal
    else if (e.type === "turn.completed") {
      for (const b of this.messages) if (b.role === "assistant" && !b.done) this.finalize(b);
      this.flushCards();
      const reviewReady = this.checkReview();
      if (!this.queue.length) this.meta({ state: "idle", status: null, reviewReady, error: null });
    } else if (e.type === "turn.failed" || e.type === "error") {
      this.meta({ state: "error", status: null, error: e.error?.message ?? e.message });
    }
  }

  /** Messages written before a tool call in the same turn are progress notes ("我先读取……"), not the reply. */
  markAsides() {
    for (const b of this.turnBubbles ?? []) if (!b.aside && b.done) { b.aside = true; this.emit("bubble", b); }
    this.turnBubbles = [];
  }

  async switchRole(role) {
    this.meta({ role });
    // The review continues this conversation, so a Claude model chosen for "review" can't take over here.
    if (!(await this.applyModel()) && role === "review") this.meta({ note: "复盘设置的是 Claude 模型，复盘接着面试的对话进行，所以继续用面试官的模型。" });
  }

  close() {
    if (this.state === "closed") return;
    this.state = "closed";
    this.queue = [];
    this.abort?.abort();
    this.meta({ status: null });
  }
}
