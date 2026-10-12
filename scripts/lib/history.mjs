// Saved free-study conversations: data/conversations/<id>.json, written while the chat goes on.
// Each keeps the engine's own session id (Claude Code session / Codex thread) so it can be continued later.
import fs from "node:fs";
import path from "node:path";
import { DATA, readJson, writeJson } from "./store.mjs";

const DIR = path.join(DATA, "conversations");
const file = (id) => {
  if (!/^[\w-]{6,64}$/.test(String(id))) throw Object.assign(new Error("bad conversation id"), { status: 400 });
  return path.join(DIR, `${id}.json`);
};

export function saveConversation(conv) {
  writeJson(file(conv.id), conv);
}

export function loadConversation(id) {
  const conv = readJson(file(id), null);
  if (!conv) throw Object.assign(new Error("没有这段对话"), { status: 404 });
  return conv;
}

export function deleteConversation(id) {
  fs.rmSync(file(id), { force: true });
  return { ok: true };
}

/** Newest first, without the messages. */
export function listConversations() {
  if (!fs.existsSync(DIR)) return [];
  return fs.readdirSync(DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => readJson(path.join(DIR, f), null))
    .filter(Boolean)
    .map(({ id, title, createdAt, updatedAt, engine, model, messages = [] }) => ({
      id, title, createdAt, updatedAt, engine, model,
      turns: messages.filter((m) => m.role === "user").length,
      cards: messages.filter((m) => m.role === "cards").reduce((n, m) => n + m.cards.filter((c) => !c.deleted).length, 0),
    }))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

/** Keep a conversation file in sync with a live session (debounced; only once the user has said something). */
export function trackConversation(session, { id, createdAt = new Date().toISOString() }) {
  let timer = 0;
  const save = () => {
    if (session.forgetHistory) return; // deleted from 历史 while a save was still pending
    const messages = session.messages.filter((m) => m.role !== "system" && (m.done || m.role === "cards"));
    const first = messages.find((m) => m.role === "user");
    if (!first) return;
    saveConversation({
      id,
      title: first.text.replace(/\s+/g, " ").trim().slice(0, 60),
      createdAt,
      updatedAt: new Date().toISOString(),
      engine: session.engine,
      model: session.model,
      engineSessionId: session.engineSessionId ?? null,
      messages,
    });
  };
  session.listeners.add((type) => {
    if (type === "delta") return;
    clearTimeout(timer);
    timer = setTimeout(save, 400);
  });
  session.historyId = id;
}
