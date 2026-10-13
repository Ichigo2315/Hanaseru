// Due / new counts in the header.
import { api } from "../core/api.js";
import { $ } from "../core/dom.js";

export let lastStats = null;
export async function refreshStats() {
  try {
    lastStats = await api("/api/stats");
    $("#hdr-due").textContent = `到期 ${lastStats.due} · 新卡 ${lastStats.new}`;
    $("#hdr-due").classList.toggle("due", lastStats.due > 0);
  } catch (e) { $("#hdr-due").textContent = "服务未连接"; }
  return lastStats;
}
