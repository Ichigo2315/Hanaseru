// Small player for recorded answers.
import { t } from "../core/i18n.js";
import { esc, toast } from "../core/dom.js";
import { ttsStop } from "../speech/tts.js";

// Recordings of answers: a small player (MediaRecorder files often report no duration, so the length
// recorded at the time is used for the progress bar).
export function audioPlayer(a) {
  return `<span class="aplay" data-src="${esc(a.url)}" data-seconds="${Number(a.seconds) || 0}"><button type="button" aria-label="${t("播放录音")}">▶</button><i class="aplay-bar"><b></b></i><span class="aplay-t">${mmss(a.seconds)}</span></span>`;
}
export function mmss(s) { s = Math.max(0, Number(s) || 0); return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`; }
export let player = null; // { audio, el }
export function stopPlayer() {
  if (!player) return;
  player.audio.pause();
  player.el.querySelector("button").textContent = "▶";
  player.el.querySelector(".aplay-bar b").style.width = "0";
  player.el.querySelector(".aplay-t").textContent = mmss(player.el.dataset.seconds);
  player = null;
}
document.addEventListener("click", (e) => {
  const btn = e.target.closest(".aplay button");
  if (!btn) return;
  const el = btn.closest(".aplay");
  if (player?.el === el) { player.audio.paused ? player.audio.play() : player.audio.pause(); return; }
  stopPlayer();
  ttsStop();
  const a = new Audio(el.dataset.src);
  player = { audio: a, el };
  const total = () => (Number.isFinite(a.duration) && a.duration > 0 ? a.duration : Number(el.dataset.seconds) || 1);
  a.ontimeupdate = () => {
    el.querySelector(".aplay-bar b").style.width = Math.min(100, (a.currentTime / total()) * 100) + "%";
    el.querySelector(".aplay-t").textContent = `${mmss(a.currentTime)} / ${mmss(total())}`;
  };
  a.onplay = () => { btn.textContent = "❚❚"; };
  a.onpause = () => { btn.textContent = "▶"; };
  a.onended = a.onerror = () => { if (player?.audio === a) stopPlayer(); };
  a.play().catch((err) => { toast(t("播放失败：") + err.message); stopPlayer(); });
});
