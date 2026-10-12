// Deterministic furigana via kuromoji. Never let the LLM write readings by hand.
// Manual override syntax: {漢字|よみ} — used when the analyzer picks the wrong reading.
import Kuroshiro from "kuroshiro";
import KuromojiAnalyzer from "kuroshiro-analyzer-kuromoji";

const OVERRIDE = /\{([^|{}]+)\|([^{}]+)\}/g;
const KANJI = /[㐀-鿿豈-﫿々〆ヶ]/;

let instance;
async function kuroshiro() {
  if (!instance) {
    const K = Kuroshiro.default ?? Kuroshiro;
    const A = KuromojiAnalyzer.default ?? KuromojiAnalyzer;
    instance = new K();
    await instance.init(new A());
  }
  return instance;
}

const rubyTag = (base, rt) => `<ruby>${base}<rp>(</rp><rt>${rt}</rt><rp>)</rp></ruby>`;

// Systematic analyzer mistakes, fixed before analysis. Skips text already inside a {漢字|よみ} override.
//   "3月" → 3 + つき, "日本" → にっぽん (にほん is the everyday reading), "一点"/"一週間" read digit by digit.
const AUTO_OVERRIDES = [
  [/([0-9０-９]+)月/g, "$1{月|がつ}"],
  [/(?<!\{)日本(?![語|])/g, "{日本|にほん}"],
  [/(?<!\{)一点(?!\|)/g, "{一点|いってん}"],
  [/(?<!\{)一週間(?!\|)/g, "{一週間|いっしゅうかん}"],
];

// Split text into [{text, override?}] segments.
function segments(raw) {
  const text = AUTO_OVERRIDES.reduce((t, [re, rep]) => t.replace(re, rep), raw);
  const out = [];
  let last = 0;
  for (const m of text.matchAll(OVERRIDE)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: m[1], override: m[2] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** Strip override markup: "{見積|みつ}もる" -> "見積もる" */
export function stripOverrides(text) {
  return text.replace(OVERRIDE, "$1");
}

/** HTML ruby markup for Japanese text. */
export async function toRuby(text) {
  const k = await kuroshiro();
  let html = "";
  for (const s of segments(text)) {
    if (s.override) html += rubyTag(s.text, s.override);
    else if (KANJI.test(s.text)) html += await k.convert(s.text, { to: "hiragana", mode: "furigana" });
    else html += s.text;
  }
  return html;
}

/** Full hiragana reading (katakana is kept as-is). */
export async function toReading(text) {
  const k = await kuroshiro();
  let out = "";
  for (const s of segments(text)) {
    if (s.override) out += s.override;
    else if (KANJI.test(s.text)) out += await k.convert(s.text, { to: "hiragana", mode: "normal" });
    else out += s.text;
  }
  return out;
}

/** Replace every <jp>…</jp> span in markdown with ruby markup. */
export async function renderJpTags(markdown) {
  const parts = [];
  let last = 0;
  for (const m of markdown.matchAll(/<jp>([\s\S]*?)<\/jp>/g)) {
    parts.push(markdown.slice(last, m.index), await toRuby(m[1]));
    last = m.index + m[0].length;
  }
  parts.push(markdown.slice(last));
  return parts.join("");
}

/** Terminal-friendly form: 御社（おんしゃ）を志望（しぼう）した */
export function rubyToPlain(html) {
  return html.replace(/<ruby>(.*?)<rp>\(<\/rp><rt>(.*?)<\/rt><rp>\)<\/rp><\/ruby>/g, "$1（$2）");
}
