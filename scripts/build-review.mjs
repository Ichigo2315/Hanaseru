#!/usr/bin/env node
// node scripts/build-review.mjs <interview-id>
// review.src.md (written by the AI, Japanese wrapped in <jp>…</jp>, cards placeholder <!-- cards -->)
//   → review.md with furigana and the interview's cards rendered in.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { renderJpTags } from "./lib/furigana.mjs";
import { INTERVIEWS, ROOT } from "./lib/store.mjs";

const id = process.argv[2];
if (!id) {
  console.error("usage: build-review.mjs <interview-id>");
  process.exit(1);
}
const dir = path.join(INTERVIEWS, id);
let md = await renderJpTags(fs.readFileSync(path.join(dir, "review.src.md"), "utf8"));
const cards = execFileSync(process.execPath, [path.join(ROOT, "scripts", "cards.mjs"), "render", "--source", `interview:${id}`], { encoding: "utf8" });
md = md.includes("<!-- cards -->") ? md.replace("<!-- cards -->", cards) : `${md}\n\n## 知识点\n\n${cards}`;
fs.writeFileSync(path.join(dir, "review.md"), md, "utf8");
console.log(`→ ${path.join(dir, "review.md")}`);
