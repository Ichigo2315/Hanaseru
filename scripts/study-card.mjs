#!/usr/bin/env node
// Free-study cards: the AI explains something the user asked about, then saves it as cards here.
// Every card is validated (must have a Chinese prompt, meaning and at least one example sentence) and checked
// against the whole card library so the same word is not added twice.
//   node scripts/study-card.mjs <<'EOF'
//   [{ "type": "vocab", "jp": "かなり", "meaning": "…", "prompt": "…", "example": { "jp": "…", "zh": "…" }, "note": "…" }]
//   EOF
//   node scripts/study-card.mjs --force <<'EOF' …   # add even if the same Japanese already exists
//   node scripts/study-card.mjs --file data/tmp/cards.json  # read a UTF-8 file instead of stdin (use this from
//                                                           # PowerShell: its pipes turn Japanese into "?")
// Last line of output: HANASERU_CARDS ["id", …] (the web UI shows those cards in the chat).
import fs from "node:fs";
import { loadCards, plainJp, upsertCards } from "./lib/cards.mjs";
import { rubyToPlain } from "./lib/furigana.mjs";
import { localStamp } from "./lib/store.mjs";

const TYPES = ["vocab", "expression", "grammar", "keigo"];
const force = process.argv.includes("--force");
const fileArg = process.argv.indexOf("--file");
const input = fileArg > 0 ? process.argv[fileArg + 1] : 0;

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

let items;
try {
  const parsed = JSON.parse(fs.readFileSync(input, "utf8"));
  items = Array.isArray(parsed) ? parsed : [parsed];
} catch (e) {
  fail(`输入不是合法的 JSON：${e.message}`);
}

const problems = [];
// PowerShell 5.1 pipes non-ASCII as "?": refuse instead of saving garbage.
if (items.some((c) => /\?{2,}|�/.test(`${c?.jp ?? ""}${c?.example?.jp ?? ""}`))) {
  fail("日语变成了 ?，这是 PowerShell 管道的编码问题，没有写入。请先用文件写入工具把 JSON 写进 data/tmp/study-cards.json（UTF-8），再运行 node scripts/study-card.mjs --file data/tmp/study-cards.json");
}
items.forEach((c, i) => {
  const where = `第 ${i + 1} 张（${c?.jp ?? "?"}）`;
  if (!c || typeof c !== "object") return problems.push(`${where}：不是对象`);
  if (!TYPES.includes(c.type)) problems.push(`${where}：type 必须是 ${TYPES.join(" | ")}`);
  for (const k of ["jp", "meaning", "prompt"]) if (!String(c[k] ?? "").trim()) problems.push(`${where}：缺少 ${k}`);
  if (!String(c.example?.jp ?? "").trim() || !String(c.example?.zh ?? "").trim()) problems.push(`${where}：必须有例句 example.jp 和中文翻译 example.zh`);
  else if (!plainJp(c.example.jp).includes(plainJp(c.jp).replace(/^〜|〜$/g, "").split("〜")[0].slice(0, 2))) {
    // Not fatal: conjugated forms (かなり → かなりの) or patterns may legitimately differ.
    console.log(`提醒：${where} 的例句里好像没有出现这个词，确认一下例句是否真的在用它。`);
  }
});
if (problems.length) fail("没有写入任何卡片：\n" + problems.join("\n"));

const existing = loadCards();
const fresh = [];
for (const c of items) {
  const dup = existing.find((e) => plainJp(e.jp) === plainJp(c.jp));
  if (dup && !force) console.log(`已存在，跳过：${plainJp(c.jp)} → ${dup.id}（${dup.source}）。确实要另加一张就用 --force。`);
  else fresh.push({ ...c, tags: [...new Set(["study", ...(c.tags ?? [])])] });
}

const source = `study:${localStamp().slice(0, 10)}`;
const results = fresh.length ? await upsertCards(fresh, source) : [];
for (const { card, created } of results) {
  console.log(`${created ? "新增" : "更新"} ${card.id}  ${rubyToPlain(card.ruby)}  [${card.reading}]`);
  console.log(`        例: ${rubyToPlain(card.example.ruby)}`);
}
console.log("读音如果不对，用 {漢字|よみ} 改 jp/example.jp 后重新运行（同一天同一个词会覆盖原卡）。");
console.log("HANASERU_CARDS " + JSON.stringify(results.map((r) => r.card.id)));
