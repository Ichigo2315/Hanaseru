// Card storage, filtering and FSRS scheduling shared by the CLI (cards.mjs) and the web server (web.mjs).
import crypto from "node:crypto";
import { Rating, State, TypeConvert, createEmptyCard, fsrs } from "ts-fsrs";
import { stripOverrides, toReading, toRuby } from "./furigana.mjs";
import { CARDS_FILE, readJson, writeJson } from "./store.mjs";

export { State };

const scheduler = fsrs({ enable_fuzz: true });
export const RATINGS = { again: Rating.Again, hard: Rating.Hard, good: Rating.Good, easy: Rating.Easy };

export const loadCards = () => readJson(CARDS_FILE, []);
export const saveCards = (cards) => writeJson(CARDS_FILE, cards);

const OVERRIDE = /\{([^|{}]+)\|[^{}]+\}/g;

/** Card with id, furigana and reading filled in (id derives from source + Japanese when not given). */
export async function prepareCard(item, source) {
  const jp = item.jp.trim();
  const card = { ...item, jp, source: item.source ?? source ?? "manual" };
  card.id ??= "c-" + crypto.createHash("sha1").update(`${card.source}|${stripOverrides(jp)}`).digest("hex").slice(0, 8);
  card.ruby = await toRuby(jp);
  card.reading = await toReading(jp);
  if (card.example?.jp) card.example = { ...card.example, ruby: await toRuby(card.example.jp) };
  return card;
}

/** Add or update cards (matched by id), keeping the review history of existing ones. Returns [{ card, created }]. */
export async function upsertCards(items, source) {
  const cards = loadCards();
  const byId = new Map(cards.map((c) => [c.id, c]));
  const out = [];
  for (const item of items) {
    const card = await prepareCard(item, source);
    const old = byId.get(card.id);
    card.srs = old?.srs ?? createEmptyCard(new Date());
    card.created = old?.created ?? new Date().toISOString();
    byId.set(card.id, card);
    out.push({ card, created: !old });
  }
  saveCards([...byId.values()]);
  return out;
}

/** Delete a card by id. Returns the removed card, or null. */
export function removeCard(id) {
  const cards = loadCards();
  const i = cards.findIndex((c) => c.id === id);
  if (i < 0) return null;
  const [card] = cards.splice(i, 1);
  saveCards(cards);
  return card;
}

/** Japanese without override markup, for comparing cards across decks. */
export const plainJp = (s) => stripOverrides(String(s ?? "")).trim();

/** Text a search query is matched against (overrides stripped, lowercased). */
function haystack(c) {
  return [c.jp.replace(OVERRIDE, "$1"), c.reading, c.meaning, c.prompt, c.note, c.mistake, c.example?.jp, c.example?.zh, ...(c.tags ?? [])]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
}

/** Filter: tag (exact), source (prefix, e.g. "interview" or "deck:business-ja"), type (exact), q (substring). */
export function matches(card, opt = {}) {
  if (opt.tag && !(card.tags ?? []).includes(opt.tag)) return false;
  if (opt.source && !card.source.startsWith(opt.source)) return false;
  if (opt.type && (card.type ?? "card") !== opt.type) return false;
  if (opt.q && !haystack(card).includes(String(opt.q).trim().toLowerCase())) return false;
  return true;
}

/** Cards marked `browseOnly: true` (or without a schedule) can be browsed but never enter review. */
export const isStudy = (card) => !card.browseOnly && Boolean(card.srs);
export const isNew = (card) => isStudy(card) && card.srs.state === State.New;
export const isDue = (card, now = new Date()) => isStudy(card) && !isNew(card) && new Date(card.srs.due) <= now;

/** Due reviews (oldest first) followed by new cards, capped at `limit`. */
export function selectDue(cards, { limit = 20, newLimit = 10, now = new Date() } = {}) {
  const reviews = cards.filter((c) => isDue(c, now)).sort((a, b) => new Date(a.srs.due) - new Date(b.srs.due));
  const allNew = cards.filter(isNew);
  const picked = [...reviews, ...allNew.slice(0, newLimit)].slice(0, limit);
  return { reviews, newCount: allNew.length, picked };
}

/** Apply a rating ("again" | "hard" | "good" | "easy") to a card in place. Returns the card. */
export function gradeCard(card, name, now = new Date()) {
  const rating = RATINGS[name];
  if (!rating) throw new Error("rating must be again|hard|good|easy");
  if (!isStudy(card)) throw new Error(`${card.id} is browse-only`);
  card.srs = scheduler.next(TypeConvert.card(card.srs), now, rating).card;
  return card;
}

/** Next due date for each rating, without changing the card. */
export function previewGrades(card, now = new Date()) {
  const out = {};
  for (const [name, rating] of Object.entries(RATINGS)) out[name] = scheduler.next(TypeConvert.card(card.srs), now, rating).card.due;
  return out;
}

/** Counts per source kind ("deck", "interview", …). */
export function statsBySource(cards, now = new Date()) {
  const bySource = {};
  for (const c of cards.filter(isStudy)) {
    const key = c.source.split(":")[0];
    bySource[key] ??= { total: 0, new: 0, learning: 0, review: 0, due: 0 };
    const s = bySource[key];
    s.total++;
    if (c.srs.state === State.New) s.new++;
    else if (c.srs.state === State.Review) s.review++;
    else s.learning++;
    if (isDue(c, now)) s.due++;
  }
  return bySource;
}
