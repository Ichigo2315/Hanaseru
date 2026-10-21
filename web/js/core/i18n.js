// UI language (中文 / 日本語 / English). The source strings are the Chinese ones in the code: t("开始复习")
// looks them up in i18n/ja.js or i18n/en.js and falls back to the Chinese. {0}, {1}… are filled from the
// arguments. Static markup in index.html is translated once at load (translatePage), and messages that come
// from the server (errors, statuses) go through tm(). Changing the language reloads the page.
import en from "../i18n/en.js";
import ja from "../i18n/ja.js";

export const UI_LANGS = { auto: null, zh: "中文", ja: "日本語", en: "English" };
const DICTS = { ja, en };
const LOCALES = { zh: "zh-CN", ja: "ja-JP", en: "en-US" };

function detect() {
  for (const l of navigator.languages ?? [navigator.language]) {
    const code = String(l).toLowerCase();
    if (code.startsWith("zh")) return "zh";
    if (code.startsWith("ja")) return "ja";
    if (code.startsWith("en")) return "en";
  }
  return "en";
}
let chosen = "auto";
try { chosen = JSON.parse(localStorage.getItem("hanaseru.uiLang") ?? '"auto"'); } catch {}
/** The setting: "auto" | "zh" | "ja" | "en". */
export const uiLangSetting = UI_LANGS[chosen] !== undefined ? chosen : "auto";
/** The language in effect: "zh" | "ja" | "en". */
export const lang = uiLangSetting === "auto" ? detect() : uiLangSetting;
/** BCP 47 locale for dates and numbers. */
export const locale = LOCALES[lang];
const dict = DICTS[lang] ?? null;

const fill = (s, args) => (args.length ? s.replace(/\{(\d+)\}/g, (m, i) => (args[i] ?? m)) : s);
/** Translate a UI string (its Chinese source). */
export function t(zh, ...args) {
  return fill((dict && dict[zh]) ?? zh, args);
}

/** "（3）" in Chinese and Japanese, " (3)" in English. */
export const paren = (s) => (lang === "en" ? ` (${s})` : `（${s}）`);

/** A message from the server: whole-message match, else "前缀：细节" with the prefix translated. */
export function tm(msg) {
  msg = String(msg ?? "");
  if (!dict || !msg) return msg;
  if (dict[msg]) return dict[msg];
  const i = msg.indexOf("：");
  if (i > 0) {
    const head = msg.slice(0, i);
    if (dict[head]) return dict[head] + (lang === "en" ? ": " : "：") + tm(msg.slice(i + 1));
  }
  return msg;
}

/** Change the UI language ("auto" follows the browser) and reload. */
export function setUiLang(v) {
  try { localStorage.setItem("hanaseru.uiLang", JSON.stringify(v)); } catch {}
  location.reload();
}

// ---------- static markup ----------
const ATTRS = ["title", "placeholder", "aria-label", "alt", "data-preset"];
/** Translate the text and attributes of the page's own markup (not content rendered later). */
export function translatePage(root = document.body) {
  document.documentElement.lang = locale;
  if (!dict) return;
  document.title = t(document.title);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.parentElement?.closest('[translate="no"]')) continue; // e.g. language names
    const raw = n.nodeValue;
    const key = raw.replace(/\s+/g, " ").trim();
    if (!key || !dict[key]) continue;
    n.nodeValue = raw.replace(raw.trim(), dict[key]);
  }
  for (const el of root.querySelectorAll(ATTRS.map((a) => `[${a}]`).join(","))) {
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v && dict[v.trim()]) el.setAttribute(a, dict[v.trim()]);
    }
  }
}
