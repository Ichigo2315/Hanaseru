// 复习: spaced-repetition sessions (setup, card, grading, undo).
import { paren, t } from "../core/i18n.js";
import { api } from "../core/api.js";
import { $, esc, toast } from "../core/dom.js";
import { RATING_KEYS, RATING_NAMES, sourceName, tagName, typeName, until } from "../core/labels.js";
import { settings, store } from "../core/settings.js";
import { speak } from "../speech/tts.js";
import { answerHtml } from "./card-html.js";
import { facets, loadFacets } from "./facets.js";
import { lastStats, refreshStats } from "./stats.js";

export const rv = { view: "setup", scope: store.get("scope", ""), newLimit: store.get("newLimit", 10), limit: store.get("limit", 20), queue: [], flipped: false, tally: {}, history: [], total: 0 };
export const scopeParams = (scope) => {
  const p = new URLSearchParams();
  if (scope) { const i = scope.indexOf(":"); p.set(scope.slice(0, i), scope.slice(i + 1)); }
  return p;
};
export function scopeOptions() {
  const opt = (v, label, n) => `<option value="${esc(v)}"${v === rv.scope ? " selected" : ""}>${esc(label)}${n != null ? paren(n) : ""}</option>`;
  const interviews = facets.sources.filter(([s]) => s.startsWith("interview:"));
  const interviewTotal = interviews.reduce((a, [, n]) => a + n, 0);
  return [
    opt("", t("全部卡片")),
    `<optgroup label="${t("来源")}">`,
    interviewTotal ? opt("source:interview", t("全部面试卡片"), interviewTotal) : "",
    ...(() => { const n = facets.sources.filter(([s]) => s.startsWith("study:")).reduce((a, [, c]) => a + c, 0); return n ? [opt("source:study", t("全部会话卡片"), n)] : []; })(),
    ...facets.sources.filter(([s]) => s.startsWith("deck:")).map(([s, n]) => opt("source:" + s, sourceName(s), n)),
    ...interviews.map(([s, n]) => opt("source:" + s, sourceName(s), n)),
    `</optgroup><optgroup label="${t("类型")}">`,
    ...facets.types.map(([k, n]) => opt("type:" + k, typeName(k), n)),
    `</optgroup><optgroup label="${t("标签")}">`,
    ...facets.tags.map(([k, n]) => opt("tag:" + k, tagName(k), n)),
    `</optgroup>`,
  ].join("");
}
export async function renderSetup() {
  rv.view = "setup";
  const el = $("#view-review");
  if (!facets) await loadFacets();
  const p = scopeParams(rv.scope);
  p.set("limit", 1000); p.set("new", 0);
  const due = await api("/api/due?" + p);
  const s = lastStats ?? (await refreshStats());
  const next = s?.nextDue ? t("下一张卡 {0}后到期", until(s.nextDue)) : "";
  el.innerHTML = `
    <div class="setup">
      <div class="big-stats">
        <div class="due${due.dueCount ? " has" : ""}"><b>${due.dueCount}</b><span>${t("到期复习")}</span></div>
        <div class="new"><b>${due.newCount}</b><span>${t("未学新卡")}</span></div>
        <div><b>${s?.reviewedToday ?? 0}</b><span>${t("今天已复习")}</span></div>
      </div>
      <div class="setup-fields">
        <label class="field">${t("范围")}<select id="rv-scope">${scopeOptions()}</select></label>
        <label class="field">${t("新卡")}<input type="number" id="rv-new" min="0" max="100" value="${rv.newLimit}"></label>
        <label class="field">${t("本轮上限")}<input type="number" id="rv-limit" min="1" max="200" value="${rv.limit}"></label>
      </div>
      <div class="setup-foot">
        <span class="muted" style="font-size:13px">${due.dueCount ? t("先复习到期卡，再学新卡。") : next || t("没有到期的卡，可以学几张新卡。")}</span>
        <button class="btn primary" id="rv-start">${t("开始复习")} <kbd style="margin-left:6px;background:transparent;color:inherit;border-color:currentColor;opacity:.7">Enter</kbd></button>
      </div>
    </div>
    <p class="keys"><span><kbd>Space</kbd> ${t("翻面")}</span><span><kbd>1</kbd>–<kbd>4</kbd> ${t("评分")}</span><span><kbd>R</kbd> ${t("朗读")}</span><span><kbd>E</kbd> ${t("朗读例句")}</span><span><kbd>F</kbd> ${t("注音")}</span><span><kbd>Z</kbd> ${t("撤销")}</span></p>`;
  $("#rv-scope").onchange = (e) => { rv.scope = e.target.value; store.set("scope", rv.scope); renderSetup(); };
  $("#rv-new").onchange = (e) => { rv.newLimit = Math.max(0, Number(e.target.value) || 0); store.set("newLimit", rv.newLimit); };
  $("#rv-limit").onchange = (e) => { rv.limit = Math.max(1, Number(e.target.value) || 20); store.set("limit", rv.limit); };
  $("#rv-start").onclick = startSession;
}
export async function startSession() {
  const p = scopeParams(rv.scope);
  p.set("limit", rv.limit); p.set("new", rv.newLimit);
  const data = await api("/api/due?" + p);
  if (!data.cards.length) { toast(t("这个范围里没有要复习的卡")); return; }
  Object.assign(rv, { view: "session", queue: data.cards, flipped: false, tally: { again: 0, hard: 0, good: 0, easy: 0 }, history: [], total: data.cards.length });
  renderCard();
}
export function renderCard() {
  const el = $("#view-review");
  const c = rv.queue[0];
  if (!c) return renderDone();
  const done = rv.history.length;
  const left = rv.queue.length;
  const isNew = c.srs.state === 0;
  el.innerHTML = `
    <div class="progress"><span>${t("已答 {0}", done)}</span><div class="bar"><i style="width:${(100 * done) / (done + left)}%"></i></div><span>${t("剩余 {0}", left)}</span></div>
    <article class="card">
      <div class="card-meta">
        ${isNew ? '<span class="chip new">NEW</span>' : ""}
        <span class="chip">${esc(typeName(c.type ?? "card"))}</span>
        ${(c.tags ?? []).map((tag) => `<span class="chip">${esc(tagName(tag))}</span>`).join("")}
        <span class="src">${esc(sourceName(c.source))}</span>
      </div>
      <div class="prompt">${esc(c.prompt ?? c.meaning)}</div>
      ${rv.flipped ? `<div class="answer">${answerHtml(c)}</div>`
        : `<div class="say-hint">${t("先用日语说出来（整句更好），再翻面对答案。")}</div>
           <div class="flip-row"><button class="btn primary" id="rv-flip">${t("显示答案")} <kbd style="margin-left:6px;background:transparent;color:inherit;border-color:currentColor;opacity:.7">Space</kbd></button></div>`}
    </article>
    ${rv.flipped ? `<div class="grades">${RATING_KEYS.map((r, i) => `
      <button class="grade" data-r="${r}"><b>${RATING_NAMES[r]}</b><small>${until(c.next[r])}</small><kbd>${i + 1}</kbd></button>`).join("")}</div>` : ""}
    <div class="session-foot">
      <button class="link-btn" id="rv-undo" ${rv.history.length ? "" : "disabled"}>${t("撤销上一张")}</button>
      <button class="link-btn" id="rv-quit">${t("结束本轮")}</button>
    </div>`;
  $("#rv-flip")?.addEventListener("click", flip);
  el.querySelectorAll(".grade").forEach((b) => (b.onclick = () => grade(b.dataset.r)));
  $("#rv-undo").onclick = undo;
  $("#rv-quit").onclick = renderDone;
}
export function flip() {
  if (rv.view !== "session" || rv.flipped) return;
  rv.flipped = true;
  renderCard();
  if (settings.autospeak) speak(rv.queue[0].jp);
}
export let busy = false;
export async function grade(rating) {
  if (busy || rv.view !== "session" || !rv.flipped) return;
  busy = true;
  const c = rv.queue[0];
  try {
    const { card } = await api("/api/grade", { id: c.id, rating });
    rv.queue.shift();
    // Learning steps due within 20 minutes come back later in this round (like Anki's learn-ahead).
    const requeue = new Date(card.srs.due) - Date.now() < 20 * 60000;
    if (requeue) rv.queue.push(card);
    rv.history.push({ id: c.id, rating, requeue });
    rv.tally[rating]++;
    rv.flipped = false;
    renderCard();
    refreshStats();
  } catch (e) { toast(t("评分失败：") + e.message); }
  finally { busy = false; }
}
export async function undo() {
  if (busy || !rv.history.length) return;
  busy = true;
  try {
    const { card } = await api("/api/undo", {});
    const last = rv.history.pop();
    if (last.requeue) {
      const i = rv.queue.findLastIndex((c) => c.id === last.id);
      if (i >= 0) rv.queue.splice(i, 1);
    }
    rv.tally[last.rating]--;
    rv.queue.unshift(card);
    rv.view = "session";
    rv.flipped = true;
    renderCard();
    refreshStats();
  } catch (e) { toast(t("无法撤销：") + e.message); }
  finally { busy = false; }
}
export async function renderDone() {
  rv.view = "done";
  const s = await refreshStats();
  const n = rv.history.length;
  $("#view-review").innerHTML = `
    <div class="setup done">
      <div><h2 lang="ja">お疲れさまでした</h2><div class="muted">${t("本轮答了 {0} 次{1}", n, rv.queue.length ? t("，还有 {0} 张没答", rv.queue.length) : "")}</div></div>
      <div class="tally">${RATING_KEYS.map((r) => `<div><b style="color:var(--${r})">${rv.tally[r] ?? 0}</b><span class="muted">${RATING_NAMES[r]}</span></div>`).join("")}</div>
      <div class="muted" style="font-size:13px">${s?.due ? t("还有 {0} 张到期", s.due) : s?.nextDue ? t("下一张卡 {0}后到期", until(s.nextDue)) : ""}</div>
      <div class="setup-foot" style="justify-content:center">
        <button class="btn" id="rv-undo2" ${n ? "" : "disabled"}>${t("撤销上一张")}</button>
        <button class="btn primary" id="rv-again">${t("再来一轮")}</button>
      </div>
    </div>`;
  $("#rv-again").onclick = renderSetup;
  $("#rv-undo2").onclick = undo;
}
