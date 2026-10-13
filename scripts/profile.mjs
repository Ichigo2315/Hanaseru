#!/usr/bin/env node
// What the interviewer / researcher needs to know about the user: their Japanese level and the documents to
// read (CV, entry sheets, job-search notes, target companies), merged from the settings page (data/profile/)
// and hanaseru.config.json. The workflows run this instead of reading the config file.
//   node scripts/profile.mjs          readable summary with absolute paths
//   node scripts/profile.mjs --json
import { LANGUAGES, learner, profileFiles } from "./lib/profile.mjs";

const l = learner();
const files = profileFiles();
if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ learner: l, files }, null, 2));
} else {
  const show = (label, arr) => console.log(`${label}:${arr.length ? "\n" + arr.map((f) => `  - ${f}`).join("\n") : " （没有）"}`);
  console.log(`日语水平: ${l.level || "（没有填写）"}`);
  console.log(`母语 / 讲解语言: ${LANGUAGES[l.nativeLanguage] ?? l.nativeLanguage} / ${LANGUAGES[l.explainIn] ?? l.explainIn}`);
  show("CV / 履历", files.cv);
  show("ES・応募回答", files.applications);
  show("目标公司", files.targets);
  show("求职笔记", files.notes);
  if (!files.cv.length && !files.targets.length) console.log("\n（用户还没有填资料：面试用通用问题，开场提一句可以在 设置 → 我的资料 里上传 CV、填目标公司。）");
}
