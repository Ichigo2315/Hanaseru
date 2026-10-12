#!/usr/bin/env node
// Grammar deck sourced from hanabira.org-japanese-content (CC BY 4.0), curated for interview/business speaking.
//   node scripts/import-hanabira.mjs sync      # download upstream N1/N2 into decks/hanabira/ (verbatim copy)
//   node scripts/import-hanabira.mjs status    # curation progress; curated entries whose upstream entry vanished
//   node scripts/import-hanabira.mjs import    # curated entries → cards (deck:grammar-hanabira)
//
// decks/hanabira/<level>.json   upstream data, unmodified
// decks/grammar-hanabira.json   our curation: which entries become cards, Chinese prompt/meaning, rewritten example,
//                               upstream problems found, and whether a human has proofread it ("reviewed")
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DATA, ROOT, readJson, writeJson } from "./lib/store.mjs";

const REPO = "tristcoil/hanabira.org-japanese-content";
const LEVELS = ["N1", "N2"];
const DIR = path.join(ROOT, "decks", "hanabira");
const CURATION = path.join(ROOT, "decks", "grammar-hanabira.json");
const UNREVIEWED_TAG = "未校对";

const upstreamFile = (level) => path.join(DIR, `${level}.json`);
const key = (level, title) => `${level}|${title}`;

async function getJson(url) {
  const res = await fetch(url, { headers: { "User-Agent": "hanaseru" } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

async function sync() {
  const [commit] = await getJson(`https://api.github.com/repos/${REPO}/commits?path=grammar_json&per_page=1`);
  fs.mkdirSync(DIR, { recursive: true });
  for (const level of LEVELS) {
    const file = `grammar_json/grammar_ja_${level}_full_alphabetical_0001.json`;
    const data = await getJson(`https://raw.githubusercontent.com/${REPO}/${commit.sha}/${file}`);
    const before = readJson(upstreamFile(level), []);
    writeJson(upstreamFile(level), data);
    const changed = data.filter((e) => JSON.stringify(e) !== JSON.stringify(before.find((b) => b.title === e.title)));
    console.log(`${level}: ${data.length} entries (${changed.length} new or changed)`);
  }
  writeJson(path.join(DIR, "SOURCE.json"), {
    repository: `https://github.com/${REPO}`,
    commit: commit.sha,
    fetched: new Date().toISOString().slice(0, 10),
    license: "CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)",
    attribution: "hanabira.org (https://hanabira.org)",
  });
  status();
}

function loadUpstream() {
  const map = new Map();
  for (const level of LEVELS) for (const e of readJson(upstreamFile(level), [])) map.set(key(level, e.title), e);
  return map;
}

function status() {
  const upstream = loadUpstream();
  const curated = readJson(CURATION, []);
  const missing = curated.filter((c) => !upstream.has(key(c.level, c.title)));
  const reviewed = curated.filter((c) => c.reviewed).length;
  console.log(`upstream: ${upstream.size} entries; curated as cards: ${curated.length} (reviewed ${reviewed}, unreviewed ${curated.length - reviewed})`);
  for (const c of missing) console.log(`  ! upstream entry gone or renamed: ${c.id} ${c.level} ${c.title}`);
  const issues = curated.reduce((n, c) => n + (c.source_issues?.length ?? 0), 0);
  if (issues) console.log(`upstream problems recorded: ${issues} (field source_issues)`);
}

function toCards() {
  const upstream = loadUpstream();
  const { commit } = readJson(path.join(DIR, "SOURCE.json"));
  return readJson(CURATION, []).flatMap((c) => {
    const u = upstream.get(key(c.level, c.title));
    if (!u) return [];
    const note = [c.note, c.reviewed ? "" : "（未校对）"].filter(Boolean).join(" ");
    return [{
      id: c.id,
      type: c.type ?? "grammar",
      tags: [...(c.tags ?? []), c.level, ...(c.reviewed ? [] : [UNREVIEWED_TAG])],
      jp: c.jp,
      meaning: c.meaning,
      prompt: c.prompt,
      example: c.example,
      ...(note ? { note } : {}),
      meaning_en: u.short_explanation,
      formation: u.formation,
      reviewed: Boolean(c.reviewed),
      attribution: `hanabira.org, CC BY 4.0 — https://github.com/${REPO}/blob/${commit}/grammar_json (modified)`,
    }];
  });
}

const cmd = process.argv[2];
switch (cmd) {
  case "sync":
    await sync();
    break;
  case "status":
    status();
    break;
  case "import": {
    const cards = toCards();
    const out = path.join(DATA, "grammar-hanabira.cards.json");
    writeJson(out, cards);
    process.stdout.write(
      execFileSync(process.execPath, [path.join(ROOT, "scripts", "cards.mjs"), "import", out, "--source", "deck:grammar-hanabira"], { encoding: "utf8" }),
    );
    break;
  }
  default:
    console.error("usage: import-hanabira.mjs sync|status|import");
    process.exit(1);
}
