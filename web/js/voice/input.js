// Speech input: browser recognition, recording → /api/transcribe, the mic button and the 日/中/混 toggle.
import { t, tm } from "../core/i18n.js";
import { api } from "../core/api.js";
import { $, toast } from "../core/dom.js";
import { settings, store } from "../core/settings.js";
import { synth } from "../speech/tts.js";

// Two ways in, chosen in settings (asr.engine): the browser's Web Speech API (live, one language at a time),
// or record → /api/transcribe with local Whisper or OpenAI (after you stop; Japanese, Chinese and English mixed).
// Either way the text goes into the input box and the user checks it before sending.
/** Replace the recognition settings (after saving them). */
export function setAsr(v) { asr = v; }
export let asr = { engine: "browser", maxSeconds: 180, whisperStatus: {}, openaiStatus: {} };
export const recording = () => asr.engine !== "browser";
export const ENGINE_NAMES = { browser: t("浏览器"), whisper: t("本机 Whisper"), openai: "OpenAI" };
// Browser engine. The input device chosen in settings is handed to recognition as an audio track;
// browsers that don't take a track keep using the system default mic.
export const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
export async function deviceTrack() {
  if (!settings.mic || !navigator.mediaDevices?.getUserMedia) return null;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: settings.mic } } });
    return stream.getAudioTracks()[0];
  } catch { return null; } // device unplugged or permission denied → fall back to the default mic
}
/** Start recognition; onText gets the full transcript so far. Returns { stop }. */
export async function listen({ lang = "ja-JP", onText, onEnd }) {
  const rec = new Recognition();
  rec.lang = lang;
  rec.continuous = true;
  rec.interimResults = true;
  const track = await deviceTrack();
  rec.onresult = (e) => { let text = ""; for (const r of e.results) text += r[0].transcript; onText(text); };
  rec.onerror = (e) => { if (e.error !== "no-speech" && e.error !== "aborted") toast(t("语音识别出错：") + e.error); };
  rec.onend = () => { track?.stop(); onEnd?.(); };
  synth?.cancel();
  if (track) { try { rec.start(track); } catch { rec.start(); } } else rec.start();
  return { stop: () => rec.stop() };
}
// Recording engines.
export const micError = (e) => e.name === "NotAllowedError" ? t("浏览器没有获得麦克风权限：点地址栏左侧的图标允许麦克风，再试一次。") : t("打不开麦克风：") + e.message;
export async function openMic() {
  if (settings.mic) {
    try { return await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: settings.mic } } }); }
    catch (e) { if (e.name === "NotAllowedError") throw e; } // device unplugged → fall back to the default mic
  }
  return navigator.mediaDevices.getUserMedia({ audio: true });
}
/** Record from the chosen mic. onLevel(rms) and onTick(seconds) drive the UI; onLimit fires at maxSeconds.
 *  Returns { stop() → { blob, seconds, peak }, cancel() }. */
