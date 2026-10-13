// Speech output: the browser's Japanese voices and the interviewer's voice (browser / OpenAI / none).
import { t } from "../core/i18n.js";
import { api } from "../core/api.js";
import { $, SPEAKER, esc, toast } from "../core/dom.js";
import { setSetting, settings } from "../core/settings.js";
import { plainJp } from "../core/text.js";
import { updateListenUi } from "../interview/listen.js";
import { voiceUi } from "../interview/voice.js";
import { asr } from "../voice/input.js";

$("#set-voice").onchange = (e) => { setSetting("voice", e.target.value); renderTtsSettings(); };
$("#set-tts").onchange = (e) => { ttsStop(); setSetting("tts", e.target.value); renderTtsSettings(); updateListenUi(); };
$("#set-vad").onchange = (e) => setSetting("vadSilence", Number(e.target.value));
$("#set-voice-autosend").onchange = (e) => setSetting("voiceAutosend", e.target.checked);
export const synth = window.speechSynthesis;
if (!synth) document.body.classList.add("no-speech");
export const jaVoices = () => (synth ? synth.getVoices().filter((v) => /^ja(-|_|$)/i.test(v.lang)) : []);
export function fillVoices() {
  const voices = jaVoices();
  const sel = $("#set-voice");
  sel.innerHTML = `<option value="">${t("自动")}</option>` + voices.map((v) => `<option value="${esc(v.voiceURI)}">${esc(v.name)}</option>`).join("");
  sel.value = voices.some((v) => v.voiceURI === settings.voice) ? settings.voice : "";
  $("#voice-hint").textContent = !synth ? t("此浏览器不支持朗读") : voices.length ? "" : t("未找到日语语音，请在系统设置里添加日语语音包");
}
if (synth) synth.onvoiceschanged = () => { if (!$("#view-settings").hidden) { fillVoices(); renderTtsSettings(); } updateListenUi(); };
// The chosen voice, else the best one: Edge's online "Natural" voices (Nanami, Keita), then Google's.
export function pickVoice() {
  const voices = jaVoices();
  return voices.find((v) => v.voiceURI === settings.voice) ?? voices.find((v) => /natural|online/i.test(v.name)) ?? voices.find((v) => /google/i.test(v.name)) ?? voices[0] ?? null;
}
export function speak(text) {
  if (!synth || !text) return;
  ttsStop();
  const u = new SpeechSynthesisUtterance(plainJp(text));
  u.lang = "ja-JP";
  u.rate = settings.rate;
  u.voice = pickVoice();
  synth.speak(u);
}
// ---------- the interviewer's voice ----------
// settings.tts picks the source: the browser's speechSynthesis (free; best in Edge), OpenAI's speech API
// (/api/tts, the user's key), or none — then the interviewer's words are only shown.
// ttsSay() queues text, so the bubbles of one turn are read in order; the returned promise settles when
// everything queued so far has been read. ttsStop() drops the queue.
export let ttsGen = 0;
export let ttsChain = Promise.resolve();
export let ttsCancel = null;
export let ttsBusy = false;
export let ttsInfo = null; // { models, voices } from /api/tts
export const ttsCache = new Map(); // text → object URL: hearing it again costs nothing
/** "browser" | "openai" | null when nothing can read aloud right now. */
export function ttsSource() {
  if (settings.tts === "openai") return asr.openaiStatus?.hasKey ? "openai" : null;
  if (settings.tts === "browser") return synth && jaVoices().length ? "browser" : null;
  return null;
}
export function ttsStop() {
  ttsGen++;
  ttsChain = Promise.resolve();
  ttsCancel?.();
  synth?.cancel();
}
export function ttsSay(text) {
  const said = String(text ?? "").trim();
  if (!said) return ttsChain;
  const g = ttsGen;
  ttsChain = ttsChain.then(() => (g === ttsGen ? speakOnce(said, g) : null)).catch(() => {});
  return ttsChain;
}
export async function speakOnce(text, g) {
  const src = ttsSource();
  if (!src) return;
  ttsBusy = true;
  voiceUi();
  try {
    if (src === "openai") await speakOpenAI(text, g);
    else await speakBrowser(text);
  } catch (e) { toast(t("朗读失败：") + e.message); }
  finally { ttsBusy = false; voiceUi(); }
}
export function speakBrowser(text) {
  return new Promise((resolve) => {
    // Sentence by sentence: Chrome cuts long utterances off, and stopping is quicker.
    const parts = plainJp(text).split(/(?<=[。！？!?\n])/).map((p) => p.trim()).filter(Boolean);
    const voice = pickVoice();
    let i = 0, stopped = false, timer = 0;
    const done = () => { clearTimeout(timer); if (ttsCancel === cancel) ttsCancel = null; resolve(); };
    const cancel = () => { stopped = true; synth.cancel(); done(); };
    ttsCancel = cancel;
    const next = () => {
      if (stopped) return;
      if (i >= parts.length) return done();
      const u = new SpeechSynthesisUtterance(parts[i++]);
      u.lang = "ja-JP";
      u.rate = settings.rate;
      u.voice = voice;
      let fired = false;
      const go = () => { if (fired) return; fired = true; clearTimeout(timer); next(); };
      u.onend = u.onerror = go;
      timer = setTimeout(go, 4000 + (u.text.length * 400) / settings.rate); // some browsers never fire onend
      synth.speak(u);
    };
    synth.cancel();
    next();
  });
}
export async function speakOpenAI(text, g) {
  let url = ttsCache.get(text);
  if (!url) {
    const res = await fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, model: settings.ttsModel, voice: settings.ttsVoice, speed: settings.rate }) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || res.statusText);
    url = URL.createObjectURL(await res.blob());
    ttsCache.set(text, url);
    if (ttsCache.size > 40) { const [k, u] = ttsCache.entries().next().value; URL.revokeObjectURL(u); ttsCache.delete(k); }
  }
  if (g !== ttsGen) return;
  await new Promise((resolve) => {
    const a = new Audio(url);
    const done = () => { if (ttsCancel === cancel) ttsCancel = null; resolve(); };
    const cancel = () => { a.pause(); done(); };
    ttsCancel = cancel;
    a.onended = a.onerror = done;
    a.play().catch(done);
  });
}
export const TTS_SAMPLE = "本日はお時間をいただき、ありがとうございます。まずは簡単に自己紹介をお願いできますか。";
export async function renderTtsSettings() {
  const box = $("#tts-detail");
  if (settings.tts === "browser") {
    const v = pickVoice();
    box.innerHTML = !synth ? `<div class="notice err">${t("此浏览器不支持朗读，换成 OpenAI 或「不朗读」。")}</div>`
      : !v ? `<div class="notice err">${t("没有找到日语语音。{0}或者用 Edge 浏览器打开（自带在线日语语音），或换成 OpenAI。没有声音时面试官的话只显示文字。", /Mac/.test(navigator.platform) ? t("macOS 自带日语语音（Kyoko 等）：在「系统设置 → 辅助功能 → 朗读内容 → 系统语音」里下载。") : t("Windows：在「设置 → 时间和语言 → 语音 → 添加语音」里添加日语。"))}</div><div class="asr-line"><button type="button" class="btn" id="tts-os">${t("打开系统语音设置")}</button></div>`
      : `<p>${t("现在用：")}<b>${esc(v.name)}</b>${t("（上面「日语语音」可以换）。{0}", /natural|online/i.test(v.name) ? "" : `${t("用")} <b>Edge</b> ${t("浏览器打开 Hanaseru 会有微软的在线「自然」语音（Nanami、Keita 等），比系统自带的自然得多。")}`)}</p>`;
  } else if (settings.tts === "openai") {
    if (!ttsInfo) ttsInfo = await api("/api/tts").catch(() => ({ models: ["gpt-4o-mini-tts"], voices: ["coral"] }));
    const hasKey = asr.openaiStatus?.hasKey;
    box.innerHTML = (hasKey ? "" : `<div class="notice err">${t("还没有 OpenAI API key：在上面「语音输入 → 语音识别引擎 → OpenAI」里填写（同一个 key），之前面试官的话只显示文字。")}</div>`)
      + `<p><b>${t("最自然")}</b>${t("，gpt-4o-mini-tts 会按“日企面试官、沉稳礼貌”的口吻读。")}<b>${t("按字数计费")}</b>${t("，一场 45 分钟面试的面试官台词约几美分；同一句重听不会再计费。")}</p>
      <div class="asr-line">${t("模型")} <select id="tts-model">${ttsInfo.models.map((m) => `<option${m === settings.ttsModel ? " selected" : ""}>${esc(m)}</option>`).join("")}</select>
      ${t("声音")} <select id="tts-voice">${ttsInfo.voices.map((m) => `<option${m === settings.ttsVoice ? " selected" : ""}>${esc(m)}</option>`).join("")}</select></div>`;
    $("#tts-model").onchange = (e) => setSetting("ttsModel", e.target.value);
    $("#tts-voice").onchange = (e) => setSetting("ttsVoice", e.target.value);
  } else {
    box.innerHTML = `<p>${t("面试官的话只显示文字。语音面试照常可以用（你说、它听），但「只听不看」需要有声音。")}</p>`;
  }
  $("#tts-os")?.addEventListener("click", () => api("/api/os/speech-settings", {}).catch((e) => toast(e.message)));
  if (ttsSource()) {
    box.insertAdjacentHTML("beforeend", `<div class="asr-line"><button class="btn" type="button" id="tts-test">${t("试听")}</button><span class="help">${t("用现在的设置读一句面试开场白")}</span></div>`);
    $("#tts-test").onclick = () => { ttsStop(); ttsSay(TTS_SAMPLE); };
  }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-speak]");
  if (b) { e.preventDefault(); e.stopPropagation(); speak(b.dataset.speak); }
});
export const speakBtn = (text, cls = "") => `<button class="speak ${cls}" data-speak="${esc(text)}" title="${t("朗读")}" aria-label="${t("朗读")}">${SPEAKER}</button>`;
