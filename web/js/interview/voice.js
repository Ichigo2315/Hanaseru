// 语音面试: hands-free loop (read the question → record → silence → transcribe → send).
import { t } from "../core/i18n.js";
import { $, esc, toast } from "../core/dom.js";
import { settings } from "../core/settings.js";
import { japaneseOnly } from "../core/text.js";
import { autosize, input, iv, ivLang, sendText, stopMic, uploadRecording } from "./chat.js";
import { ttsBusy, ttsChain, ttsSay, ttsSource, ttsStop } from "../speech/tts.js";
import { mmss } from "../views/audio-player.js";
import { ENGINE_NAMES, SILENT, asr, engineProblem, micError, record, recording, transcribeRecording } from "../voice/input.js";

// A loop with no keyboard: the interviewer's turn is read aloud (if there is a voice), then the mic opens;
// once you have spoken and then stay quiet for settings.vadSilence seconds the answer is transcribed and,
// after a short countdown, sent. Needs a recording engine (local Whisper / OpenAI).
// Silence detection: the first 0.4 s give the room's noise floor; louder than ~3× that is speech.
export const voice = { on: false, phase: "idle", rec: null, timer: 0, said: null, heard: false, loud: 0, quiet: 0, floor: null, frames: [], level: 0, seconds: 0 };
export const canVoice = () => iv.session?.kind === "interview" && iv.session.role === "interviewer";
export function lastQuestion() {
  const i = iv.messages.findLastIndex((m) => m.role === "user");
  return iv.messages.slice(i + 1).filter((m) => m.role === "assistant" && !m.aside && m.done).map((m) => m.text).join("\n");
}
export async function voiceTurn() {
  if (!voice.on || !["idle", "waiting"].includes(voice.phase) || !canVoice() || iv.session?.state !== "idle") return;
  voice.phase = "speaking";
  voiceUi();
  await ttsChain;
  if (!voice.on || voice.phase !== "speaking") return;
  if (iv.session?.state !== "idle") { voice.phase = "waiting"; return voiceUi(); }
  voiceListen();
}
export async function voiceListen() {
  clearTimeout(voice.timer);
  Object.assign(voice, { phase: "listening", said: null, heard: false, loud: 0, quiet: 0, floor: null, frames: [], level: 0, seconds: 0 });
  voiceUi();
  try {
    voice.rec = await record({ onLevel: vadLevel, onTick: (sec) => { voice.seconds = sec; voiceTick(); }, onLimit: voiceFinish });
  } catch (e) { toast(micError(e)); voiceOff(); return; }
  if (!voice.on || voice.phase !== "listening") { voice.rec?.cancel(); voice.rec = null; }
}
export function vadLevel(rms) {
  voice.level = rms;
  if (voice.frames.length < 5) { // ~0.4 s of 80 ms frames
    voice.frames.push(rms);
    if (voice.frames.length === 5) voice.floor = [...voice.frames].sort((a, b) => a - b)[2];
    return;
  }
  const threshold = Math.max(0.008, Math.min(voice.floor, 0.015) * 3);
  if (rms > threshold) {
    voice.loud += 80;
    voice.quiet = 0;
    if (!voice.heard && voice.loud >= 240) { voice.heard = true; voiceUi(); }
  } else {
    voice.quiet += 80;
    if (!voice.heard && voice.quiet > 300) voice.loud = 0;
    if (voice.heard && voice.quiet >= settings.vadSilence * 1000) voiceFinish();
  }
}
export async function voiceFinish() {
  if (voice.phase !== "listening" || !voice.rec) return;
  const r = voice.rec;
  voice.rec = null;
  voice.phase = "transcribing";
  voiceUi();
  const got = await r.stop();
  if (!voice.on) return;
  if (!voice.heard || got.peak < SILENT) { toast(t("没有听到声音，请再说一次")); return voiceListen(); }
  const upload = uploadRecording(got);
  try {
    const { text } = await transcribeRecording(got, ivLang());
    if (!voice.on) return;
    if (!text) { toast(t("没有识别出文字，请再说一次")); return voiceListen(); }
    voice.said = { text, upload };
    if (settings.voiceAutosend) { voice.phase = "confirm"; voiceUi(); voice.timer = setTimeout(voiceSend, 3000); }
    else voiceEdit();
  } catch (e) {
    toast(t("语音识别失败：") + e.message);
    voice.phase = "retry";
    voiceUi();
  }
}
export async function voiceSend() {
  clearTimeout(voice.timer);
  if (voice.phase !== "confirm" || !voice.said) return;
  const { text, upload } = voice.said;
  voice.said = null;
  voice.phase = "sending";
  voiceUi();
  iv.pendingAudio.push(upload);
  if (!(await sendText(text))) voiceEdit({ text, upload: null });
}
/** Put the answer into the input box to correct it; sending it continues the loop. */
export function voiceEdit(said = voice.said) {
  clearTimeout(voice.timer);
  if (said) {
    input.value = (input.value.trim() ? input.value.replace(/\s*$/, "") + " " : "") + said.text;
    autosize();
    if (said.upload) iv.pendingAudio.push(said.upload);
  }
  voice.said = null;
  voice.phase = "editing";
  voiceUi();
  input.focus();
}
export function voiceOn() {
  if (!recording()) { toast(t("语音面试要用录音识别：设置 → 语音输入 → 语音识别引擎 选本机 Whisper 或 OpenAI")); return; }
  const problem = engineProblem();
  if (problem) { toast(problem); return; }
  stopMic();
  voice.on = true;
  if (!ttsSource()) toast(t("没有可用的朗读声音：面试官的话只显示文字，看完直接回答就行"));
  if (iv.session?.state === "idle") {
    if (!ttsBusy) ttsSay(japaneseOnly(lastQuestion())); // hear the current question first
    voice.phase = "idle";
    voiceTurn();
  } else { voice.phase = "waiting"; voiceUi(); }
}
export function voiceOff() {
  if (!voice.on && voice.phase === "idle") return;
  voice.on = false;
  clearTimeout(voice.timer);
  voice.rec?.cancel();
  voice.rec = null;
  voice.said = null;
  voice.phase = "idle";
  ttsStop();
  voiceUi();
}
$("#btn-voice").onclick = () => (voice.on ? voiceOff() : voiceOn());
export const VB_DOT = '<span class="rec-dot"></span>';
export const VB_WAVE = '<span class="wave"><i></i><i></i><i></i><i></i></span>';
export function voiceUi() {
  const bar = $("#voice-bar");
  $("#btn-voice").setAttribute("aria-pressed", String(voice.on));
  bar.hidden = !voice.on;
  if (!voice.on) { bar.innerHTML = ""; return; }
  const btn = (act, label, primary = false) => `<button type="button" class="btn${primary ? " primary" : ""}" data-vb="${act}">${label}</button>`;
  const off = btn("off", t("退出语音"));
  let state = "", text = "", said = "", actions = "";
  const p = voice.phase;
  if (ttsBusy && ["idle", "waiting", "speaking"].includes(p)) {
    state = t("{0} 面试官在说话", VB_WAVE); text = t("说完后自动开始录音"); actions = btn("skip", t("跳过，直接回答"));
  } else if (p === "waiting" || p === "speaking" || p === "sending" || p === "idle") {
    state = `<span class="dots"><i></i><i></i><i></i></span> ${p === "sending" ? t("发送中") : t("面试官在想")}`; text = t("轮到你时会自动开始录音");
  } else if (p === "listening") {
    state = `${VB_DOT} ${voice.heard ? t("在听") : t("请回答")}`;
    text = `<span class="meter"><i id="vb-level"></i></span> <span class="vb-time" id="vb-time">${mmss(voice.seconds)}</span> · ${voice.heard ? t("停顿 {0} 秒自动结束", settings.vadSilence) : t("开口说话就会开始计时")}`;
    actions = btn("done", t("说完了"), true) + btn("redo", t("重录"));
  } else if (p === "transcribing") {
    state = `<span class="dots"><i></i><i></i><i></i></span> ${t("识别中")}`; text = `${esc(ENGINE_NAMES[asr.engine])}`;
  } else if (p === "confirm") {
    state = t("即将发送"); said = esc(voice.said?.text ?? ""); actions = btn("send", t("立即发送"), true) + btn("edit", t("修改")) + btn("redo", t("重录"));
  } else if (p === "editing") {
    state = t("已填入输入框"); text = t("改好后按 Enter 发送，发送后继续语音面试"); actions = btn("redo", t("重录"));
  } else if (p === "retry") {
    state = t("识别失败"); text = t("可以重录，或者直接打字"); actions = btn("redo", t("重录"), true);
  }
  bar.innerHTML = `<span class="vb-state">${state}</span><span class="vb-text">${text}</span><span class="vb-actions">${actions}${off}</span>`
    + (said ? `<div class="vb-said" lang="ja">${said}</div><i class="countdown" style="--count:3s"></i>` : "");
  bar.querySelector(".rec-dot")?.classList.toggle("idle", p === "listening" && !voice.heard);
}
export function voiceTick() {
  const lv = $("#vb-level");
  if (lv) lv.style.width = Math.min(100, voice.level * 400) + "%";
  const time = $("#vb-time");
  if (time) time.textContent = mmss(voice.seconds);
}
$("#voice-bar").onclick = (e) => {
  const act = e.target.closest("[data-vb]")?.dataset.vb;
  if (!act) return;
  if (act === "off") voiceOff();
  else if (act === "skip") { ttsStop(); voice.phase = "speaking"; voiceUi(); if (iv.session?.state === "idle") voiceListen(); }
  else if (act === "done") voiceFinish();
  else if (act === "redo") { clearTimeout(voice.timer); voice.rec?.cancel(); voice.rec = null; voice.said = null; voiceListen(); }
  else if (act === "send") voiceSend();
  else if (act === "edit") voiceEdit();
};
// Space ends the answer, Esc during the countdown switches to editing (not while typing).
document.addEventListener("keydown", (e) => {
  if (!voice.on || e.target.closest?.("input, textarea, select, [contenteditable]")) return;
  if (e.code === "Space" && voice.phase === "listening") { e.preventDefault(); voiceFinish(); }
  else if (e.key === "Escape" && voice.phase === "confirm") { e.preventDefault(); voiceEdit(); }
  else if (e.key === "Enter" && voice.phase === "confirm") { e.preventDefault(); voiceSend(); }
});
