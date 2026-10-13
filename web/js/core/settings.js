// Per-browser settings (localStorage): theme, furigana, voices, mic…; applySettings() reflects them in the page.
import { UI_LANGS, setUiLang, t, uiLangSetting } from "./i18n.js";
import { $ } from "./dom.js";

export const store = {
  get(k, d) { try { const v = localStorage.getItem("hanaseru." + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("hanaseru." + k, JSON.stringify(v)); } catch {} },
};
export const settings = {
  theme: store.get("theme", "auto"),
  furigana: store.get("furigana", true),
  autospeak: store.get("autospeak", false),
  rate: store.get("rate", 0.9),
  voice: store.get("voice", ""),
  mic: store.get("mic", ""),
  tts: store.get("tts", "browser"),                 // interviewer's voice: browser | openai | off
  ttsModel: store.get("ttsModel", "gpt-4o-mini-tts"),
  ttsVoice: store.get("ttsVoice", "coral"),
  vadSilence: store.get("vadSilence", 2.5),         // voice interview: seconds of silence that end an answer
  voiceAutosend: store.get("voiceAutosend", true),
};
export function applySettings() {
  const root = document.documentElement;
  if (settings.theme === "auto") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", settings.theme);
  document.body.classList.toggle("no-furigana", !settings.furigana);
  $("#btn-furigana").setAttribute("aria-pressed", String(settings.furigana));
  $("#set-furigana").checked = settings.furigana;
  $("#set-autospeak").checked = settings.autospeak;
  $("#set-tts").value = settings.tts;
  $("#set-vad").value = String(settings.vadSilence);
  $("#set-voice-autosend").checked = settings.voiceAutosend;
  $("#set-rate").value = settings.rate;
  $("#rate-label").textContent = "×" + Number(settings.rate).toFixed(2);
  for (const b of $("#seg-theme").children) b.setAttribute("aria-pressed", String(b.dataset.v === settings.theme));
}
export function setSetting(k, v) { settings[k] = v; store.set(k, v); applySettings(); }
$("#btn-furigana").onclick = () => setSetting("furigana", !settings.furigana);
$("#btn-settings").onclick = () => { location.hash = "#settings"; };
// Interface language: changing it reloads the page.
$("#set-ui-lang").innerHTML = Object.entries(UI_LANGS).map(([v, name]) => `<option value="${v}"${v === uiLangSetting ? " selected" : ""}>${name ?? t("跟随浏览器")}</option>`).join("");
$("#set-ui-lang").onchange = (e) => setUiLang(e.target.value);
$("#seg-theme").onclick = (e) => { if (e.target.dataset.v) setSetting("theme", e.target.dataset.v); };
$("#set-furigana").onchange = (e) => setSetting("furigana", e.target.checked);
$("#set-autospeak").onchange = (e) => setSetting("autospeak", e.target.checked);
$("#set-rate").oninput = (e) => setSetting("rate", Number(e.target.value));