export async function record({ maxSeconds = asr.maxSeconds, onLevel, onTick, onLimit } = {}) {
  const stream = await openMic();
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const rec = new MediaRecorder(stream);
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise((resolve) => { rec.onstop = () => resolve(new Blob(chunks, { type: rec.mimeType })); });
  let peak = 0;
  let seconds = 0;
  const t0 = performance.now();
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(buf);
    const rms = Math.sqrt(buf.reduce((a, v) => a + v * v, 0) / buf.length);
    peak = Math.max(peak, rms);
    seconds = (performance.now() - t0) / 1000;
    onLevel?.(rms);
    onTick?.(seconds);
    if (seconds >= maxSeconds) onLimit?.();
  }, 80);
  const cleanup = () => { clearInterval(timer); stream.getTracks().forEach((track) => track.stop()); ctx.close(); };
  synth?.cancel();
  rec.start(500);
  return {
    async stop() { if (rec.state !== "inactive") rec.stop(); const blob = await done; cleanup(); return { blob, seconds, peak }; },
    cancel() { if (rec.state !== "inactive") rec.stop(); cleanup(); },
  };
}
/** Whatever MediaRecorder produced → 16 kHz mono 16-bit WAV, the one format the server takes. */
export async function toWav(blob) {
  const ctx = new AudioContext();
  let audio;
  try { audio = await ctx.decodeAudioData(await blob.arrayBuffer()); } finally { ctx.close(); }
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(audio.duration * 16000)), 16000);
  const src = off.createBufferSource();
  src.buffer = audio;
  src.connect(off.destination);
  src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const view = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const ascii = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  ascii(0, "RIFF"); view.setUint32(4, 36 + pcm.length * 2, true); ascii(8, "WAVE");
  ascii(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true); view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  ascii(36, "data"); view.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return new Blob([view], { type: "audio/wav" });
}
export const SILENT = 0.004; // peak RMS below this: nothing was said (whisper would make up a sentence)
/** lang: "ja-JP" | "zh-CN" (main language) or "mix" (both within one sentence). → { text, engine, model, seconds, elapsed } */
export async function transcribeRecording({ blob, peak }, lang) {
  if (peak < SILENT) throw new Error(t("没有听到声音，检查一下麦克风（设置 → 麦克风和语音识别）"));
  const res = await fetch(`/api/transcribe?lang=${lang === "mix" ? "mix" : lang.startsWith("zh") ? "zh" : "ja"}`, { method: "POST", headers: { "Content-Type": "audio/wav" }, body: await toWav(blob) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(tm(data.error) || res.statusText);
  return data;
}
/** Why the chosen recording engine can't run yet, or "". */
export function engineProblem() {
  if (asr.engine === "whisper" && !(asr.whisperStatus.installed && asr.whisperStatus.model)) return t("本机 Whisper 还没装好：设置 → 语音输入 → 本机 Whisper → 一键安装");
  if (asr.engine === "openai" && !asr.openaiStatus.hasKey) return t("还没有设置 OpenAI API key（设置 → 麦克风和语音识别）");
  if (!window.MediaRecorder || !navigator.mediaDevices?.getUserMedia) return t("此浏览器不支持录音");
  return "";
}
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
/** Wire a mic button to a textarea; lang() gives the (main) language at press time.
 *  Returns stop(): ends browser recognition, or finishes a recording; true while a recording is being turned into text. */
export function micButton(btn, box, resize, lang = () => "ja-JP", onRecording = null) {
  let session = null; // browser recognition
  let rec = null;     // recording in progress
  let busy = false;   // opening the mic or transcribing
  const hint = btn.closest("form").querySelector(".composer-hint");
  const bar = document.createElement("div");
  bar.className = "rec-bar";
  bar.hidden = true;
  bar.innerHTML = '<span class="rec-dot"></span><span class="rec-time"></span><span class="meter"><i></i></span><span class="rec-note"></span>';
  hint.before(bar);
  const [time, level, note] = [bar.querySelector(".rec-time"), bar.querySelector(".meter i"), bar.querySelector(".rec-note")];
  const showBar = (on) => { bar.hidden = !on; hint.hidden = on; };
  const append = (text) => { box.value = (box.value ? box.value.replace(/\s*$/, "") + " " : "") + text; resize(); box.focus(); };
  const finish = async () => {
    const r = rec;
    if (!r) return;
    rec = null;
    busy = true;
    btn.classList.remove("on");
    btn.classList.add("busy");
    bar.classList.add("busy");
    note.textContent = t("{0} 识别中…", ENGINE_NAMES[asr.engine]);
    try {
      const got = await r.stop();
      const { text } = await transcribeRecording(got, lang());
      if (text) { append(text); onRecording?.(got); }
      else toast(t("没有识别出文字"));
    } catch (e) { toast(t("语音识别失败：") + e.message); }
    finally { busy = false; btn.classList.remove("busy"); bar.classList.remove("busy"); showBar(false); }
  };
  btn.onclick = async () => {
    if (busy) return;
    if (!recording()) {
      if (session) { session.stop(); session = null; btn.classList.remove("on"); return; }
      btn.classList.add("on");
      const base = box.value ? box.value.replace(/\s*$/, "") + " " : "";
      session = await listen({ lang: lang() === "mix" ? "ja-JP" : lang(), onText: (text) => { box.value = base + text; resize(); }, onEnd: () => { session = null; btn.classList.remove("on"); } });
      return;
    }
    if (rec) return finish();
    const problem = engineProblem();
    if (problem) return toast(problem);
    busy = true;
    try {
      rec = await record({
        onLevel: (v) => { level.style.width = Math.min(100, v * 400) + "%"; },
        onTick: (s) => { time.textContent = `${clock(s)} / ${clock(asr.maxSeconds)}`; },
        onLimit: finish,
      });
    } catch (e) { toast(micError(e)); return; }
    finally { busy = false; }
    btn.classList.add("on");
    time.textContent = `0:00 / ${clock(asr.maxSeconds)}`;
    note.textContent = t("录音中，说完再点一次麦克风");
    showBar(true);
  };
  return () => {
    if (rec) { finish(); return true; }
    if (busy) return true;
    session?.stop();
    session = null;
    btn.classList.remove("on");
    return false;
  };
}
// 日 / 中 / 混: the language(s) to recognise. 混 (both within one sentence, two decodes, the more confident wins)
// needs a recording engine; with the browser engine the toggle only offers 日 / 中.
export const LANG_LABEL = { "ja-JP": t("日"), "zh-CN": t("中"), mix: t("混") };
export const LANG_TITLE = {
  "ja-JP": t("按日语识别（点击切换）"),
  "zh-CN": t("按中文识别（点击切换）"),
  mix: t("中日混说：按日语和中文各识别一次，取更可信的结果（点击切换）"),
};
export const langToggles = [];
/** Wire a toggle button; returns a getter for the effective language. def(): the default when the user never chose. */
export function langToggle(btn, key, def) {
  const get = () => {
    const v = store.get(key, null) ?? def();
    return v === "mix" && !recording() ? "ja-JP" : v;
  };
  const show = () => { const v = get(); btn.textContent = LANG_LABEL[v]; btn.title = LANG_TITLE[v]; };
  btn.onclick = () => {
    const order = recording() ? ["ja-JP", "zh-CN", "mix"] : ["ja-JP", "zh-CN"];
    store.set(key, order[(order.indexOf(get()) + 1) % order.length]);
    show();
  };
  langToggles.push(show);
  show();
  return get;
}
export const HINTS = {
  browser: { composer: t("点麦克风说日语，确认文字后发送（Enter 发送，Shift+Enter 换行）。想不起来的词直接说中文或打 ？。"), study: t("点麦克风说话，「日 / 中」切换识别语言（浏览器一次只能识别一种语言，中日混说请在设置里换成本机 Whisper），确认文字后发送。生成的卡片会显示在对话里，不想要可以直接删掉。") },
  record: { composer: t("点麦克风开始录音，说完再点一次，识别出的文字会填进输入框，确认后发送（Enter 发送，Shift+Enter 换行）。「日 / 中 / 混」切换识别语言，想不起来的词说中文时用「混」。"), study: t("点麦克风录音，说完再点一次；「日 / 中 / 混」切换识别语言，一句话里中日混着说（例如问某个日语表达的意思）用「混」。确认文字后发送。生成的卡片会显示在对话里，不想要可以直接删掉。") },
  none: t("此浏览器不支持语音识别（请用 Chrome 或 Edge），可以用 Win+H 语音输入，或在设置里把语音识别引擎换成本机 Whisper / OpenAI。"),
};
export function updateMicUi() {
  const rec = recording();
  const usable = rec || Boolean(Recognition);
  $("#btn-mic").hidden = $("#st-mic").hidden = $("#st-lang").hidden = $("#iv-lang").hidden = !usable;
  for (const show of langToggles) show();
  $("#composer-hint").textContent = !usable ? HINTS.none + ` ${t("想不起来的词直接说中文或打 ？。")}` : HINTS[rec ? "record" : "browser"].composer;
  $("#st-hint").textContent = !usable ? HINTS.none : HINTS[rec ? "record" : "browser"].study;
  const title = rec ? t("录音后用 {0} 识别（中日英混说都可以）", ENGINE_NAMES[asr.engine]) : t("用日语说话（浏览器语音识别）");
  $("#btn-mic").title = title;
  $("#st-mic").title = rec ? title : t("语音输入");
}
export async function loadAsr() {
  try { asr = await api("/api/asr"); } catch { return; }
  updateMicUi();
  if (asr.engine === "whisper") api("/api/asr/warm", {}).catch(() => {}); // load the model before the first answer
}
updateMicUi();
loadAsr();
