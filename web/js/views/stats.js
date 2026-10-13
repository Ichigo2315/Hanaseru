// Due / new counts in the header.
import { t } from "../core/i18n.js";
import { api } from "../core/api.js";
import { $ } from "../core/dom.js";

export let lastStats = null;
export async function refreshStats() {
  try {
    lastStats = await api("/api/stats");
    $("#hdr-due").textContent = t("到期 {0} · 新卡 {1}", lastStats.due, lastStats.new);
    $("#hdr-due").classList.toggle("due", lastStats.due > 0);
  } catch (e) { $("#hdr-due").textContent = t("服务未连接"); }
  return lastStats;
}
