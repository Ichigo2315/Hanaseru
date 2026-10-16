// 只听不看: interviewer messages read aloud and blurred until revealed.
import { t } from "../core/i18n.js";
import { $, toast } from "../core/dom.js";
import { store } from "../core/settings.js";
import { iv } from "./chat.js";
import { speak, ttsSay, ttsSource, ttsStop } from "../speech/tts.js";

// 只听不看: the interviewer's words are read aloud and stay blurred until revealed (one by one, or by
// leaving the mode). Only with a voice to read them: without one there would be nothing to go on.
// Only while the interviewer is talking: once the interview ends the same chat carries the debrief,
// which is neither hidden nor read aloud.
export const interviewing = () => iv.session?.kind === "interview" && iv.session.role === "interviewer";
export const listening = () => iv.listenOnly && Boolean(ttsSource()) && interviewing();
export function updateListenUi() {
  const can = Boolean(ttsSource());
  const btn = $("#btn-listen");
  btn.setAttribute("aria-pressed", String(listening()));
  btn.classList.toggle("unavailable", !can);
  btn.title = can ? t("只听不看：面试官的话只朗读，文字先遮住，每条可以「显示原文」") : t("只听不看需要能朗读的声音：设置 → 朗读 → 面试官的声音（浏览器日语语音或 OpenAI）");
  $("#msgs").classList.toggle("listen-only", listening());
}
$("#btn-listen").onclick = () => {
  if (!iv.listenOnly && !ttsSource()) {
    toast(t("没有可用的朗读声音，不能只听不看：在设置 → 朗读 里选浏览器日语语音或 OpenAI"));
    return;
  }
  iv.listenOnly = !iv.listenOnly;
  store.set("listenOnly", iv.listenOnly);
  if (iv.listenOnly) iv.revealed.clear();
  updateListenUi();
  toast(iv.listenOnly ? t("只听不看：面试官的话会读出来，文字先遮住") : t("已显示文字"));
};
document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-tts]");
  if (btn) {
    e.preventDefault();
    ttsStop();
    if (ttsSource()) ttsSay(t.dataset.tts); else speak(t.dataset.tts);
    return;
  }
  const r = e.target.closest("[data-reveal]");
  if (r) { iv.revealed.add(r.dataset.reveal); r.closest(".msg")?.classList.add("revealed"); }
});
