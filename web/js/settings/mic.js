// 语音输入: microphone choice, mic test and 对比识别.
import { api } from "../core/api.js";
import { $, esc, toast } from "../core/dom.js";
import { setSetting, settings, store } from "../core/settings.js";
import { renderAsrSettings } from "./asr.js";
import { ENGINE_NAMES, Recognition, SILENT, asr, engineProblem, listen, micError, record, recording, setAsr, toWav, transcribeRecording, updateMicUi } from "../voice/input.js";

// Settings: choose the input device, and test it (level meter + recognition with the chosen engine).
export async function fillMics() {
  const sel = $("#set-mic");
  const devices = (await navigator.mediaDevices?.enumerateDevices?.().catch(() => [])) ?? [];
  const inputs = devices.filter((d) => d.kind === "audioinput");
  // Without mic permission the browser hides names (and usually lists one anonymous placeholder).
  const named = inputs.some((d) => d.label);
  const mics = inputs.filter((d) => d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications");
  const def = inputs.find((d) => d.deviceId === "default")?.label.replace(/^(Default|默认)\s*-\s*/i, "");
  sel.innerHTML = `<option value="">系统默认${def ? `（${esc(def)}）` : ""}</option>` + mics.map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || `麦克风 ${i + 1}`)}</option>`).join("");
  sel.value = mics.some((d) => d.deviceId === settings.mic) ? settings.mic : "";
  $("#mic-perm").hidden = named || !navigator.mediaDevices;
  $("#mic-hint").textContent = !Recognition && !recording() ? "此浏览器不支持语音识别，请用 Chrome 或 Edge"
    : !named ? "还没有麦克风权限，看不到设备名称"
    : recording() ? `找到 ${mics.length} 个输入设备。录音直接使用这里选的设备。`
    : `找到 ${mics.length} 个输入设备。识别没用选中的设备时，在 Windows「声音设置」里把它设为默认输入设备。`;
}
export const micTest = { stream: null, ctx: null, raf: 0, rec: null, timer: 0, recording: null };
export function stopMicTest() {
  cancelAnimationFrame(micTest.raf);
  clearTimeout(micTest.timer);
  micTest.rec?.stop();
  micTest.recording?.cancel();
  micTest.stream?.getTracks().forEach((t) => t.stop());
  micTest.ctx?.close();
  Object.assign(micTest, { stream: null, ctx: null, rec: null, recording: null });
  $("#mic-level").style.width = "0";
  $("#mic-test").textContent = "测试麦克风";
}
export async function micTestRecord(out) {
  const problem = engineProblem();
  if (problem) { out.className = "mic-test-text"; out.textContent = problem; return; }
  let r;
  const finish = async () => {
    if (micTest.recording !== r) return;
    micTest.recording = null;
    const btn = $("#mic-test");
    btn.disabled = true;
    btn.textContent = "识别中…";
    $("#mic-level").style.width = "0";
    out.className = "mic-test-text";
    out.textContent = `${ENGINE_NAMES[asr.engine]} 识别中…`;
    try {
      const d = await transcribeRecording(await r.stop(), "ja-JP");
      out.className = "mic-test-text heard";
      out.innerHTML = `${esc(d.text || "（没有识别出文字）")}<small>${esc(ENGINE_NAMES[d.engine])} · ${esc(d.model)} · 录音 ${d.seconds} 秒，识别用时 ${d.elapsed} 秒</small>`;
    } catch (e) { out.textContent = "识别失败：" + e.message; }
    finally { btn.disabled = false; btn.textContent = "测试麦克风"; }
  };
  try {
    r = await record({ maxSeconds: 15, onLevel: (v) => { $("#mic-level").style.width = Math.min(100, v * 400) + "%"; }, onLimit: finish });
  } catch (e) { out.className = "mic-test-text"; out.textContent = micError(e); return; }
  micTest.recording = r;
  micTest.finish = finish;
  fillMics(); // labels become available once permission is granted
  $("#mic-test").textContent = "停止并识别";
  out.className = "mic-test-text";
  out.textContent = "请说一句话（最长 15 秒），说完点「停止并识别」…";
}
$("#mic-test").onclick = async () => {
  if (micTest.recording) return micTest.finish();
  if (micTest.stream) return stopMicTest();
  const out = $("#mic-test-text");
  if (recording()) return micTestRecord(out);
  try {
    micTest.stream = await navigator.mediaDevices.getUserMedia({ audio: settings.mic ? { deviceId: { exact: settings.mic } } : true });
  } catch (e) {
    out.className = "mic-test-text";
    out.textContent = e.name === "NotAllowedError" ? "浏览器没有获得麦克风权限：点地址栏左侧的图标允许麦克风，再试一次。" : "打不开这个麦克风：" + e.message;
    return;
  }
  fillMics(); // labels become available once permission is granted
  $("#mic-test").textContent = "停止测试";
  micTest.ctx = new AudioContext();
  const analyser = micTest.ctx.createAnalyser();
  analyser.fftSize = 1024;
  micTest.ctx.createMediaStreamSource(micTest.stream).connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const tick = () => {
    analyser.getFloatTimeDomainData(buf);
    const rms = Math.sqrt(buf.reduce((a, v) => a + v * v, 0) / buf.length);
    $("#mic-level").style.width = Math.min(100, rms * 400) + "%";
    micTest.raf = requestAnimationFrame(tick);
  };
  tick();
  out.className = "mic-test-text";
  out.textContent = "请说一句日语…";
  if (Recognition) micTest.rec = await listen({ onText: (t) => { out.className = "mic-test-text heard"; out.textContent = t; } });
  micTest.timer = setTimeout(stopMicTest, 15000);
};
$("#set-mic").onchange = (e) => { stopMicTest(); setSetting("mic", e.target.value); };
// Settings: 对比识别 — one recording through every installed model, to pick the most accurate for your voice.
export const cmp = { recording: null, busy: false };
$("#mic-compare-lang").value = store.get("compareLang", "mix");
$("#mic-compare-lang").onchange = (e) => store.set("compareLang", e.target.value);
$("#mic-compare-btn").onclick = async () => {
  const btn = $("#mic-compare-btn");
  const out = $("#mic-compare-out");
  if (cmp.busy) return;
  if (cmp.recording) {
    const r = cmp.recording;
    cmp.recording = null;
    cmp.busy = true;
    btn.disabled = true;
    btn.textContent = "识别中…";
    $("#mic-level").style.width = "0";
    const n = asr.whisperStatus.models.length + (asr.openaiStatus.hasKey ? 1 : 0);
    out.innerHTML = `<div class="note">正在用 ${n} 个模型逐个识别（切换模型要重新加载，大模型第一次加载要几秒到几十秒）…</div>`;
    try {
      const { blob, peak } = await r.stop();
      if (peak < SILENT) throw new Error("没有听到声音，检查一下麦克风");
      const res = await fetch(`/api/transcribe/compare?lang=${$("#mic-compare-lang").value}`, { method: "POST", headers: { "Content-Type": "audio/wav" }, body: await toWav(blob) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || res.statusText);
      renderCompare(data);
    } catch (e) { out.innerHTML = `<div class="note">对比失败：${esc(e.message)}</div>`; }
    finally { cmp.busy = false; btn.disabled = false; btn.textContent = "对比识别"; }
    return;
  }
  stopMicTest();
  try {
    cmp.recording = await record({ maxSeconds: 30, onLevel: (v) => { $("#mic-level").style.width = Math.min(100, v * 400) + "%"; }, onLimit: () => cmp.recording && btn.click() });
  } catch (e) { out.innerHTML = `<div class="note">${esc(micError(e))}</div>`; return; }
  fillMics();
  btn.textContent = "停止并对比";
  out.innerHTML = '<div class="note">请说一句话（最长 30 秒），例如「〜ております的意思是什么」，说完点「停止并对比」…</div>';
};
export function renderCompare(d) {
  const out = $("#mic-compare-out");
  const ENG = { whisper: "Whisper", openai: "OpenAI" };
  out.innerHTML = `<div class="note">录音 ${d.seconds} 秒 · ${{ mix: "中日混说", ja: "日语", zh: "中文" }[d.lang]} · Whisper 用 ${d.gpu ? "GPU" : "CPU"}。用时只算识别本身，括号里是切换模型的加载时间。</div>`
    + d.results.map((r) => {
      const isCur = r.model === d.current && (r.engine === asr.engine);
      return `<div class="cmp-row${isCur ? " current" : ""}">
        <div class="cmp-name"><b>${esc(ENG[r.engine])} · ${esc(r.model)}</b>${r.error ? "" : ` · ${r.elapsed} 秒${r.load >= 0.5 ? `（加载 ${r.load} 秒）` : ""}`}${isCur ? '<span class="tag">当前</span>' : ""}</div>
        <div class="cmp-text${r.error ? " err" : ""}">${esc(r.error ?? (r.text || "（没有识别出文字）"))}</div>
        ${r.error || isCur ? "" : `<button type="button" class="btn" data-use="${esc(r.engine)}" data-model="${esc(r.model)}">用这个</button>`}
      </div>`;
    }).join("");
  out.querySelectorAll("[data-use]").forEach((b) => b.onclick = async () => {
    const patch = b.dataset.use === "whisper" ? { engine: "whisper", whisper: { model: b.dataset.model } } : { engine: "openai", openai: { model: b.dataset.model } };
    try { setAsr(await api("/api/asr", patch)); } catch (e) { return toast("保存失败：" + e.message); }
    renderAsrSettings();
    updateMicUi();
    if (asr.engine === "whisper") api("/api/asr/warm", {}).catch(() => {});
    d.current = b.dataset.model;
    renderCompare(d);
    toast(`语音识别改用 ${ENG[b.dataset.use]} · ${b.dataset.model}`);
  });
}
// Device names appear once the browser has mic permission; plugging a device in or out refreshes the list.
$("#mic-perm-btn").onclick = async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
  } catch (e) { toast(e.name === "NotAllowedError" ? "浏览器拒绝了麦克风权限：点地址栏左侧的图标允许麦克风。" : "打不开麦克风：" + e.message); }
  fillMics();
};
navigator.mediaDevices?.addEventListener?.("devicechange", () => { if (!$("#view-settings").hidden) fillMics(); });
