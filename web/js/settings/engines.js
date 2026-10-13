// 账号: Claude Code / Codex install and login state, the 'connect an AI' banner.
import { t } from "../core/i18n.js";
import { api } from "../core/api.js";
import { $, esc, toast } from "../core/dom.js";
import { agentSettings, modelEntry } from "./models.js";
import { loadUsage, usageHtml } from "./usage.js";

export const ENGINES = {
  claude: { name: "Claude Code", account: t("Claude 账号"), help: t("用 Claude 订阅（Pro / Max）登录。") },
  codex: { name: "Codex", account: t("ChatGPT 账号"), help: t("用 ChatGPT 订阅（Plus / Pro 等）登录。") },
};
export let engineState = null;
export let loginPoll = 0;
export async function loadEngines(fresh = false) {
  engineState = await api("/api/providers" + (fresh ? "?fresh=1" : ""));
  renderEngineBanner();
  return engineState;
}
/** Engines the current model choices start sessions on (the review rides on the interview's session). */
export const usedEngines = () => [...new Set(["interviewer", "prep", "study"].map((r) => modelEntry(agentSettings?.[r]?.model).engine))];
export function renderEngineBanner() {
  const el = $("#engine-banner");
  const missing = engineState && agentSettings ? usedEngines().filter((e) => !engineState[e]?.loggedIn) : [];
  el.hidden = !missing.length;
  if (el.hidden) return;
  el.innerHTML = `<span><b>${t("还没有连接 AI。")}</b>${t("面试、调研和自由会话现在设置的是 {0} 的模型，需要先登录 {1}。复习卡片不需要登录。", missing.map((e) => ENGINES[e].name).join("、"), missing.map((e) => ENGINES[e].account).join("、"))}</span>
    <button class="btn primary" type="button" id="banner-login">${t("去登录")}</button>`;
  $("#banner-login").onclick = openEngineSettings;
}
export function openEngineSettings() { location.hash = "#settings/account"; }
export async function renderEngines() {
  const box = $("#engines");
  try { await loadEngines(true); } catch (e) { box.innerHTML = `<p class="help">${esc(e.message)}</p>`; return; }
  const used = agentSettings ? usedEngines() : [];
  box.innerHTML = Object.entries(ENGINES).map(([id, meta]) => {
    const st = engineState[id];
    const state = !st.installed ? ["bad", t("未安装（重新运行安装程序 setup）")] : st.loggedIn ? ["ok", t("已登录{0}", st.account ? " · " + st.account : st.method ? " · " + st.method : "")] : ["bad", t("未登录")];
    const login = st.login?.running ? `<div class="login-box">
        <div>${t("已在浏览器打开 {0} 的登录页面，登录完成后这里会自动更新。{1}", esc(meta.account), st.login.url ? `${t("没有自动打开的话：")}<a href="${esc(st.login.url)}" target="_blank" rel="noopener">${t("点这里打开登录页面")}</a>` : t("正在等待登录链接…"))}</div>
        <div class="code-row"><input type="text" placeholder="${t("如果网页显示了一段代码，粘贴到这里")}" data-code="${id}"><button class="btn" type="button" data-send-code="${id}">${t("提交")}</button></div>
        <div><button class="link-btn" type="button" data-cancel="${id}">${t("取消登录")}</button></div>
      </div>` : st.login && st.login.ok === false && !st.loggedIn ? `<div class="login-box">${t("登录没有完成。可以再试一次{0}", st.login.output ? `：<br><small>${esc(st.login.output.trim().split("\n").slice(-2).join(" "))}</small>` : "。")}</div>` : "";
    return `<div class="engine${used.includes(id) ? " used" : ""}">
      <div class="engine-head">
        <span class="engine-name">${esc(meta.name)}${st.version ? ` <small class="muted">${esc(st.version)}</small>` : ""}${used.includes(id) ? `<span class="role-engine">${t("正在使用")}</span>` : ""}</span>
        <span class="engine-state ${state[0]}">${esc(state[1])}</span>
      </div>
      <p class="help">${esc(meta.help)}</p>
      ${st.loggedIn ? `<div class="plan-usage" data-usage="${id}">${usageHtml(id)}</div>` : ""}
      <div class="engine-actions">
        ${st.installed && !st.loggedIn && !st.login?.running ? `<button class="btn primary" type="button" data-login="${id}">${t("登录 {0}", esc(meta.account))}</button>` : ""}
        ${st.loggedIn ? `<button class="btn" type="button" data-logout="${id}">${t("退出登录")}</button>` : ""}
      </div>
      ${login}
    </div>`;
  }).join("");
  clearTimeout(loginPoll);
  if (Object.values(engineState).some((v) => v?.login?.running)) loginPoll = setTimeout(renderEngines, 2000);
  loadUsage();
}
/** A start request failed because the engine isn't logged in → open the login section. */
export function handleStartError(e) {
  toast(e.message);
  if (/AI 引擎/.test(e.message)) openEngineSettings();
}
