// Shared card markup: the answer side, and the card tiles shown in chats and reviews.
import { t } from "../core/i18n.js";
import { esc, safeHtml } from "../core/dom.js";
import { speakBtn } from "../speech/tts.js";
import { typeTag, typeVar } from "./cards.js";

/** Answer side of a card (shared by review and the card list). */
export function answerHtml(c, { headword = true } = {}) {
  return [
    headword ? `<div class="headword"><span class="jp" lang="ja">${safeHtml(c.ruby)}</span>${speakBtn(c.jp)}</div>` : "",
    headword ? `<div class="meaning">${esc(c.meaning)}</div>` : "",
    c.example ? `<div class="example"><div class="section-label">${t("例句")}</div>
      <div class="jp" lang="ja">${safeHtml(c.example.ruby ?? c.example.jp)}${speakBtn(c.example.jp, "sm")}</div>
      ${c.example.zh ? `<div class="zh">${esc(c.example.zh)}</div>` : ""}</div>` : "",
    c.note ? `<div class="note">${esc(c.note)}</div>` : "",
    c.mistake ? `<div class="mistake">${t("你的原话：")}<span lang="ja">${esc(c.mistake)}</span></div>` : "",
  ].join("");
}
export function studyCardHtml(c) {
  return `<div class="study-card${c.deleted ? " deleted" : ""}" style="${typeVar(c)}">
    <span class="tile-top">${typeTag(c)}<span class="status ${c.deleted ? "st-browse" : "st-new"}">${c.deleted ? t("已删除") : t("已加入卡片库")}</span></span>
    <span class="tile-jp" lang="ja">${safeHtml(c.ruby)}</span>
    <span class="tile-mean">${esc(c.meaning)}</span>
    <div class="sc-prompt">${t("提示：{0}", esc(c.prompt ?? ""))}</div>
    ${c.example ? `<div class="sc-ex" lang="ja">${safeHtml(c.example.ruby ?? c.example.jp)}${speakBtn(c.example.jp, "sm")}</div><div class="sc-zh">${esc(c.example.zh ?? "")}</div>` : ""}
    ${c.note ? `<div class="sc-note">${esc(c.note)}</div>` : ""}
    ${c.mistake ? `<div class="sc-note">${t("你的原话：")}<span lang="ja">${esc(c.mistake)}</span></div>` : ""}
    ${c.deleted ? "" : `<div class="sc-foot"><button type="button" class="link-btn" data-del="${esc(c.id)}">${t("删除这张卡")}</button></div>`}
  </div>`;
}
