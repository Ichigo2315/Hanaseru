// 会话: free conversation with the AI on the server's study channel.
import { t, tm } from "../core/i18n.js";
import { api } from "../core/api.js";
import { $, esc, toast } from "../core/dom.js";
import { renderMarkdown } from "../core/markdown.js";
import { store } from "../core/settings.js";
import { iv, nearBottom } from "../interview/chat.js";
import { handleStartError } from "../settings/engines.js";
import { ENGINE_LABEL, modelLabel, toggleModelPop } from "../settings/models.js";
import { studyCardHtml } from "./card-html.js";
import { FILTER_KEYS, cf } from "./cards.js";
import { fmtWhen } from "./history.js";
import { renderReviews } from "./reviews.js";
import { refreshStats } from "./stats.js";
import { langToggle, micButton } from "../voice/input.js";

export const st = { session: null, messages: [], nodes: new Map(), es: null, viewing: null };
export function studyConnect() {
  if (st.es) return;
  st.es = new EventSource("/api/agent/events?ch=study");
  st.es.addEventListener("snapshot", (e) => {
    const d = JSON.parse(e.data);
    if (st.viewing && !(d.session && d.session.state !== "closed")) return; // keep showing the opened conversation
    st.viewing = null;
    st.session = d.session;
    st.messages = d.messages;
    studyRender(true);
  });
  st.es.addEventListener("meta", (e) => { st.session = JSON.parse(e.data); studyRender(false); });
  st.es.addEventListener("bubble", (e) => {
    const b = JSON.parse(e.data);
    const i = st.messages.findIndex((m) => m.id === b.id);
    if (i >= 0) st.messages[i] = b; else st.messages.push(b);
    studyBubble(b);
    studyRender(false);
    if (b.role === "cards") refreshStats();
  });
  st.es.addEventListener("delta", (e) => {
    const { id, text } = JSON.parse(e.data);
    const b = st.messages.find((m) => m.id === id);
    if (!b) return;
    b.text += text;
    b.done = false;
    studyBubble(b);
  });
  st.es.onerror = () => { $("#st-typing").textContent = t("与本地服务的连接中断，正在重连…"); };
}
export function studyBubble(b) {
  const stick = nearBottom();
  let el = st.nodes.get(b.id);
  if (!el) {
    el = document.createElement("div");
    st.nodes.set(b.id, el);
    $("#st-msgs").append(el);
  }
  if (b.role === "assistant" && !b.text.trim()) { el.hidden = true; return; }
  el.hidden = false;
  el.className = `msg ${b.role}${b.role === "assistant" && !b.done ? " streaming" : ""}${b.aside ? " aside" : ""}`;
  if (b.role === "cards") el.innerHTML = `<div class="study-cards">${b.cards.map(studyCardHtml).join("")}</div>`;
  else if (b.role === "assistant") el.innerHTML = b.done ? renderMarkdown(b.ruby ?? b.text) : esc(b.text);
  else el.textContent = b.text;
  if (stick) window.scrollTo({ top: document.body.scrollHeight });
}
export function studyRender(full) {
  const s = st.session;
  const active = Boolean(s && s.state !== "closed");
  const shown = active || st.viewing; // a saved conversation opened from 历史 is shown until the next message continues it
  if (full) { $("#st-msgs").innerHTML = ""; st.nodes.clear(); if (shown) st.messages.forEach(studyBubble); }
  $("#st-intro").hidden = Boolean(shown) && st.messages.some((m) => m.role === "user");
  $("#st-new").hidden = !shown;
  $("#st-title").textContent = shown ? (st.viewing?.title ?? st.messages.find((m) => m.role === "user")?.text ?? "").slice(0, 40) : "";
  $("#st-model").textContent = modelLabel(active ? s : st.viewing ? { engine: st.viewing.engine, model: st.viewing.model } : null, "study") + " ▾";
  const busy = active && (s.state === "busy" || s.state === "starting");
  $("#st-typing").innerHTML = busy ? `<span class="dots"><i></i><i></i><i></i></span>${esc(s.status ? tm(s.status) : t("思考中…"))}` : "";
  $("#st-send").disabled = busy;
  $("#st-notice").innerHTML = active && s.error
    ? `<div class="notice err">${esc(tm(s.error))}${/log ?in/i.test(s.error) ? `<br>${t("登录可能已过期：在「设置 → AI 引擎」里重新登录后再试。")}` : ""}</div>`
    : !active && st.viewing ? `<div class="notice">${t("这是 {0} 的对话（{1}）。直接发消息就能接着聊。", esc(fmtWhen(st.viewing.updatedAt)), esc(ENGINE_LABEL[st.viewing.engine] ?? ""))}</div>` : "";
}
/** The next message starts a new conversation about this interview's debrief ({ id, title }), or null. */
export function studyAbout(about) {
  st.about = about;
  const el = $("#st-about");
  el.hidden = !about;
  if (!about) return;
  el.innerHTML = `<span>${t("关于面试复盘：")}<b>${esc(about.title)}</b> · ${t("发送后会开始一段新对话，AI 会先读这场面试的记录和复盘")}</span><button type="button" class="link-btn" aria-label="${t("取消")}">✕</button>`;
  el.querySelector("button").onclick = () => studyAbout(null);
  setTimeout(() => stInput.focus(), 0);
}

