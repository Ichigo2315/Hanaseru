// Text helpers for Japanese: plain text without furigana markup, the Japanese lines of a message, m:ss.
export const plainJp = (s) => String(s ?? "").replace(/\{([^|{}]+)\|[^{}]+\}/g, "$1").replace(/[〜～]/g, "");
// Read aloud only the Japanese lines (the interviewer), not Chinese notes or 💡 hints. A line is Japanese when
// kana make up a fair share of it: a Chinese sentence quoting one Japanese phrase has a few kana among many kanji.
export function japaneseOnly(text) {
  const isJapanese = (l) => {
    const kana = (l.match(/[぀-ヿ]/g) ?? []).length;
    const kanji = (l.match(/[一-鿿]/g) ?? []).length;
    return kana > 0 && kana >= kanji * 0.4;
  };
  return text.split("\n").filter((l) => isJapanese(l) && !l.includes("💡")).map((l) => l.replace(/[*#>`|_]/g, "").trim()).join("\n");
}
