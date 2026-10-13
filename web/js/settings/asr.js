// 语音输入: recognition engine settings (browser / local Whisper / OpenAI).
import { t } from "../core/i18n.js";
import { api } from "../core/api.js";
import { $, esc, toast } from "../core/dom.js";
import { micTest, stopMicTest } from "./mic.js";
import { modelManagerHtml, whisperInstallHtml, wireWhisperInstall } from "./whisper.js";
import { Recognition, asr, recording, setAsr, updateMicUi } from "../voice/input.js";

// Settings: recognition engine.
export function renderAsrSettings() {
  $("#set-asr").value = asr.engine;
  const w = asr.whisperStatus;
  const o = asr.openaiStatus;
  const box = $("#asr-detail");
  if (asr.engine === "browser") {
    box.innerHTML = `<p><b>${t("免费、边说边出字")}</b>${t("（Chrome / Edge 把声音发到 Google / 微软在线识别）。缺点：")}<b>${t("一次只能识别一种语言")}</b>${t("，日语里夹的中文词会被硬转成假名或丢掉；会话页用「日 / 中」切换。{0}", Recognition ? "" : `<br>${t("此浏览器不支持，请用 Chrome 或 Edge。")}`)}</p>`;
  } else if (asr.engine === "whisper") {
    box.innerHTML = `<p><b>${t("免费、录音不出本机，中日英混说也能识别")}</b>${t("（用 whisper.cpp）。说完才出字：用 NVIDIA 显卡或 Apple 芯片一句话约 0.1–0.5 秒；只用 CPU 时 8 核上 10 秒的话约 4–5 秒。「混」模式会按日语和中文各识别一次，CPU 上用时翻倍。运行时占约 1 GB 内存，10 分钟不用自动释放。")}</p>`
      + whisperInstallHtml()
      + (w.installed && w.platform === "win32" ? `<div class="asr-line">${t("运行设备")} <select id="asr-whisper-device">${[["auto", t("自动（有 GPU 版就用 GPU）")], ["gpu", "GPU (NVIDIA CUDA)"], ["cpu", "CPU"]].map(([v, l]) => `<option value="${v}"${v === asr.whisper.device ? " selected" : ""}${v === "gpu" && !w.gpuInstalled ? " disabled" : ""}>${l}</option>`).join("")}</select> <span class="help">${w.usingGpu ? t("现在用 GPU") : t("现在用 CPU")}</span></div>`
         : "")
      + (w.installed && w.model
        ? `<div class="asr-line">${t("模型")} <select id="asr-whisper-model">${w.models.map((m) => `<option${m === w.model ? " selected" : ""}>${esc(m)}</option>`).join("")}</select></div>
           <p>${t("{0}；small 最快，但中文词常被写成片假名。拿不准就用下面的「对比识别」拿自己的声音试。", w.usingGpu ? `${t("用 GPU 时推荐")} <b>large-v3</b>${t("（最准，一句话约 0.3–1 秒）")}` : t("只用 CPU 时推荐 large-v3-turbo-q5_0（large-v3 更准，但在 CPU 上慢好几倍）"))}</p>
           ${modelManagerHtml()}`
        : "");
  } else {
    box.innerHTML = (o.hasKey ? "" : `<div class="notice err">${t("还没有 OpenAI API key：先在下面填写并保存，才能用这个引擎录音识别。")}</div>`)
      + `<p><b>${t("中日英混说效果最好、不占本机算力")}</b>${t("（通常 1–3 秒出字），但")}<b>${t("录音会上传到 OpenAI")}</b>${t("，需要你自己的 API key，")}<b>${t("按录音时长计费")}</b>${t("：gpt-transcribe 约 $0.0045/分钟（推荐，可以指定“日中英”三种语言），gpt-4o-transcribe / whisper-1 $0.006，gpt-4o-mini-transcribe $0.003。一场 45 分钟面试自己说话约 15–20 分钟 ≈ $0.1。")}</p>
      <div class="asr-line">${t("模型")} <select id="asr-openai-model">${o.models.map((m) => `<option${m === asr.openai.model ? " selected" : ""}>${esc(m)}</option>`).join("")}</select></div>
      <div class="asr-line">${o.hasKey
        ? t("API key 已设置（{0}{1}）{2}", esc(o.keyHint), o.keySource === "env" ? t("，来自环境变量 OPENAI_API_KEY") : o.keySource === "config" ? t("，来自 hanaseru.config.json") : t("，保存在 data/secrets.json"), o.keySource === "saved" ? `<button type="button" class="link-btn" id="asr-key-del">${t("删除")}</button>` : "")
        : `<input type="password" id="asr-key" placeholder="sk-…" autocomplete="off" aria-label="OpenAI API key"><button type="button" class="btn" id="asr-key-save">${t("保存")}</button>`}</div>
      <p>${t("key 只保存在本机的")} <code>data/secrets.json</code>${t("（不会提交到 git），也可以用环境变量 OPENAI_API_KEY。")}</p>`;
  }
  const save = async (patch) => {
    try { setAsr(await api("/api/asr", patch)); } catch (e) { toast(t("保存失败：") + e.message); }
    renderAsrSettings();
    updateMicUi();
  };
  wireWhisperInstall();
  $("#asr-whisper-model")?.addEventListener("change", (e) => save({ whisper: { model: e.target.value } }).then(() => api("/api/asr/warm", {}).catch(() => {})));
  $("#asr-whisper-device")?.addEventListener("change", (e) => save({ whisper: { device: e.target.value } }).then(() => api("/api/asr/warm", {}).catch(() => {})));
  $("#asr-openai-model")?.addEventListener("change", (e) => save({ openai: { model: e.target.value } }));
  const saveKey = () => { const k = $("#asr-key").value.trim(); if (k) save({ openai: { apiKey: k } }); else $("#asr-key").focus(); };
  $("#asr-key-save")?.addEventListener("click", saveKey);
  $("#asr-key")?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); saveKey(); } });
  $("#asr-key-del")?.addEventListener("click", () => { if (confirm(t("删除保存的 OpenAI API key？"))) save({ openai: { apiKey: "" } }); });
  $("#mic-compare").hidden = !((w.installed && w.models.length) || o.hasKey);
  if (micTest.stream || micTest.recording) return;
  $("#mic-test-text").className = "mic-test-text";
  $("#mic-test-text").textContent = recording()
    ? t("点「测试麦克风」后说一句话（中日英混说都可以），说完点「停止并识别」，下面会显示识别结果和用时。")
    : t("点「测试麦克风」后说一句日语：音量条会跟着跳动，下面会显示识别出的文字。");
}
$("#set-asr").onchange = async (e) => {
  stopMicTest();
  try { setAsr(await api("/api/asr", { engine: e.target.value })); } catch (err) { toast(t("保存失败：") + err.message); }
  renderAsrSettings();
  updateMicUi();
  if (asr.engine === "whisper") api("/api/asr/warm", {}).catch(() => {});
  $("#asr-key")?.focus(); // chose OpenAI without a key yet
};
