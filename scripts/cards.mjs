#!/usr/bin/env node
// Knowledge cards with FSRS scheduling.
//   node scripts/cards.mjs add <cards.json> [--source interview:<id>]   # upsert, auto furigana
//   node scripts/cards.mjs import decks/business-ja.json                # built-in deck (same as add)
//   node scripts/cards.mjs due [--limit 20] [--new 10] [--tag t] [--source prefix]
//   node scripts/cards.mjs grade <id>=again|hard|good|easy ...
//   node scripts/cards.mjs stats
//   node scripts/cards.mjs render --source <source>                     # markdown with <ruby>
//   node scripts/cards.mjs export-anki [out.tsv]
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Rating, State, TypeConvert, createEmptyCard, fsrs } from "ts-fsrs";
import { rubyToPlain, stripOverrides, toReading, toRuby } from "./lib/furigana.mjs";
import { CARDS_FILE, DATA, readJson, writeJson } from "./lib/store.mjs";

const scheduler = fsrs({ enable_fuzz: true });
const RATINGS = { again: Rating.Again, hard: Rating.Hard, good: Rating.Good, easy: Rating.Easy };

function parseArgs(argv) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) opt[argv[i].slice(2)] = argv[++i];
    else pos.push(argv[i]);
  }
  return { pos, opt };
}

const load = () => readJson(CARDS_FILE, []);
const save = (cards) => writeJson(CARDS_FILE, cards);
const srsOf = (card) => TypeConvert.card(card.srs);

function matches(card, opt) {
  if (opt.tag && !(card.tags ?? []).includes(opt.tag)) return false;
  if (opt.source && !card.source.startsWith(opt.source)) return false;
  return true;
}

async function prepare(item, source) {
  const jp = item.jp.trim();
  const card = { ...item, jp, source: item.source ?? source ?? "manual" };
  card.id ??= "c-" + crypto.createHash("sha1").update(`${card.source}|${stripOverrides(jp)}`).digest("hex").slice(0, 8);
  card.ruby = await toRuby(jp);
  card.reading = await toReading(jp);
  if (card.example?.jp) card.example = { ...card.example, ruby: await toRuby(card.example.jp) };
  return card;
}

async function add(file, source) {
  const items = readJson(file);
  const cards = load();
  const byId = new Map(cards.map((c) => [c.id, c]));
  let created = 0;
  for (const item of items) {
    const card = await prepare(item, source);
    const old = byId.get(card.id);
    // Keep review history when a card is re-imported with edited content.
    card.srs = old?.srs ?? createEmptyCard(new Date());
    card.created = old?.created ?? new Date().toISOString();
    if (!old) created++;
    byId.set(card.id, card);
    console.log(`${card.id}  ${rubyToPlain(card.ruby)}   [${card.reading}]`);
    if (card.example?.ruby) console.log(`          例: ${rubyToPlain(card.example.ruby)}`);
  }
  save([...byId.values()]);
  console.log(`\n${items.length} cards processed (${created} new, ${items.length - created} updated). Total: ${byId.size}`);
  console.log("Check the readings above; fix wrong ones with {漢字|よみ} in the source JSON and run add again.");
}

function due(opt) {
  const now = new Date();
  const limit = Number(opt.limit ?? 20);
  const newLimit = Number(opt.new ?? 10);
  const pool = load().filter((c) => matches(c, opt));
  const reviews = pool
    .filter((c) => c.srs.state !== State.New && new Date(c.srs.due) <= now)
    .sort((a, b) => new Date(a.srs.due) - new Date(b.srs.due));
  const fresh = pool.filter((c) => c.srs.state === State.New).slice(0, newLimit);
  const picked = [...reviews, ...fresh].slice(0, limit);
  console.log(`due reviews: ${reviews.length}, new available: ${pool.filter((c) => c.srs.state === State.New).length}, showing: ${picked.length}\n`);
  for (const c of picked) {
    console.log(`## ${c.id}  [${c.type ?? "card"}${c.srs.state === State.New ? ", NEW" : ""}]`);
    console.log(`提示: ${c.prompt ?? c.meaning}`);
    console.log(`答案: ${rubyToPlain(c.ruby)}`);
    console.log(`意思: ${c.meaning}`);
    if (c.example) console.log(`例句: ${rubyToPlain(c.example.ruby ?? c.example.jp)} / ${c.example.zh ?? ""}`);
    if (c.note) console.log(`说明: ${c.note}`);
    if (c.mistake) console.log(`原话: ${c.mistake}`);
    console.log();
  }
}

