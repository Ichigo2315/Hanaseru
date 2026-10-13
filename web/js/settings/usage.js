// 账号: subscription plan and usage windows of each engine.
import { api } from "../core/api.js";
import { esc } from "../core/dom.js";

// Subscription plan and how much of each usage window is used (the same numbers as /usage in Claude Code
// and /status in Codex). Read from the CLIs by the server, cached there for a minute.
export let planUsage = null;
     // { claude, codex } from /api/usage
export let usageLoading = false;
export const PLAN_NAMES = { free: "Free", go: "Go", plus: "Plus", pro: "Pro", prolite: "Pro Lite", promax: "Pro Max", max: "Max", team: "Team", business: "Business", enterprise: "Enterprise", edu: "Edu" };
export const planName = (p) => PLAN_NAMES[p] ?? String(p).replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
export function resetText(at) {
  if (!at) return "";
  const d = new Date(at), mins = Math.round((d - Date.now()) / 60000);
  if (mins <= 0) return "即将重置";
  const when = mins < 60 ? `${mins} 分钟后` : mins < 24 * 60 ? `${Math.floor(mins / 60)} 小时 ${mins % 60} 分钟后` : `${Math.round(mins / 1440)} 天后`;
  const sameDay = d.toDateString() === new Date().toDateString();
  const clock = d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  return `${when}重置（${sameDay ? clock : `${d.getMonth() + 1}/${d.getDate()} ${clock}`}）`;
}
export function usageHtml(id) {
  const u = planUsage?.[id];
  if (!u) return `<div class="plan-head">${usageLoading ? "正在读取订阅和用量…" : ""}</div>`;
  const refresh = `<button type="button" class="link-btn" data-usage-refresh>${usageLoading ? "刷新中…" : "刷新"}</button>`;
  if (u.error) return `<div class="plan-head">读不到订阅和用量：${esc(u.error)}${refresh}</div>`;
  const plan = u.plan ? `<span class="plan-badge">${esc(planName(u.plan))}</span>` : u.api ? `<span class="plan-badge">API</span>` : "";
  const head = `<div class="plan-head"><b>订阅</b>${plan || "未知"}<span>· ${new Date(u.at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })} 读取</span>${refresh}</div>`;
  if (!u.windows.length) return head + `<div class="help">${u.api ? "用 API key 登录时按量计费，没有订阅用量限额。" : "暂时没有用量数据。"}</div>`;
  return head + u.windows.map((w) => {
    const used = w.used ?? 0, left = Math.max(0, Math.round((100 - used) * 10) / 10);
    return `<div class="usage-row">
      <span class="label">${esc(w.label)}</span>
      <span class="bar" title="已用 ${used}%"><i class="${used >= 90 ? "full" : used >= 70 ? "warn" : ""}" style="width:${Math.min(100, used)}%"></i></span>
      <span class="num">已用 ${used}% · 剩 ${left}%</span>
      ${w.resetsAt ? `<span class="reset">${esc(resetText(w.resetsAt))}</span>` : ""}
    </div>`;
  }).join("") + (u.extra?.limit != null ? `<div class="help">额外用量：已用 ${u.extra.used ?? 0} / ${u.extra.limit} ${esc(u.extra.currency ?? "")}</div>` : u.extra?.balance ? `<div class="help">额度余额：${esc(u.extra.balance === "unlimited" ? "不限" : u.extra.balance)}</div>` : "");
}
export function paintUsage() {
  for (const el of document.querySelectorAll("[data-usage]")) el.innerHTML = usageHtml(el.dataset.usage);
  for (const b of document.querySelectorAll("[data-usage-refresh]")) b.onclick = () => loadUsage(true);
}
export async function loadUsage(fresh = false) {
  if (usageLoading) return;
  usageLoading = true;
  paintUsage();
  try { planUsage = await api("/api/usage" + (fresh ? "?fresh=1" : "")); }
  catch (e) { planUsage = { claude: { error: e.message, at: Date.now() }, codex: { error: e.message, at: Date.now() } }; }
  finally { usageLoading = false; paintUsage(); }
}
