// DOM helpers: $, HTML escaping, the toast, shared icons.
export const $ = (s, el = document) => el.querySelector(s);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// Escape, then let back the few tags our own scripts generate (ruby annotations, <small>, <br>…).
export const ALLOWED = /&lt;(\/?)(ruby|rt|rp|small|br|strong|b|em|sub|sup)\s*\/?&gt;/g;
export const safeHtml = (s) => esc(s).replace(ALLOWED, "<$1$2>").replace(/&lt;span lang=&quot;ja&quot;&gt;/g, '<span lang="ja">').replace(/&lt;\/span&gt;/g, "</span>");
export const SPEAKER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/></svg>';
export function toast(msg) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  document.body.append(el);
  setTimeout(() => el.remove(), 2200);
}