function grade(pairs) {
  const cards = load();
  const byId = new Map(cards.map((c) => [c.id, c]));
  const now = new Date();
  for (const pair of pairs) {
    const [id, name] = pair.split("=");
    const card = byId.get(id);
    const rating = RATINGS[name];
    if (!card || !rating) {
      console.error(`skip ${pair}: ${card ? "rating must be again|hard|good|easy" : "unknown id"}`);
      continue;
    }
    card.srs = scheduler.next(srsOf(card), now, rating).card;
    console.log(`${id} ${name} → next ${new Date(card.srs.due).toLocaleString()}`);
  }
  save(cards);
}

function stats() {
  const cards = load();
  const now = new Date();
  const bySource = {};
  for (const c of cards) {
    const key = c.source.split(":")[0];
    bySource[key] ??= { total: 0, new: 0, learning: 0, review: 0, due: 0 };
    const s = bySource[key];
    s.total++;
    if (c.srs.state === State.New) s.new++;
    else if (c.srs.state === State.Review) s.review++;
    else s.learning++;
    if (c.srs.state !== State.New && new Date(c.srs.due) <= now) s.due++;
  }
  console.table(bySource);
}

function render(opt) {
  const cards = load().filter((c) => matches(c, opt));
  const lines = [];
  cards.forEach((c, i) => {
    lines.push(`### ${i + 1}. ${c.ruby}　<small>${c.type ?? ""}</small>`, "");
    lines.push(`- 意思：${c.meaning}`);
    if (c.example) lines.push(`- 例句：${c.example.ruby ?? c.example.jp}`, `  - ${c.example.zh ?? ""}`);
    if (c.note) lines.push(`- 说明：${c.note}`);
    if (c.mistake) lines.push(`- 你的原话：${c.mistake}`);
    lines.push("");
  });
  process.stdout.write(lines.join("\n"));
}

function exportAnki(out) {
  const field = (s) => (s ?? "").replace(/[\t\r\n]+/g, " ");
  const rows = load().map((c) => {
    const front = `${field(c.prompt ?? c.meaning)}`;
    const back = [
      `<div style="font-size:1.4em">${c.ruby}</div>`,
      c.reading,
      c.meaning,
      c.example ? `<hr>${c.example.ruby ?? c.example.jp}<br><small>${field(c.example.zh)}</small>` : "",
      c.note ? `<br><small>${field(c.note)}</small>` : "",
    ].filter(Boolean).join("<br>");
    const tags = ["hanaseru", `hanaseru::${c.source.replace(/:/g, "::")}`, ...(c.tags ?? [])].map((t) => t.replace(/\s+/g, "_"));
    return [c.id, front, field(back), tags.join(" ")].join("\t");
  });
  const file = out ?? path.join(DATA, "hanaseru-anki.tsv");
  fs.writeFileSync(file, ["#separator:tab", "#html:true", "#guid column:1", "#tags column:4", ...rows].join("\n") + "\n", "utf8");
  console.log(`exported ${rows.length} cards → ${file}\nAnki: 文件 → 导入，笔记类型选「问答题(Basic)」，字段 2→正面、3→背面。`);
}

const [cmd, ...rest] = process.argv.slice(2);
const { pos, opt } = parseArgs(rest);
switch (cmd) {
  case "add":
  case "import":
    await add(pos[0], opt.source);
    break;
  case "due":
    due(opt);
    break;
  case "grade":
    grade(pos);
    break;
  case "stats":
    stats();
    break;
  case "render":
    render(opt);
    break;
  case "export-anki":
    exportAnki(pos[0]);
    break;
  default:
    console.error("usage: cards.mjs add|import|due|grade|stats|render|export-anki");
    process.exit(1);
}
