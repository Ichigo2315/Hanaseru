// 模型: one model pool across Claude Code and Codex, per-role settings and the chat's model popover.
import { paren, t, tm } from "../core/i18n.js";
import { api } from "../core/api.js";
import { $, esc, toast } from "../core/dom.js";
import { iv, renderChat } from "../interview/chat.js";
import { ENGINES, engineState, loadEngines, renderEngineBanner, renderEngines } from "./engines.js";
import { newStudyChat, studyRender } from "../views/study.js";

export const ROLE_NAMES = { interviewer: t("面试官"), review: t("复盘"), prep: t("调研"), study: t("自由会话") };
export const ROLE_HELP = { interviewer: t("每轮对话都要等它回复，建议用响应快的模型。"), review: t("面试结束后整理复盘、写卡片，质量更重要。"), prep: t("联网搜索并整理成文档。"), study: t("回答日语问题并生成卡片，响应快更顺手。") };
export const FAST_REASONS = {
  free: t("当前账号不支持 fast mode"), preference: t("Claude Code 设置里关闭了 fast mode"), extra_usage_disabled: t("需要先在 claude.ai 开启 usage credits"),
  network_error: t("fast mode 可用性检查失败（网络）"), not_first_party: t("只支持 Anthropic 直连"), disabled_by_env: t("被环境变量禁用"),
  model_not_allowed: t("当前模型不支持 fast mode"), sdk_opt_in_required: t("本会话没有开启 fast mode"), pending: t("正在检查可用性"), unknown: t("原因不明"),
};
export const ENGINE_LABEL = { claude: "Claude", codex: "Codex" };
export let agentSettings = null;
export let models = null; // /api/models: [{ id: "claude:opus" | "codex:gpt-…", engine, model, name, efforts, defaultEffort, fast, fastNote }]
export const prettyModel = (id) => {
  if (!id) return t("默认");
  if (id.startsWith("codex")) return id.replace(/^codex/, "Codex");
  const m = id.match(/claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d+))?/);
  return m ? `${m[1][0].toUpperCase() + m[1].slice(1)} ${m[2]}${m[3] ? "." + m[3] : ""}` : id;
};
/** Pool entry for a settings id; a model the CLIs no longer list still shows (marked) instead of vanishing. */
export function modelEntry(id) {
  id = String(id ?? "claude:");
  const found = models?.find((m) => m.id === id);
  if (found) return found;
  const model = id.replace(/^(claude|codex):/, "");
  return { id, engine: id.startsWith("codex:") ? "codex" : "claude", model, name: model || t("默认"), efforts: [], fast: false, unknown: Boolean(models) };
}
export async function loadAgentSettings() {
  const s = await api("/api/settings");
  agentSettings = s.agent;
  return s;
}
export async function loadModels(fresh = false) {
  models = (await api("/api/models" + (fresh ? "?fresh=1" : ""))).models;
  return models;
}
export function roleSummary(role) {
  const r = agentSettings?.[role];
  if (!r) return "";
  const m = modelEntry(r.model);
  return `${ROLE_NAMES[role]}：${ENGINE_LABEL[m.engine]} · ${m.model ? m.name : t("默认模型")}${r.effort ? " · " + r.effort : ""}${r.thinking === "disabled" ? ` ${t("· 不思考")}` : ""}${r.fast && (m.fast || !models) ? " · ↯ fast" : ""}`;
}
/** Model fields of one role: shared by the settings page and the chat pages' model panel. */
export function roleFieldsHtml(role) {
  const r = agentSettings[role];
  const m = modelEntry(r.model);
  const ivEngine = modelEntry(agentSettings.interviewer.model).engine;
  const groups = ["claude", "codex"].map((eng) => {
    const list = models.filter((x) => x.engine === eng);
    const off = engineState && !engineState[eng]?.loggedIn ? t("（未登录）") : "";
    return `<optgroup label="${ENGINES[eng].name}${off}">${list.map((x) => `<option value="${esc(x.id)}"${x.id === r.model ? " selected" : ""}>${esc(tm(x.name))}</option>`).join("") || `<option disabled>${t("没有读到模型")}</option>`}</optgroup>`;
  }).join("") + (m.unknown ? `<option value="${esc(r.model)}" selected>${t("{0}（当前列表里没有）", esc(m.name))}</option>` : "");
  const efforts = m.efforts.length ? `<label class="field">${t("思考强度")}<select data-k="effort"><option value="">${t("默认{0}", m.defaultEffort ? paren(esc(m.defaultEffort)) : "")}</option>${m.efforts.map((v) => `<option value="${esc(v)}"${v === r.effort ? " selected" : ""}>${esc(v)}</option>`).join("")}</select></label>` : "";
  const thinking = m.engine === "claude" ? `<label class="field">${t("扩展思考")}<select data-k="thinking"><option value="">${t("默认（自适应）")}</option><option value="disabled"${r.thinking === "disabled" ? " selected" : ""}>${t("关闭")}</option></select></label>` : "";
  const warn = [
    engineState && !engineState[m.engine]?.loggedIn ? t("需要先登录 {0}（设置 → 账号与 AI 引擎）。", ENGINES[m.engine].account) : "",
    role === "review" && m.engine !== ivEngine ? t("复盘接着面试的对话进行，必须和面试官用同一个引擎；现在不一致，复盘会继续用面试官的模型。") : "",
  ].filter(Boolean).map((w) => `<div class="role-warn">${esc(w)}</div>`).join("");
  return `<div class="role-grid">
      <label class="field">${t("模型")}<select data-k="model">${groups}</select></label>
      ${efforts}${thinking}
    </div>
    ${warn}
    ${role === "prep" && m.engine === "claude" ? `<label class="field" style="max-width:200px">${t("最多轮数")}<input type="number" data-k="maxTurns" min="1" max="200" value="${r.maxTurns ?? ""}" placeholder="${t("不限")}"></label><div class="help">${t("一次调研最多调用工具多少轮（搜索、读网页、写文件各算一轮），留空不限。")}</div>` : ""}
    <label class="fast-row"><input type="checkbox" data-k="fast"${r.fast && m.fast ? " checked" : ""}${m.fast ? "" : " disabled"}>
      <span>fast mode <span class="help">${m.fast ? esc(m.fastNote ? tm(m.fastNote) : t("输出更快，用量更多。")) : t("这个模型不支持 fast mode。")}</span></span></label>`;
}
/** Settings patch for a changed field; switching model also drops options the new model doesn't have. */
export function rolePatch(role, el) {
  const k = el.dataset.k;
  const v = el.type === "checkbox" ? el.checked : k === "maxTurns" ? (el.value ? Number(el.value) : null) : el.value;
  const patch = { [k]: v };
  if (k === "model") {
    const next = modelEntry(v);
    if (!next.fast) patch.fast = false;
    if (!next.efforts.includes(agentSettings[role].effort)) patch.effort = "";
    if (next.engine !== "claude") patch.thinking = "";
  }
  return patch;
}
export async function renderModelSettings(fresh = false) {
  const box = $("#model-settings");
  try {
    await loadAgentSettings();
    if (!models || fresh) { box.innerHTML = `<p class="help">${t("正在读取 Claude Code 和 Codex 的模型列表…")}</p>`; await loadModels(fresh); }
  } catch (e) { box.innerHTML = `<p class="help">${esc(e.message)}</p>`; return; }
  box.innerHTML = Object.keys(ROLE_NAMES).map((role) => `<div class="role-box" data-role="${role}">
      <h3>${ROLE_NAMES[role]}<span class="role-engine">${ENGINE_LABEL[modelEntry(agentSettings[role].model).engine]}</span> <span class="help">${ROLE_HELP[role]}</span></h3>
      ${roleFieldsHtml(role)}
    </div>`).join("") + `<p class="help">${t("思考强度越高越仔细，也越慢、用量越多。扩展思考只有 Claude 有，关闭后回复更快。fast mode 会多消耗用量。")}</p>`;
  box.querySelectorAll("[data-role] [data-k]").forEach((el) => (el.onchange = async () => {
    const role = el.closest("[data-role]").dataset.role;
    try {
      agentSettings = (await api("/api/settings", { agent: { [role]: rolePatch(role, el) } })).agent;
      renderModelSettings();
      renderModelLines();
      renderEngines();
    } catch (e) { toast(t("保存失败：") + e.message); }
  }));
}
// ---------- model panel on the chat pages (click the model chip) ----------
/** "Claude · Sonnet 5.5" for a running session (its reported model) or, without one, the role's setting. */
export function modelLabel(session, role) {
  if (session?.model) {
    if (session.engine === "codex") return session.model.replace(/^codex/, "Codex");
    const hit = models?.find((m) => m.engine === "claude" && m.resolved === session.model);
    return `Claude · ${hit?.name ?? prettyModel(session.model)}`;
  }
  const m = modelEntry(agentSettings?.[role]?.model);
  return `${ENGINE_LABEL[m.engine]} · ${m.model ? m.name : t("默认")}`;
}
export async function toggleModelPop(pop, ch, role) {
  if (!pop.hidden) { pop.hidden = true; return; }
  if (pop.id === "st-model-pop") $("#st-history").hidden = true;
  pop.hidden = false;
  pop.innerHTML = `<p class="help">${t("正在读取模型列表…")}</p>`;
  try {
    await loadAgentSettings();
    if (!models) await loadModels();
    if (!engineState) await loadEngines().catch(() => {});
  } catch (e) { pop.innerHTML = `<p class="help">${esc(e.message)}</p>`; return; }
  renderModelPop(pop, ch, role);
}
export function renderModelPop(pop, ch, role) {
  pop.innerHTML = `<div class="model-pop-head"><b>${t("{0}的模型", ROLE_NAMES[role])}</b><span class="help">${t("改动也会保存到设置里")}</span><button class="link-btn" type="button" data-close>${t("收起")}</button></div>
    <div class="role-box" data-role="${role}">${roleFieldsHtml(role)}</div>`;
  pop.querySelector("[data-close]").onclick = () => { pop.hidden = true; };
  pop.querySelectorAll("[data-k]").forEach((el) => (el.onchange = async () => {
    try {
      const res = await api("/api/agent/model", { ch, role, settings: rolePatch(role, el) });
      agentSettings = res.agent;
      renderModelPop(pop, ch, role);
      renderModelLines();
      renderEngineBanner();
      const m = modelEntry(res.agent[role].model);
      const name = `${ENGINE_LABEL[m.engine]} · ${m.model ? m.name : t("默认")}`;
      if (res.applied === true) toast(t("已切换为 {0}，从下一条消息开始生效", name));
      else if (res.applied === false && ch === "study") {
        if (confirm(t("现在的对话在 {0} 上进行，换成 {1} 需要开始新对话（之前的内容不会带过去）。现在开始新对话吗？", ENGINE_LABEL[res.engine], name))) { pop.hidden = true; await newStudyChat(); }
        else toast(t("已保存，下一次新对话用 {0}", name));
      } else if (res.applied === false) toast(t("进行中的会话不能换引擎，{0} 从下一场开始生效", name));
      else toast(t("已保存，下一次开始时用 {0}", name));
      studyRender(false);
      if (iv.session) renderChat(false);
    } catch (e) { toast(t("保存失败：") + e.message); }
  }));
}
$("#models-refresh").onclick = async () => {
  const b = $("#models-refresh");
  b.disabled = true;
  await renderModelSettings(true);
  b.disabled = false;
  if (models) toast(t("模型列表已更新：Claude {0} 个，Codex {1} 个", models.filter((m) => m.engine === "claude").length, models.filter((m) => m.engine === "codex").length));
};
export function renderModelLines() {
  $("#iv-models").textContent = [roleSummary("interviewer"), roleSummary("review")].join("　");
  $("#prep-models").textContent = roleSummary("prep");
}
