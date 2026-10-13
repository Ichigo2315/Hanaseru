// Local server status: update-available banner, restart and shutdown.
import { t } from "./i18n.js";
import { api } from "./api.js";
import { $, toast } from "./dom.js";
import { iv } from "../interview/chat.js";
import { st } from "../views/study.js";

$("#btn-shutdown").onclick = async () => {
  if (!confirm(t("退出本地服务？进行中的面试会结束。之后从开始菜单的 Hanaseru 重新打开。"))) return;
  await api("/api/shutdown", {}).catch(() => {});
  document.body.insertAdjacentHTML("beforeend", `<div class="overlay"><div><h2 lang="ja">またね</h2><p class="muted">${t("服务已退出，可以关闭这个页面了。")}</p></div></div>`);
};
// The page is always the newest index.html, the server only reloads its code on restart: offer that when needed.
export async function checkServer() {
  const h = await api("/api/health").catch(() => null);
  $("#update-banner").hidden = !h?.stale;
}
export async function restartServer() {
  const busy = [iv.session, st.session].some((s) => s && (s.state === "busy" || s.state === "starting"));
  if (busy && !confirm(t("AI 还在回答，重启会结束当前的面试 / 会话。确定重启吗？"))) return;
  document.body.insertAdjacentHTML("beforeend", `<div class="overlay" id="restarting"><div><h2>${t("正在重启…")}</h2><p class="muted">${t("重启完成后页面会自动刷新。")}</p></div></div>`);
  await api("/api/restart", {}).catch(() => {});
  await new Promise((r) => setTimeout(r, 1200));
  for (let i = 0; i < 60; i++) {
    const h = await api("/api/health").catch(() => null);
    if (h && !h.stale) return location.reload();
    await new Promise((r) => setTimeout(r, 500));
  }
  $("#restarting").remove();
  toast(t("重启没有完成：请从开始菜单重新打开 Hanaseru。"));
}
document.addEventListener("click", (e) => { if (e.target.closest("[data-restart]")) restartServer(); });
