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
import { createEmptyCard } from "ts-fsrs";
import { RATINGS, State, gradeCard, isStudy, loadCards as load, matches, saveCards as save, selectDue, statsBySource } from "./lib/cards.mjs";
import { rubyToPlain, stripOverrides, toReading, toRuby } from "./lib/furigana.mjs";
import { DATA, readJson } from "./lib/store.mjs";

function parseArgs(argv) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) opt[argv[i].slice(2)] = argv[++i];
    else pos.push(argv[i]);
  }
  return { pos, opt };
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
  const pool = load().filter((c) => matches(c, opt));
  const { reviews, newCount, picked } = selectDue(pool, { limit: Number(opt.limit ?? 20), newLimit: Number(opt.new ?? 10) });
  console.log(`due reviews: ${reviews.length}, new available: ${newCount}, showing: ${picked.length}\n`);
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
    if (!card || !RATINGS[name] || !isStudy(card)) {
      console.error(`skip ${pair}: ${!card ? "unknown id" : !isStudy(card) ? "browse-only card" : "rating must be again|hard|good|easy"}`);
      continue;
    }
    gradeCard(card, name, now);
    console.log(`${id} ${name} → next ${new Date(card.srs.due).toLocaleString()}`);
  }
  save(cards);
}

function stats() {
  console.table(statsBySource(load()));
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
