// Card storage, filtering and FSRS scheduling shared by the CLI (cards.mjs) and the web server (web.mjs).
import { Rating, State, TypeConvert, fsrs } from "ts-fsrs";
import { CARDS_FILE, readJson, writeJson } from "./store.mjs";

export { State };

const scheduler = fsrs({ enable_fuzz: true });
export const RATINGS = { again: Rating.Again, hard: Rating.Hard, good: Rating.Good, easy: Rating.Easy };

export const loadCards = () => readJson(CARDS_FILE, []);
export const saveCards = (cards) => writeJson(CARDS_FILE, cards);

const OVERRIDE = /\{([^|{}]+)\|[^{}]+\}/g;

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
