// 复盘: list of interviews, review document with its cards and recorded answers.
import { t } from "../core/i18n.js";
import { api } from "../core/api.js";
import { $, esc, safeHtml, toast } from "../core/dom.js";
import { refreshStats } from "./stats.js";
import { studyAbout } from "./study.js";
import { renderMarkdown } from "../core/markdown.js";
import { store } from "../core/settings.js";
import { japaneseOnly } from "../core/text.js";
import { audioPlayer, mmss } from "./audio-player.js";
import { studyCardHtml } from "./card-html.js";
import { FILTER_KEYS, cf } from "./cards.js";
import { rv } from "./review.js";

/** review.md with its 「知识点」 section replaced by the interview's cards (tiles you can play, delete, practise). */
export function renderReviewDoc(md, cards, id) {
  if (!cards?.length) return renderMarkdown(md);
  const panel = `<section class="review-cards" data-review-cards="${esc(id)}">
      <div class="review-cards-head">
        <h2>${t("知识卡片")} <small>${t("{0} 张，已在卡片库里", cards.length)}</small></h2>
        <div class="review-cards-actions">
          <button class="btn primary" type="button" data-practice="${esc(id)}">${t("练这些卡片")}</button>
          <button class="btn" type="button" data-browse="${esc(id)}">${t("在卡组里查看")}</button>
        </div>
      </div>
      <div class="study-cards">${cards.map(studyCardHtml).join("")}</div>
    </section>`;
  const m = md.match(/^## 知识点[^\n]*\n[\s\S]*?(?=^## |(?![\s\S]))/m);
  if (!m) return renderMarkdown(md) + panel;
  return renderMarkdown(md.slice(0, m.index)) + panel + renderMarkdown(md.slice(m.index + m[0].length));
}
document.addEventListener("click", (e) => {
  const practice = e.target.closest("[data-practice]")?.dataset.practice;
  if (practice) {
    rv.scope = "source:interview:" + practice;
    store.set("scope", rv.scope);
    rv.view = "setup";
    location.hash = "#review";
    return;
  }
  const browse = e.target.closest("[data-browse]")?.dataset.browse;
  if (browse) {
    for (const k of FILTER_KEYS) cf[k] = "";
    cf.source = "interview:" + browse;
    store.set("cardFilters", cf);
    location.hash = "#cards";
  }
});
export async function renderReviews(id) {
  const list = await api("/api/interviews");
  const wrap = $("#reviews");
  wrap.classList.toggle("no-list", !list.length);
  if (!list.length) {
    wrap.classList.remove("reading");
    $("#iv-list").innerHTML = "";
    $("#doc").innerHTML = `<div class="empty"><b>${t("还没有面试记录")}</b>${t("在「")}<a href="#interview">${t("面试")}</a>${t("」页做一场模拟面试，结束后会自动复盘，复盘就会出现在这里。")}</div>`;
    return;
  }
  const wide = matchMedia("(min-width: 721px)").matches;
  const current = id ?? (wide ? list.find((i) => i.hasReview)?.id : null);
  wrap.classList.toggle("reading", Boolean(id));
  $("#iv-list").innerHTML = list.map((i) => `
    <a href="#reviews/${encodeURIComponent(i.id)}" ${i.id === current ? 'aria-current="page"' : ""}>
      <span class="t">${safeHtml(i.title.replace(/^面试复盘[:：]\s*/, ""))}</span>
      <span class="s">${esc(i.id)} · ${i.hasReview ? t("{0} 张卡", i.cards) : t("未复盘")}</span>
    </a>`).join("");
  const doc = $("#doc");
  if (!current) { doc.innerHTML = ""; return; }
  const item = list.find((i) => i.id === current);
  const recs = api(`/api/interviews/${encodeURIComponent(current)}/recordings`).catch(() => []);
  try {
    const { markdown, cards } = await api(`/api/interviews/${encodeURIComponent(current)}/review`);
    doc.innerHTML = renderReviewDoc(markdown, cards, current);
  } catch {
    doc.innerHTML = `<div class="empty"><b>${t("这场面试还没有复盘")}</b>${t("在 Claude Code 里运行")} <code>/review ${esc(current)}</code> ${t("生成复盘。")}</div>`;
  }
  const list2 = await recs;
  if (list2.length) doc.insertAdjacentHTML("beforeend", recordingsHtml(list2));
  doc.insertAdjacentHTML("afterbegin", `<div class="doc-actions">
      ${item?.hasReview ? `<button class="btn" type="button" data-iv-continue="${esc(current)}">${t("继续对话")}</button>` : ""}
      <button class="btn danger" type="button" data-iv-delete="${esc(current)}">${t("删除")}</button>
    </div>`);
  doc.querySelector("[data-iv-continue]")?.addEventListener("click", () => {
    studyAbout({ id: current, title: item.title.replace(/^面试复盘[:：]\s*/, "") });
    location.hash = "#study";
  });
  doc.querySelector("[data-iv-delete]").addEventListener("click", () => deleteInterview(item ?? { id: current, cards: 0 }));
  if (id) window.scrollTo({ top: 0 });
}
/** Delete an interview after confirming; its cards only if the user also says so. */
async function deleteInterview(item) {
  if (!confirm(t("删除这场面试（{0}）？面试记录、复盘和录音都会删除，不能恢复。", item.id))) return;
  const cards = item.cards > 0 && confirm(t("这场面试生成了 {0} 张卡片，要一起删除吗？（选「取消」保留卡片）", item.cards));
  try {
    const r = await api("/api/interviews/delete", { id: item.id, cards });
    toast(r.removedCards ? t("已删除，连同 {0} 张卡片", r.removedCards) : t("已删除"));
    refreshStats();
  } catch (e) { toast(t("删除失败：") + e.message); return; }
  if (location.hash === "#reviews") renderReviews(); else location.hash = "#reviews";
}

export function recordingsHtml(list) {
  const total = list.reduce((a, r) => a + (Number(r.seconds) || 0), 0);
  return `<section class="rec-list"><h2>${t("回答录音")}<small>${t("{0} 段 · 共 {1}", list.length, mmss(total))}</small></h2>`
    + list.map((r, i) => {
      const q = japaneseOnly(r.question ?? "").replace(/\s+/g, " ").trim();
      return `<div class="rec-item">
        ${q ? `<div class="q" lang="ja">Q${i + 1}. ${esc(q.length > 140 ? "…" + q.slice(-140) : q)}</div>` : ""}
        <div class="a" lang="ja">${esc(r.text)}</div>
        ${audioPlayer(r)}
      </div>`;
    }).join("") + "</section>";
}
