// 面试 / 调研: setup forms, the chat with the interviewer, timer, composer.
import { t, tm } from "../core/i18n.js";
import { api } from "../core/api.js";
import { $, SPEAKER, esc, toast } from "../core/dom.js";
import { renderMarkdown } from "../core/markdown.js";
import { store } from "../core/settings.js";
import { japaneseOnly } from "../core/text.js";
import { interviewing, listening, updateListenUi } from "./listen.js";
import { voice, voiceOff, voiceTurn, voiceUi } from "./voice.js";
import { handleStartError } from "../settings/engines.js";
import { FAST_REASONS, ROLE_NAMES, loadAgentSettings, loadModels, modelLabel, models, renderModelLines } from "../settings/models.js";
import { ttsSay, ttsStop } from "../speech/tts.js";
import { audioPlayer } from "../views/audio-player.js";
import { studyCardHtml } from "../views/card-html.js";
import { renderOnboard } from "../views/onboard.js";
import { asr, langToggle, micButton } from "../voice/input.js";

export const iv = { session: null, messages: [], nodes: new Map(), es: null, timer: null, clock: null, autoread: store.get("autoread", false), rec: null,
  listenOnly: store.get("listenOnly", false), // only while ttsSource() exists
  revealed: new Set(),                        // bubbles shown anyway in listen-only mode
  pendingAudio: [] };
                         // recordings (upload promises) of the answer in the input box
