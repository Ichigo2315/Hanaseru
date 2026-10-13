// Hash routing between the views (#review, #cards, #interview, #study, #reviews, #settings) and global keys.
import { t } from "../core/i18n.js";
import { $, esc } from "../core/dom.js";
import { RATING_KEYS } from "../core/labels.js";
import { setSetting, settings, store } from "../core/settings.js";
import { connectEvents, iv, renderChat } from "../interview/chat.js";
import { voiceOff } from "../interview/voice.js";
import { loginPoll } from "../settings/engines.js";
import { stopMicTest } from "../settings/mic.js";
import { renderSettingsPage } from "../settings/page.js";
import { speak } from "../speech/tts.js";
import { renderCards } from "../views/cards.js";
import { resetFacets } from "../views/facets.js";
import { flip, grade, renderSetup, rv, undo } from "../views/review.js";
import { renderReviews } from "../views/reviews.js";
import { studyConnect, studyRender } from "../views/study.js";

export const VIEWS = ["interview", "review", "study", "cards", "reviews", "settings"];
export let currentView = null;
export async function route() {
  // First visits land on the interview page, where the 开始使用 checklist is.
  const home = (iv.session && iv.session.state !== "closed") || !store.get("onboarded", false) ? "interview" : "review";
  const [tab, ...rest] = (location.hash.slice(1) || home).split("/");
  const view = VIEWS.includes(tab) ? tab : "review";
  if (currentView === "settings" && view !== "settings") { stopMicTest(); clearTimeout(loginPoll); }
  if (currentView === "interview" && view !== "interview") voiceOff();
  for (const v of VIEWS) $("#view-" + v).hidden = v !== view;
  document.querySelectorAll(".tabs a").forEach((a) => (a.dataset.tab === view ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  $("#btn-settings").setAttribute("aria-pressed", String(view === "settings"));
  try {
    if (view === "settings") { await renderSettingsPage(rest[0]); currentView = view; return; }
    currentView = view;
    if (view === "interview") { connectEvents(); renderChat(true); }
    else if (view === "study") { studyConnect(); studyRender(true); }
    else if (view === "review") { if (rv.view === "setup") await renderSetup(); }
    else if (view === "cards") { resetFacets(); await renderCards(); }
    else await renderReviews(rest.length ? decodeURIComponent(rest.join("/")) : null);
  } catch (e) {
    $("#view-" + view).innerHTML = `<div class="empty"><b>${t("连接不到本地服务")}</b>${t("从开始菜单 / 启动台打开 Hanaseru（会自动启动服务），再刷新页面。")}<br><small>${esc(e.message)}</small></div>`;
  }
}
window.addEventListener("hashchange", route);
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest?.("input, select, textarea, dialog")) return;
  const k = e.key.toLowerCase();
  if (k === "f") { setSetting("furigana", !settings.furigana); return; }
  if ($("#view-review").hidden) return;
  if (rv.view === "setup" && k === "enter") { e.preventDefault(); $("#rv-start")?.click(); return; }
  if (rv.view === "done" && k === "enter") { e.preventDefault(); renderSetup(); return; }
  if (k === "z" || k === "u") { e.preventDefault(); undo(); return; }
  if (rv.view !== "session") return;
  const c = rv.queue[0];
  if (k === " " || k === "enter") { e.preventDefault(); flip(); return; }
  if (rv.flipped && /^[1-4]$/.test(k)) { e.preventDefault(); grade(RATING_KEYS[Number(k) - 1]); return; }
  if (rv.flipped && k === "r") speak(c.jp);
  if (rv.flipped && k === "e" && c.example) speak(c.example.jp);
});
