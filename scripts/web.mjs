#!/usr/bin/env node
// Local web UI for studying cards and reading reviews. Zero dependencies beyond the card scheduler; no LLM calls.
//   node scripts/web.mjs [--port 5173]          → http://localhost:5173 (bound to 127.0.0.1 only)
//
// API (JSON):
//   GET  /api/health
//   GET  /api/stats
//   GET  /api/cards?source=&tag=&type=&q=      all matching cards + filter facets
//   GET  /api/due?source=&tag=&type=&limit=20&new=10
//   POST /api/grade   { id, rating }           rating: again|hard|good|easy → writes data/cards.json
//   POST /api/undo                              revert the last grade made through this server
//   GET  /api/interviews
//   GET  /api/interviews/<id>/review            { markdown } of review.md
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { RATINGS, gradeCard, isDue, isNew, loadCards, matches, previewGrades, saveCards, selectDue, statsBySource } from "./lib/cards.mjs";
import { INTERVIEWS, ROOT } from "./lib/store.mjs";

const args = process.argv.slice(2);
const PORT = Number((args.includes("--port") && args[args.indexOf("--port") + 1]) || process.env.PORT || 5173);
const HOST = "127.0.0.1";
const INDEX = path.join(ROOT, "web", "index.html");
const ICON = path.join(ROOT, "assets", "hanaseru.ico");

const undoStack = []; // [{ id, srs }] — previous scheduling state, newest last
const withPreview = (c, now) => ({ ...c, next: previewGrades(c, now) });
const filterOpt = (q) => ({ source: q.get("source"), tag: q.get("tag"), type: q.get("type"), q: q.get("q") });

function stats() {
  const cards = loadCards();
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const nextDue = cards.filter((c) => !isNew(c) && !isDue(c, now)).map((c) => c.srs.due).sort()[0] ?? null;
  return {
    total: cards.length,
    due: cards.filter((c) => isDue(c, now)).length,
    new: cards.filter(isNew).length,
    reviewedToday: cards.filter((c) => c.srs.last_review && new Date(c.srs.last_review) >= today).length,
    nextDue,
    bySource: statsBySource(cards, now),
  };
}

function facets(cards) {
  const count = (keys) => Object.entries(keys.reduce((m, k) => ((m[k] = (m[k] ?? 0) + 1), m), {})).sort((a, b) => a[0].localeCompare(b[0]));
  return {
    sources: count(cards.map((c) => c.source)),
    tags: count(cards.flatMap((c) => c.tags ?? [])),
    types: count(cards.map((c) => c.type ?? "card")),
  };
}

function interviews() {
  if (!fs.existsSync(INTERVIEWS)) return [];
  const cards = loadCards();
  return fs
    .readdirSync(INTERVIEWS, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map(({ name: id }) => {
      const dir = path.join(INTERVIEWS, id);
      const review = path.join(dir, "review.md");
      const hasReview = fs.existsSync(review);
      const title = hasReview ? (fs.readFileSync(review, "utf8").match(/^#\s+(.+)$/m)?.[1] ?? id) : id;
      return { id, title, hasReview, cards: cards.filter((c) => c.source === `interview:${id}`).length };
    })
    .sort((a, b) => b.id.localeCompare(a.id));
}

function readReview(id) {
  if (!/^[\w.-]+$/.test(id) || id.startsWith(".")) return null;
  const file = path.join(INTERVIEWS, id, "review.md");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
}

function grade({ id, rating }) {
  const cards = loadCards();
  const card = cards.find((c) => c.id === id);
  if (!card) throw Object.assign(new Error(`unknown card: ${id}`), { status: 404 });
  if (!RATINGS[rating]) throw Object.assign(new Error("rating must be again|hard|good|easy"), { status: 400 });
  const prev = card.srs;
  gradeCard(card, rating);
  saveCards(cards);
  undoStack.push({ id, srs: prev });
  if (undoStack.length > 50) undoStack.shift();
  return { card: withPreview(card, new Date()), canUndo: true };
}

function undo() {
  const last = undoStack.pop();
  if (!last) throw Object.assign(new Error("nothing to undo"), { status: 409 });
  const cards = loadCards();
  const card = cards.find((c) => c.id === last.id);
  if (!card) throw Object.assign(new Error(`unknown card: ${last.id}`), { status: 404 });
  card.srs = last.srs;
  saveCards(cards);
  return { card: withPreview(card, new Date()), canUndo: undoStack.length > 0 };
}

async function readBody(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1e5) throw Object.assign(new Error("body too large"), { status: 413 });
  }
  return raw ? JSON.parse(raw) : {};
}

async function route(req, url) {
  const q = url.searchParams;
  const p = url.pathname;
  if (req.method === "GET") {
    if (p === "/api/health") return { app: "hanaseru" };
    if (p === "/api/stats") return stats();
    if (p === "/api/cards") {
      const cards = loadCards();
      return { cards: cards.filter((c) => matches(c, filterOpt(q))), facets: facets(cards) };
    }
    if (p === "/api/due") {
      const now = new Date();
      const pool = loadCards().filter((c) => matches(c, filterOpt(q)));
      const { reviews, newCount, picked } = selectDue(pool, { limit: Number(q.get("limit") ?? 20), newLimit: Number(q.get("new") ?? 10), now });
      return { dueCount: reviews.length, newCount, cards: picked.map((c) => withPreview(c, now)) };
    }
    if (p === "/api/interviews") return interviews();
    const m = p.match(/^\/api\/interviews\/([^/]+)\/review$/);
    if (m) {
      const markdown = readReview(decodeURIComponent(m[1]));
      if (markdown === null) throw Object.assign(new Error("review.md not found"), { status: 404 });
      return { markdown };
    }
  }
  if (req.method === "POST") {
    // Only same-origin pages may write (blocks other sites from posting to localhost).
    const origin = req.headers.origin;
    if (origin && origin !== `http://${req.headers.host}`) throw Object.assign(new Error("forbidden origin"), { status: 403 });
    if (p === "/api/grade") return grade(await readBody(req));
    if (p === "/api/undo") return undo();
  }
  throw Object.assign(new Error("not found"), { status: 404 });
}

function sendFile(res, file, type) {
  fs.readFile(file, (err, buf) => {
    if (err) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" }).end(buf);
  });
}

const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

const server = http.createServer(async (req, res) => {
  // Reject other host names (DNS rebinding): the cards and reviews are personal data.
  if (!ALLOWED_HOSTS.has(req.headers.host)) return res.writeHead(421).end();
  const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);
  if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) return sendFile(res, INDEX, "text/html; charset=utf-8");
  if (req.method === "GET" && url.pathname === "/favicon.ico") return sendFile(res, ICON, "image/x-icon");
  try {
    const body = await route(req, url);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }).end(JSON.stringify(body));
  } catch (e) {
    const status = e.status ?? (e instanceof SyntaxError ? 400 : 500);
    if (status === 500) console.error(e);
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify({ error: e.message }));
  }
});

server.on("error", (e) => {
  if (e.code === "EADDRINUSE") console.error(`port ${PORT} is already in use — Hanaseru may already be running at http://localhost:${PORT}`);
  else console.error(e);
  process.exit(1);
});

process.title = "Hanaseru Web";
server.listen(PORT, HOST, () => console.log(`Hanaseru → http://localhost:${PORT}  (Ctrl+C to stop)`));
