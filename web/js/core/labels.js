// Display names for card types, tags, decks and states, and card scheduling helpers.
import { t } from "./i18n.js";
export const TYPE_NAMES = { expression: t("表达"), vocab: t("词汇"), grammar: t("文法"), keigo: t("敬语"), card: t("卡片") };
export const TAG_NAMES = {
  interview: t("面试"), shukatsu: t("就活"), engineering: t("工程"), survival: t("救场"), cushion: t("缓冲语"), keigo: t("敬语"), workplace: t("职场"),
  "self-intro": t("自我介绍"), strength: t("优缺点"), gakuchika: "ガクチカ", failure: t("失败经历"), teamwork: t("团队合作"), motivation: t("志望动机"),
  japan: t("在日本工作"), career: t("职业规划"), tech: t("技术说明"), "reverse-q": t("逆质问"), closing: t("结尾"),
};
export const DECK_NAMES = { "deck:business-ja": t("商务日语"), "deck:expressions-ja": t("面试例句"), "deck:vocab-ja": t("高频词汇"), "deck:grammar-hanabira": t("文法（hanabira）") };
export const STATE_NAMES = [t("新卡"), t("学习中"), t("已掌握"), t("重学")];
export const RATING_NAMES = { again: t("重来"), hard: t("困难"), good: t("良好"), easy: t("简单") };
export const RATING_KEYS = ["again", "hard", "good", "easy"];
export const sourceName = (s) => DECK_NAMES[s] ?? (s.startsWith("interview:") ? `${t("面试")} ` + s.slice(10) : s.startsWith("study:") ? `${t("会话")} ` + s.slice(6) : s);
export const typeName = (k) => TYPE_NAMES[k] ?? k;
export const tagName = (k) => TAG_NAMES[k] ?? k;
/** "10分钟后" style relative time. */
export function until(iso, now = Date.now()) {
  const m = (new Date(iso) - now) / 60000;
  if (m < 1) return t("<1分钟");
  if (m < 60) return t("{0}分钟", Math.round(m));
  const h = m / 60;
  if (h < 24) return t("{0}小时", Math.round(h));
  const d = h / 24;
  if (d < 30) return t("{0}天", Math.round(d));
  if (d < 365) return t("{0}个月", (d / 30).toFixed(d < 60 ? 1 : 0).replace(/\.0$/, ""));
  return t("{0}年", (d / 365).toFixed(1).replace(/\.0$/, ""));
}
export const isStudy = (c) => !c.browseOnly && Boolean(c.srs);
export const isDue = (c) => isStudy(c) && c.srs.state !== 0 && new Date(c.srs.due) <= Date.now();