export async function studyAsk(text) {
  text = text.trim();
  if (!text) return false;
  const s = st.session;
  try {
    if (st.about) {
      await api("/api/agent/start", { kind: "study", question: text, interview: st.about.id, force: true });
      st.viewing = null;
      studyAbout(null);
      return true;
    }
    if (st.viewing) {
      await api("/api/agent/resume", { id: st.viewing.id, text });
      st.viewing = null; // the live session's snapshot takes over
      return true;
    }
    if (!s || s.state === "closed" || s.state === "error") await api("/api/agent/start", { kind: "study", question: text, force: true });
    else await api("/api/agent/send", { text, ch: "study" });
    return true;
  } catch (e) { handleStartError(e); return false; }
}
export const stInput = $("#st-input");
export const stAutosize = () => { stInput.style.height = "auto"; stInput.style.height = stInput.scrollHeight + 2 + "px"; };
stInput.addEventListener("input", stAutosize);
stInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); $("#st-composer").requestSubmit(); }
});
export const stLang = langToggle($("#st-lang"), "studyLang2", () => "mix"); // questions mix Chinese and Japanese
export const stopStudyMic = micButton($("#st-mic"), stInput, stAutosize, stLang);
$("#st-composer").onsubmit = async (e) => {
  e.preventDefault();
  if (stopStudyMic()) return;
  if ($("#st-send").disabled) return;
  if (await studyAsk(stInput.value)) { stInput.value = ""; stAutosize(); }
};
$("#st-examples").onclick = (e) => {
  const q = e.target.closest(".ex-q");
  if (q) { stInput.value = q.textContent; stAutosize(); $("#st-composer").requestSubmit(); }
};
export async function newStudyChat() {
  await api("/api/agent/close", { ch: "study" }).catch(() => {});
  st.viewing = null;
  st.session = null;
  st.messages = [];
  studyRender(true);
}
$("#st-new").onclick = async () => {
  if (st.session?.state === "busy" && !confirm(t("AI 还在回答，确定开始新对话吗？"))) return;
  await newStudyChat();
};
$("#st-model").onclick = () => toggleModelPop($("#st-model-pop"), "study", "study");
$("#chat-model").onclick = () => toggleModelPop($("#chat-model-pop"), "main", iv.session?.role ?? "interviewer");
$("#st-cards").onclick = () => {
  for (const k of FILTER_KEYS) cf[k] = "";
  cf.source = "study";
  store.set("cardFilters", cf);
  location.hash = "#cards";
};
document.addEventListener("click", async (e) => {
  const b = e.target.closest(".study-card [data-del]");
  if (!b) return;
  b.disabled = true;
  try {
    await api("/api/cards/delete", { id: b.dataset.del });
    toast(t("已从卡片库删除"));
    refreshStats();
    const panel = b.closest("[data-review-cards]");
    if (panel) renderReviews(panel.dataset.reviewCards); // the chats update through their own events
  } catch (err) { b.disabled = false; toast(t("删除失败：") + err.message); }
});
