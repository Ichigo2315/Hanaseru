// Settings page: section navigation with scroll spy, rendering every section.
import { currentView } from "../app/router.js";
import { $ } from "../core/dom.js";
import { applySettings } from "../core/settings.js";
import { renderAsrSettings } from "./asr.js";
import { renderEngines } from "./engines.js";
import { fillMics } from "./mic.js";
import { renderModelSettings } from "./models.js";
import { renderProfile } from "./profile.js";
import { loadWhisperInfo, pollWhisperInstall, whisperInfo } from "./whisper.js";
import { fillVoices, renderTtsSettings } from "../speech/tts.js";
import { loadAsr } from "../voice/input.js";

// Side menu follows the scroll: the current section is the last one whose top has passed under the header
// (the last section once the page can't scroll further). A click locks its item until that scroll settles.
export let navLock = null;
export let navLockTimer = 0;
export function markSettingsNav(id) {
  document.querySelectorAll(".settings-nav a").forEach((a) => a.setAttribute("aria-current", String(a.getAttribute("href") === "#settings/" + id)));
}
export function settingsScrollSpy() {
  if ($("#view-settings").hidden || navLock) return;
  const cards = [...document.querySelectorAll(".set-card")];
  if (!cards.length) return;
  const headerBottom = $(".top").getBoundingClientRect().bottom + 24;
  let cur = cards[0];
  for (const c of cards) if (c.getBoundingClientRect().top <= headerBottom) cur = c;
  if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) cur = cards[cards.length - 1];
  const id = cur.id.replace(/^set-/, "");
  markSettingsNav(id);
  // Keep a refresh on the same section, without triggering the router.
  if (location.hash !== "#settings/" + id) history.replaceState(null, "", "#settings/" + id);
}
export let spyFrame = 0;
window.addEventListener("scroll", () => {
  cancelAnimationFrame(spyFrame);
  spyFrame = requestAnimationFrame(settingsScrollSpy);
  if (navLock) { clearTimeout(navLockTimer); navLockTimer = setTimeout(() => { navLock = null; }, 150); }
}, { passive: true });
export function scrollToSettings(section) {
  const target = document.getElementById("set-" + section);
  if (!target) return;
  markSettingsNav(section);
  navLock = section;
  clearTimeout(navLockTimer);
  navLockTimer = setTimeout(() => { navLock = null; }, 800); // in case the page doesn't need to scroll at all
  target.scrollIntoView({ behavior: "smooth", block: "start" });
}
// Menu clicks scroll directly: the scroll-spy keeps the address in sync, so the link may equal the current hash.
$(".settings-nav").addEventListener("click", (e) => {
  const a = e.target.closest("a[href^='#settings/']");
  if (!a || currentView !== "settings") return;
  e.preventDefault();
  history.replaceState(null, "", a.getAttribute("href"));
  scrollToSettings(a.getAttribute("href").split("/")[1]);
});
export async function renderSettingsPage(section) {
  const sameSection = currentView === "settings";
  markSettingsNav(section || "account");
  const target = section && document.getElementById("set-" + section);
  if (sameSection) { if (target) scrollToSettings(section); return; }
  applySettings();
  fillVoices();
  renderTtsSettings();
  fillMics();
  renderAsrSettings();
  loadAsr().then(renderAsrSettings);
  renderProfile();
  loadWhisperInfo().then(() => { if (whisperInfo?.job.running) pollWhisperInstall(); renderAsrSettings(); });
  await renderEngines();
  if (target) target.scrollIntoView({ block: "start" }); else window.scrollTo({ top: 0 });
  await renderModelSettings();
}