$("#iv-minutes").innerHTML = [30, 35, 40, 45, 50, 55, 60].map((m) => `<option value="${m}">${t("{0} 分钟", m)}</option>`).join("");
export async function renderInterviewSetup() {
  renderOnboard().catch(() => {});
  const [s, companies] = await Promise.all([loadAgentSettings(), api("/api/companies").catch(() => ({ targets: [], prepped: [] }))]);
  if (!$("#iv-minutes").dataset.init) {
    $("#iv-minutes").value = String(s.defaultMinutes);
    $("#iv-mode").value = s.defaultMode;
    $("#iv-minutes").dataset.init = "1";
  }
  $("#company-list").innerHTML = [...companies.targets.map((c) => `<option value="${esc(c.name)}">${esc(c.role)}</option>`), ...companies.prepped.map((p) => `<option value="${esc(p)}">${t("已调研")}</option>`)].join("");
  $("#prepped").textContent = companies.prepped.length ? t("已调研：") + companies.prepped.join("、") : "";
  renderModelLines();
  if (!models) loadModels().then(renderModelLines).catch(() => {}); // names instead of aliases once the pool is known
}
export async function startAgent(body) {
  if (iv.session && iv.session.state === "busy" && !confirm(t("上一个会话还在进行，确定要结束它并开始新的吗？"))) return;
  try {
    await api("/api/agent/start", { ...body, force: true });
    location.hash = "#interview";
  } catch (e) { handleStartError(e); }
}
$("#form-interview").onsubmit = (e) => { e.preventDefault(); startAgent({ kind: "interview", company: $("#iv-company").value, minutes: Number($("#iv-minutes").value), mode: $("#iv-mode").value, notes: $("#iv-notes").value }); };
// 面试设定: free text for the interviewer (kind of interview, who asks, what to stress or avoid); remembered.
$("#iv-notes").value = store.get("ivNotes", "");
$("#iv-notes").oninput = (e) => store.set("ivNotes", e.target.value);
$("#iv-presets").onclick = (e) => {
  const preset = e.target.closest("[data-preset]")?.dataset.preset;
  if (!preset) return;
  const box = $("#iv-notes");
  box.value = box.value.trim() ? box.value.trim() + "\n" + preset : preset;
  store.set("ivNotes", box.value);
  box.focus();
};
$("#form-prep").onsubmit = (e) => { e.preventDefault(); startAgent({ kind: "prep", company: $("#prep-company").value }); };
export function connectEvents() {
  if (iv.es) return;
  iv.es = new EventSource("/api/agent/events");
  const turn = (next) => {
    const was = iv.session?.state;
    iv.session = next;
    if (was !== "idle" && next?.state === "idle") setTimeout(voiceTurn, 80); // the interviewer finished a turn
  };
  iv.es.addEventListener("snapshot", (e) => { const d = JSON.parse(e.data); iv.messages = d.messages; turn(d.session); renderChat(true); });
  iv.es.addEventListener("meta", (e) => { turn(JSON.parse(e.data)); renderChat(false); });
  iv.es.addEventListener("bubble", (e) => {
    const b = JSON.parse(e.data);
    const i = iv.messages.findIndex((m) => m.id === b.id);
    const wasDone = i >= 0 && iv.messages[i].done;
    if (i >= 0) iv.messages[i] = b; else iv.messages.push(b);
    renderBubble(b);
    // Read aloud only the interviewer: not research reports, and not the debrief that follows the interview.
    if (b.role === "assistant" && b.done && !wasDone && !b.aside && interviewing() && (iv.autoread || listening() || voice.on) && !document.hidden) ttsSay(japaneseOnly(b.text));
  });
  iv.es.addEventListener("delta", (e) => {
    const { id, text } = JSON.parse(e.data);
    const b = iv.messages.find((m) => m.id === id);
    if (!b) return;
    b.text += text;
    b.done = false;
    renderBubble(b);
  });
  iv.es.onerror = () => { $("#typing").textContent = t("与本地服务的连接中断，正在重连…"); };
}
export const nearBottom = () => window.innerHeight + window.scrollY >= document.body.scrollHeight - 160;
export function renderBubble(b) {
  const stick = nearBottom();
  let el = iv.nodes.get(b.id);
  if (!el) {
    el = document.createElement("div");
    iv.nodes.set(b.id, el);
    $("#msgs").append(el);
  }
  if (b.role === "assistant" && !b.text.trim()) { el.hidden = true; return; }
  el.hidden = false;
  el.className = `msg ${b.role}${b.role === "assistant" && !b.done ? " streaming" : ""}${b.aside ? " aside" : ""}`;
  if (b.role === "cards") el.innerHTML = `<div class="study-cards">${b.cards.map(studyCardHtml).join("")}</div>`;
  else if (b.role === "assistant") {
    const said = japaneseOnly(b.text);
    el.innerHTML = `<div class="msg-body">${b.done ? (b.aside ? "" : `<button class="speak sm" data-tts="${esc(said)}" title="${t("朗读")}" aria-label="${t("朗读")}">${SPEAKER}</button>`) + renderMarkdown(b.ruby ?? b.text) : esc(b.text)}</div>`
      + (b.aside ? "" : `<div class="msg-reveal">${b.done && said ? `<button type="button" data-tts="${esc(said)}">${t("▶ 再听一次")}</button>` : ""}<button type="button" data-reveal="${esc(b.id)}">${t("显示原文")}</button></div>`);
    el.classList.toggle("revealed", iv.revealed.has(b.id));
  } else el.innerHTML = esc(b.text) + (b.audio ?? []).map(audioPlayer).join("");
  if (stick) window.scrollTo({ top: document.body.scrollHeight });
}
export function renderChat(full) {
  const s = iv.session;
  const active = s && s.state !== "closed";
  $("#iv-setup").hidden = Boolean(active);
  $("#iv-chat").hidden = !active;
  if (!active) { renderInterviewSetup().catch(() => {}); stopClock(); return; }
  if (full) { $("#msgs").innerHTML = ""; iv.nodes.clear(); iv.messages.forEach(renderBubble); }
  $("#chat-title").textContent = s.kind === "interview" ? t("{0} · {1} 分钟 · {2}", s.company, s.minutes, s.mode) : t("调研：{0}", s.company);
  $("#chat-role").textContent = ROLE_NAMES[s.role];
  $("#chat-model").textContent = (s.model ? modelLabel(s) : t("模型…")) + " ▾";
  const fast = $("#chat-fast");
  fast.hidden = !s.fast.requested && s.fast.state !== "on";
  fast.className = "chip" + (s.fast.state === "on" ? " fast-on" : "");
  fast.textContent = s.fast.state === "on" ? "↯ fast" : s.fast.state === "cooldown" ? t("fast 冷却中") : t("fast 未生效");
  fast.title = s.fast.state === "on" ? t("fast mode 已开启（以 Claude Code 返回为准）") : FAST_REASONS[s.fast.reason] ?? t("等待 Claude Code 返回状态");
  $("#btn-interrupt").hidden = s.kind !== "interview" || s.role !== "interviewer";
  $("#btn-autoread").setAttribute("aria-pressed", String(iv.autoread));
  // Voice, listen-only and auto-read are for the interviewer only (not research, not the debrief).
  const asInterviewer = interviewing();
  $("#btn-voice").hidden = $("#btn-listen").hidden = $("#btn-autoread").hidden = !asInterviewer;
  if (voice.on && !asInterviewer) voiceOff();
  updateListenUi();
  voiceUi();
  const busy = s.state === "busy" || s.state === "starting";
  $("#typing").innerHTML = busy ? `<span class="dots"><i></i><i></i><i></i></span>${esc(s.status ? tm(s.status) : t("思考中…"))}` : "";
  $("#btn-send").disabled = busy || s.state === "error";
  const notice = [];
  if (s.error) notice.push(`<div class="notice err">${esc(tm(s.error))}${/log ?in/i.test(s.error) ? `<br>${t("登录可能已过期：在「设置 → AI 引擎」里重新登录后再试。")}` : ""}</div>`);
  if (s.reviewReady) notice.push(`<div class="notice ok">${t("复盘已生成 →")} <a href="#reviews/${encodeURIComponent(s.interviewId)}">${t("查看复盘")}</a>　${t("卡片也已加入「复习」。")}</div>`);
  if (s.kind === "prep" && s.state === "idle") notice.push(`<div class="notice ok">${t("调研完成后可以直接开始模拟面试：点「结束会话」回到开始页。")}</div>`);
  $("#chat-notice").innerHTML = notice.join("");
  if (s.kind === "interview") startClock(); else stopClock();
}
export async function pollClock() {
  iv.clock = await api("/api/session").catch(() => null);
}
export function tickClock() {
  const c = iv.clock;
  const el = $("#timer");
  if (!c?.active || iv.session?.kind !== "interview") { el.hidden = true; return; }
  el.hidden = false;
  const elapsed = (Date.now() - Date.parse(c.startedAt)) / 60000;
  const ratio = elapsed / c.minutes;
  const phase = ratio >= 1 ? t("时间到 → 收尾") : c.phases.find(([end]) => ratio < end)[1];
  const mm = (x) => `${Math.floor(x)}:${String(Math.floor((x % 1) * 60)).padStart(2, "0")}`;
  $("#timer-phase").innerHTML = `<span lang="ja">${esc(phase)}</span>`;
  $("#timer-text").textContent = t("已用 {0} · 剩余 {1}", mm(elapsed), mm(Math.max(0, c.minutes - elapsed)));
  $("#timer-bar").style.width = Math.min(100, ratio * 100) + "%";
  el.classList.toggle("late", ratio >= 0.92);
}
export function startClock() {
  if (iv.timer) return;
  pollClock().then(tickClock);
  let n = 0;
  iv.timer = setInterval(() => { if (++n % 10 === 0) pollClock(); tickClock(); }, 1000);
}
export function stopClock() { clearInterval(iv.timer); iv.timer = null; $("#timer").hidden = true; }
export async function sendText(text, { audio = true } = {}) {
  text = text.trim();
  if (!text) return;
  const saved = audio ? (await Promise.all(iv.pendingAudio)).filter(Boolean) : [];
  const body = { text };
  if (saved.length) Object.assign(body, { audio: saved.map((r) => r.id), seconds: Object.fromEntries(saved.map((r) => [r.id, r.seconds])) });
  try {
    await api("/api/agent/send", body);
    if (audio) iv.pendingAudio = [];
    if (voice.on) { clearTimeout(voice.timer); voice.rec?.cancel(); voice.rec = null; voice.said = null; voice.phase = "waiting"; voiceUi(); }
    return true;
  } catch (e) { toast(t("发送失败：") + e.message); return false; }
}
export const input = $("#input");
export const autosize = () => { input.style.height = "auto"; input.style.height = input.scrollHeight + 2 + "px"; };
input.addEventListener("input", () => { autosize(); if (!input.value.trim()) iv.pendingAudio = []; });
$("#composer").onsubmit = async (e) => {
  e.preventDefault();
  if (stopMic()) return; // a recording is being turned into text: check it, then send
  if (await sendText(input.value)) { input.value = ""; autosize(); }
};
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); $("#composer").requestSubmit(); }
});
$("#btn-interrupt").onclick = () => { if (confirm(t("提前结束面试并开始复盘？"))) { voiceOff(); sendText("中断", { audio: false }); } };
$("#btn-close").onclick = async () => {
  if (iv.session?.state === "busy" && !confirm(t("会话还在进行，确定结束吗？"))) return;
  if (iv.session?.kind === "interview" && iv.session.role === "interviewer" && !confirm(t("面试还没复盘，结束会话后需要在终端里用 /review 补做。确定结束吗？"))) return;
  await api("/api/agent/close", {}).catch(() => {});
  iv.session = { ...iv.session, state: "closed" };
  renderChat(false);
};
$("#btn-autoread").onclick = () => { iv.autoread = !iv.autoread; store.set("autoread", iv.autoread); $("#btn-autoread").setAttribute("aria-pressed", String(iv.autoread)); if (!iv.autoread && !listening() && !voice.on) ttsStop(); };
// Interviews are mostly Japanese; on a fast engine (GPU Whisper, OpenAI) mixing costs nothing, so default to it there.
export const ivLang = langToggle($("#iv-lang"), "ivLang", () => (asr.engine === "openai" || (asr.engine === "whisper" && asr.whisperStatus?.usingGpu) ? "mix" : "ja-JP"));
export const stopMic = micButton($("#btn-mic"), input, autosize, ivLang, (got) => { iv.pendingAudio.push(uploadRecording(got)); });
/** Keep the recording of an answer (interviews only). → { id, url, seconds } or null */
export async function uploadRecording({ blob, seconds }) {
  if (iv.session?.kind !== "interview" || !blob?.size) return null;
  try {
    const res = await fetch(`/api/recordings?ch=main&seconds=${seconds.toFixed(1)}`, { method: "POST", headers: { "Content-Type": blob.type || "audio/webm" }, body: blob });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(tm(d.error) || res.statusText);
    return d;
  } catch (e) { console.warn("recording not saved:", e.message); return null; }
}
