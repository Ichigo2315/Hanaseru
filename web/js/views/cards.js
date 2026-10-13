// 卡组: filters, list / grid of cards, card detail dialog.
import { paren, t } from "../core/i18n.js";
import { api } from "../core/api.js";
import { $, esc, safeHtml } from "../core/dom.js";
import { STATE_NAMES, isDue, isStudy, sourceName, tagName, typeName, until } from "../core/labels.js";
import { store } from "../core/settings.js";
import { plainJp } from "../core/text.js";
import { speakBtn } from "../speech/tts.js";
import { answerHtml } from "./card-html.js";
import { facets, loadFacets } from "./facets.js";

export const FILTER_KEYS = ["q", "source", "type", "tag", "state"];
export const cf = Object.fromEntries(FILTER_KEYS.map((k) => [k, ""]));
Object.assign(cf, Object.fromEntries(Object.entries(store.get("cardFilters", {})).filter(([k]) => FILTER_KEYS.includes(k))));
export let cardsTimer;
export function fillCardFilters() {
  const opts = (all, list, name, cur) => `<option value="">${all}</option>` + list.map(([v, n]) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(name(v))}${paren(n)}</option>`).join("");
  const interviews = facets.sources.filter(([s]) => s.startsWith("interview:"));
  const studies = facets.sources.filter(([s]) => s.startsWith("study:"));
  const group = (key, list) => (list.length ? [[key, list.reduce((a, [, n]) => a + n, 0)]] : []);
  const srcList = [...facets.sources.filter(([s]) => s.startsWith("deck:")), ...group("study", studies), ...group("interview", interviews), ...interviews];
  // A saved filter can point at a deck, type or tag that no longer exists; drop it instead of showing an empty list.
  if (!srcList.some(([v]) => v === cf.source)) cf.source = "";
  if (!facets.types.some(([v]) => v === cf.type)) cf.type = "";
  if (!facets.tags.some(([v]) => v === cf.tag)) cf.tag = "";
  const total = facets.types.reduce((a, [, n]) => a + n, 0);
  const chip = (k, v, label, n, style = "") =>
    `<button type="button" class="fchip${style ? " typed" : ""}" data-k="${k}" data-v="${esc(v)}"${style ? ` style="${style}"` : ""}>${esc(label)}<span class="n">${n}</span></button>`;
  $("#f-source").innerHTML = `<span class="row-label">${t("来源")}</span>` + chip("source", "", t("全部"), total) +
    srcList.map(([v, n]) => chip("source", v, v === "interview" ? t("全部面试") : v === "study" ? t("自由会话") : sourceName(v), n)).join("");
  $("#f-type").innerHTML = `<span class="row-label">${t("类型")}</span>` + chip("type", "", t("全部"), total) +
    facets.types.map(([v, n]) => chip("type", v, typeName(v), n, typeVar({ type: v }))).join("");
  $("#f-tag").innerHTML = opts(t("全部标签"), facets.tags, tagName, cf.tag);
  $("#f-state").value = cf.state;
  $("#f-q").value = cf.q;
  syncFilterUi();
}
export function syncFilterUi() {
  for (const b of document.querySelectorAll("#filter-panel .fchip")) b.setAttribute("aria-pressed", String(cf[b.dataset.k] === b.dataset.v));
  // On narrow screens a chip row scrolls sideways; keep the selected chip visible.
  for (const row of document.querySelectorAll("#filter-panel .chip-row")) {
    const on = row.querySelector('.fchip[aria-pressed="true"]');
    if (on && (on.offsetLeft < row.scrollLeft || on.offsetLeft + on.offsetWidth > row.scrollLeft + row.clientWidth)) row.scrollLeft = on.offsetLeft - 24;
  }
  for (const k of ["tag", "state"]) $("#f-" + k).classList.toggle("active", Boolean(cf[k]));
  $("#f-reset").hidden = !FILTER_KEYS.some((k) => cf[k]);
}
export function setFilter(k, v) {
  cf[k] = v;
  syncFilterUi();
  if (k === "q") { clearTimeout(cardsTimer); cardsTimer = setTimeout(loadCards, 180); } else loadCards();
}
export async function renderCards() {
  if (!facets) await loadFacets();
  fillCardFilters();
  await loadCards();
}
export let cardsReq = 0;
export async function loadCards() {
  store.set("cardFilters", cf);
  const p = new URLSearchParams();
  for (const k of ["q", "source", "type", "tag"]) if (cf[k]) p.set(k, cf[k]);
  const req = ++cardsReq;
  let { cards } = await api("/api/cards?" + p);
  if (req !== cardsReq) return; // a newer filter change is already in flight
  const st = (c) => (isStudy(c) ? c.srs.state : -1);
  if (cf.state) cards = cards.filter((c) => (cf.state === "browse" ? !isStudy(c) : cf.state === "due" ? isDue(c) : cf.state === "new" ? st(c) === 0 : cf.state === "review" ? st(c) === 2 : st(c) === 1 || st(c) === 3));
  shownCards = cards;
  renderCardResults();
}
// List (expandable rows) or grid (tiles that open a detail dialog); the choice is remembered.
export let cardView = store.get("cardView", "list");
export let shownCards = [];
export function renderCardResults() {
  for (const b of $("#seg-view").children) b.setAttribute("aria-pressed", String(b.dataset.v === cardView));
  const list = $("#card-list");
  list.className = cardView === "grid" ? "card-grid" : "card-list";
  $("#card-count").textContent = t("{0} 张卡片", shownCards.length);
  list.innerHTML = shownCards.length
    ? shownCards.map(cardView === "grid" ? cardTile : cardItem).join("")
    : `<div class="empty" style="grid-column:1/-1"><b>${t("没有找到卡片")}</b>${t("换个关键词或筛选条件试试。")}</div>`;
}
$("#seg-view").onclick = (e) => {
  const b = e.target.closest("button[data-v]");
  if (!b || b.dataset.v === cardView) return;
  cardView = b.dataset.v;
  store.set("cardView", cardView);
  renderCardResults();
};
export const typeVar = (c) => `--type: var(--t-${esc(c.type ?? "card")}, var(--faint))`;
export const typeTag = (c) => `<span class="type-tag">${esc(typeName(c.type ?? "card"))}</span>`;
export function cardStatus(c) {
  const st = isStudy(c) ? c.srs.state : -1;
  const [cls, label, title] = st < 0 ? ["browse", t("仅浏览"), t("只浏览，不进入复习")] : st === 0 ? ["new", t("新卡")] : isDue(c) ? ["due", t("到期")]
    : [st === 2 ? "review" : "learning", t("{0} · {1}后", STATE_NAMES[st], until(c.srs.due))];
  return (c.reviewed === false ? `<span class="chip unreviewed" title="${t("这张卡还没有人工校对")}">${t("未校对")}</span>` : "") +
    `<span class="status st-${cls}"${title ? ` title="${title}"` : ""}>${label}</span>`;
}
export function cardDetails(c) {
  return `<div class="prompt-line"><span class="section-label">${t("提示")}　</span>${esc(c.prompt ?? "")}</div>
    ${answerHtml(c, { headword: false })}
    ${c.meaning_en ? `<div class="muted" style="font-size:13px" lang="en">EN: ${esc(c.meaning_en)}</div>` : ""}
    <div class="chips">${speakBtn(c.jp, "sm")}<span class="chip">${esc(sourceName(c.source))}</span>${(c.tags ?? []).map((tag) => `<span class="chip">${esc(tagName(tag))}</span>`).join("")}<span class="chip">${esc(c.id)}</span>${/^https?:\/\//.test(c.source_url ?? "") ? `<a class="chip" href="${esc(c.source_url)}" target="_blank" rel="noopener">${t("来源")}</a>` : ""}</div>`;
}
export function cardItem(c) {
  return `<details class="item" style="${typeVar(c)}">
    <summary>
      <span class="jp" lang="ja">${safeHtml(c.ruby)}</span>
      <span class="mean">${esc(c.meaning)}</span>
      <span class="side">${typeTag(c)}${cardStatus(c)}</span>
    </summary>
    <div class="body">${cardDetails(c)}</div>
  </details>`;
}
export function cardTile(c, i) {
  const long = plainJp(c.jp).length > 8 ? " long" : "";
  return `<button type="button" class="tile" data-i="${i}" style="${typeVar(c)}">
    <span class="tile-top">${typeTag(c)}<span class="chips">${cardStatus(c)}</span></span>
    <span class="tile-jp${long}" lang="ja">${safeHtml(c.ruby)}</span>
    <span class="tile-mean">${esc(c.meaning)}</span>
    ${c.example ? `<span class="tile-ex" lang="ja">${esc(plainJp(c.example.jp))}</span>` : ""}
  </button>`;
}
export let detailIndex = -1;
export function openCard(i) {
  const c = shownCards[i];
  if (!c) return;
  detailIndex = i;
  const d = $("#card-dialog");
  d.style.cssText = typeVar(c);
  $("#cd-type").innerHTML = typeTag(c) + " " + cardStatus(c);
  $("#cd-pos").textContent = `${i + 1} / ${shownCards.length}`;
  $("#cd-prev").disabled = i === 0;
  $("#cd-next").disabled = i === shownCards.length - 1;
  $("#cd-body").innerHTML = `<div class="headword"><span class="jp" lang="ja">${safeHtml(c.ruby)}</span>${speakBtn(c.jp)}</div>
    <div class="meaning">${esc(c.meaning)}</div>${cardDetails(c)}`;
  if (!d.open) d.showModal();
  d.scrollTop = 0;
}
$("#card-list").addEventListener("click", (e) => {
  const tile = e.target.closest(".tile");
  if (tile) openCard(Number(tile.dataset.i));
});
$("#cd-prev").onclick = () => openCard(detailIndex - 1);
$("#cd-next").onclick = () => openCard(detailIndex + 1);
$("#cd-close").onclick = () => $("#card-dialog").close();
$("#card-dialog").addEventListener("keydown", (e) => {
  if (e.key === "ArrowLeft") { e.preventDefault(); openCard(detailIndex - 1); }
  if (e.key === "ArrowRight") { e.preventDefault(); openCard(detailIndex + 1); }
});
// Click on the backdrop (outside the dialog box) closes it.
$("#card-dialog").addEventListener("click", (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
$("#f-q").oninput = (e) => setFilter("q", e.target.value);
for (const k of ["tag", "state"]) $("#f-" + k).onchange = (e) => setFilter(k, e.target.value);
$("#filter-panel").addEventListener("click", (e) => {
  const b = e.target.closest(".fchip");
  if (b) setFilter(b.dataset.k, b.dataset.v);
});
$("#f-reset").onclick = () => {
  for (const k of FILTER_KEYS) cf[k] = "";
  fillCardFilters();
  loadCards();
};
