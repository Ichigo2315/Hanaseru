// Display names for card types, tags, decks and states, and card scheduling helpers.
export const TYPE_NAMES = { expression: "表达", vocab: "词汇", grammar: "文法", keigo: "敬语", card: "卡片" };
export const TAG_NAMES = {
  interview: "面试", shukatsu: "就活", engineering: "工程", survival: "救场", cushion: "缓冲语", keigo: "敬语", workplace: "职场",
  "self-intro": "自我介绍", strength: "优缺点", gakuchika: "ガクチカ", failure: "失败经历", teamwork: "团队合作", motivation: "志望动机",
  japan: "在日本工作", career: "职业规划", tech: "技术说明", "reverse-q": "逆质问", closing: "结尾",
};
export const DECK_NAMES = { "deck:business-ja": "商务日语", "deck:expressions-ja": "面试例句", "deck:vocab-ja": "高频词汇", "deck:grammar-hanabira": "文法（hanabira）" };
export const STATE_NAMES = ["新卡", "学习中", "已掌握", "重学"];
export const RATING_NAMES = { again: "重来", hard: "困难", good: "良好", easy: "简单" };
export const RATING_KEYS = ["again", "hard", "good", "easy"];
export const sourceName = (s) => DECK_NAMES[s] ?? (s.startsWith("interview:") ? "面试 " + s.slice(10) : s.startsWith("study:") ? "会话 " + s.slice(6) : s);
export const typeName = (t) => TYPE_NAMES[t] ?? t;
export const tagName = (t) => TAG_NAMES[t] ?? t;
/** "10分钟后" style relative time. */
export function until(iso, now = Date.now()) {
  const m = (new Date(iso) - now) / 60000;
  if (m < 1) return "<1分钟";
  if (m < 60) return Math.round(m) + "分钟";
  const h = m / 60;
  if (h < 24) return Math.round(h) + "小时";
  const d = h / 24;
  if (d < 30) return Math.round(d) + "天";
  if (d < 365) return (d / 30).toFixed(d < 60 ? 1 : 0).replace(/\.0$/, "") + "个月";
  return (d / 365).toFixed(1).replace(/\.0$/, "") + "年";
}
export const isStudy = (c) => !c.browseOnly && Boolean(c.srs);
export const isDue = (c) => isStudy(c) && c.srs.state !== 0 && new Date(c.srs.due) <= Date.now();
