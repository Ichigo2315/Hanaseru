// 语音输入: install local Whisper and manage its models from the page.
import { t, tm } from "../core/i18n.js";
import { api } from "../core/api.js";
import { $, esc, toast } from "../core/dom.js";
import { store } from "../core/settings.js";
import { renderAsrSettings } from "./asr.js";
import { renderOnboard } from "../views/onboard.js";
import { asr, loadAsr, setAsr, updateMicUi } from "../voice/input.js";

export let whisperInfo = null; // /api/whisper
export let whisperPoll = 0;
export async function loadWhisperInfo() {
  try { whisperInfo = await api("/api/whisper"); } catch { whisperInfo = null; }
  return whisperInfo;
}
export const sizeText = (mb) => (mb >= 1000 ? (mb / 1000).toFixed(1) + " GB" : mb + " MB");
export function installJobHtml(job) {
  const icon = { waiting: "·", running: "↓", done: "✓", failed: "✕" };
  const pct = job.total ? Math.round((job.received / job.total) * 100) : 0;
  return `<div class="install-box">${job.steps.map((st) => `<div class="install-step"><span class="st">${icon[st.state]}</span><span>${esc(st.id === "model" ? t("模型 {0}", st.model) : tm(st.label))}${st.state === "running" ? (job.total ? ` — ${(job.received / 1e6).toFixed(0)} / ${(job.total / 1e6).toFixed(0)} MB` : job.detail ? ` — ${esc(job.detail)}` : " …") : ""}</span></div>`).join("")}
    ${job.running ? `<div class="install-bar"><i style="width:${pct}%"></i></div><span class="help">${t("可以离开这个页面，下载会在后台继续。")}</span>` : ""}
    ${job.error ? `<div class="notice err">${esc(tm(job.error))}</div>` : ""}</div>`;
}
/** Install / upgrade offers for the whisper section. */
export function whisperInstallHtml() {
  const w = asr.whisperStatus, info = whisperInfo;
  if (!info) { loadWhisperInfo().then(() => asr.engine === "whisper" && renderAsrSettings()); return `<p class="help">${t("检查中…")}</p>`; }
  const job = info.job;
  if (job.running || (job.error && job.steps.length)) return installJobHtml(job);
  if (!w.installed) {
    if (info.platform === "darwin" && !info.brew) return `<div class="install-box"><b>${t("macOS 上用 Homebrew 安装 whisper.cpp。")}</b><span>${t("先安装 Homebrew（")}<a href="https://brew.sh" target="_blank" rel="noopener">brew.sh</a>${t("，在终端粘贴一行命令），然后回来点「刷新」就能一键安装。也可以先用浏览器或 OpenAI 识别。")}</span><div><button type="button" class="btn" data-wh="refresh">${t("刷新")}</button></div></div>`;
    if (!info.canInstallServer) return `<div class="install-box"><span>${t("这个系统没有现成的 whisper.cpp 可以下载：自己编译 whisper.cpp，把 whisper-server 放到 PATH 里（或在 hanaseru.config.json 的 web.asr.whisper.server 写路径），再回来下载模型。")}</span>${w.models.length ? "" : `<div><button type="button" class="btn" data-wh="model" data-model="${info.defaultModel}">${t("下载模型 {0}", info.defaultModel)}</button></div>`}</div>`;
    const parts = [info.platform === "darwin" ? t("whisper.cpp（Homebrew，几分钟）") : t("whisper.cpp（约 9 MB）")];
    if (info.gpu && info.platform === "win32") parts.push(t("显卡加速版（检测到 {0}，约 685 MB）", esc(info.gpu)));
    const def = info.catalog.find((m) => m.name === info.defaultModel);
    if (!w.models.length) parts.push(t("模型 {0}（约 {1}）", def.name, sizeText(def.mb)));
    return `<div class="install-box"><b>${t("还没安装本机 Whisper。")}</b><span>${t("一键安装会下载：{0}，都放在", parts.join("、"))} <code>data/whisper/</code>${t("。来源是 whisper.cpp 官方 GitHub 发布和 Hugging Face。")}</span><div><button type="button" class="btn primary" data-wh="install">${t("一键安装")}</button></div></div>`;
  }
  let out = "";
  if (!w.models.length) out += `<div class="install-box"><b>${t("还没有模型。")}</b><div><button type="button" class="btn primary" data-wh="model" data-model="${info.defaultModel}">${t("下载 {0}", info.defaultModel)}</button></div></div>`;
  if (info.platform === "win32" && info.gpu && !w.gpuInstalled) out += `<div class="install-box"><span>${t("检测到 NVIDIA 显卡（{0}）：安装显卡加速版后识别快几十倍（约 685 MB）。", esc(info.gpu))}</span><div><button type="button" class="btn" data-wh="gpu">${t("安装显卡加速版")}</button></div></div>`;
  if (job.steps.length && !job.running && !job.error && Date.now() - job.finishedAt < 15000) out = installJobHtml(job) + out;
  return out;
}
export function modelManagerHtml() {
  const info = whisperInfo;
  if (!info) return "";
  const have = new Set(asr.whisperStatus.models);
  return `<details class="model-manage"${store.get("modelsOpen", false) ? " open" : ""}><summary>${t("下载 / 删除模型")}</summary><div class="model-table">${info.catalog.map((m) => `
    <div class="model-line"><span><b>${esc(m.name)}</b> · ${sizeText(m.mb)}${have.has(m.name) ? ` ${t("· 已下载")}` : ""}</span><span class="help">${esc(tm(m.note))}</span>
      <span class="acts">${have.has(m.name)
        ? (m.name === asr.whisperStatus.model ? `<span class="help">${t("正在用")}</span>` : `<button type="button" class="link-btn" data-wh="delete" data-model="${esc(m.name)}">${t("删除")}</button>`)
        : `<button type="button" class="btn" data-wh="model" data-model="${esc(m.name)}">${t("下载")}</button>`}</span></div>`).join("")}</div></details>`;
}
export function wireWhisperInstall() {
  $("#asr-detail details.model-manage")?.addEventListener("toggle", (e) => store.set("modelsOpen", e.target.open));
  $("#asr-detail").onclick = async (e) => {
    const b = e.target.closest("[data-wh]");
    if (!b) return;
    const act = b.dataset.wh, model = b.dataset.model;
    try {
      if (act === "refresh") { await loadWhisperInfo(); await loadAsr(); }
      else if (act === "delete") { if (!confirm(t("删除模型 {0}？", model))) return; await api("/api/whisper/delete", { name: model }); await loadAsr(); }
      else {
        const body = act === "install" ? { server: true, gpu: "auto", model: asr.whisperStatus.models.length ? null : whisperInfo.defaultModel }
          : act === "gpu" ? { server: true, gpu: true, model: null } : { server: false, model };
        whisperInfo.job = await api("/api/whisper/install", body);
        pollWhisperInstall();
      }
    } catch (err) { toast(err.message); }
    renderAsrSettings();
  };
}
export function pollWhisperInstall() {
  clearTimeout(whisperPoll);
  whisperPoll = setTimeout(async () => {
    await loadWhisperInfo();
    if (!whisperInfo?.job.running) {
      await loadAsr();
      if (asr.engine !== "whisper" && asr.whisperStatus.installed && asr.whisperStatus.models.length) {
        // Just installed while another engine was chosen: switch to it.
        try { setAsr(await api("/api/asr", { engine: "whisper" })); toast(t("本机 Whisper 已装好，语音识别已切换到本机 Whisper")); } catch {}
      }
      updateMicUi();
      renderOnboard();
    } else pollWhisperInstall();
    if (!$("#view-settings").hidden) renderAsrSettings();
  }, 1000);
}
