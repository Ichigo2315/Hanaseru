#!/usr/bin/env node
// The UI strings to translate (web/js/i18n/ja.js, en.js), keyed by their Chinese source:
//   - every t("…") in web/js (first argument)
//   - text and title / placeholder / aria-label / alt of the static markup in web/index.html
//   - messages the server sends to the page (errors, statuses, labels), shown through tm()
// Usage (dev tool, needs the acorn dev dependency):
//   node scripts/i18n-extract.mjs            keys missing in ja.js or en.js
//   node scripts/i18n-extract.mjs --all      every key
//   node scripts/i18n-extract.mjs --unused   dictionary entries no longer used
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as acorn from "acorn";
import * as walk from "acorn-walk";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEB = path.join(ROOT, "web");
const HAN = /[一-鿿]/;
const KANA = /[぀-ヿ]/;
const CHINESE = /[你们这个说时现实际问题记议验种为对过进应该样边从发经关习见觉读写话语认识请谢让给还没吗呢吧么哪啊呀很也里后那击设置录识别显删载装开读试题选择换键]/;
const isUiText = (s) => HAN.test(s) && !(KANA.test(s) && !CHINESE.test(s));
const norm = (s) => s.replace(/\s+/g, " ").trim();

const keys = new Map(); // key → where
const add = (k, where) => { k = norm(k); if (k && isUiText(k) && !keys.has(k)) keys.set(k, where); };

// ---------- t("…") in the page's modules ----------
const jsDir = path.join(WEB, "js");
for (const f of fs.readdirSync(jsDir, { recursive: true })) {
  if (!f.endsWith(".js") || /^i18n[\\/]/.test(f)) continue;
  const src = fs.readFileSync(path.join(jsDir, f), "utf8");
  walk.simple(acorn.parse(src, { ecmaVersion: "latest", sourceType: "module" }), {
    CallExpression(n) {
      if (n.callee.type === "Identifier" && n.callee.name === "t" && n.arguments[0]?.type === "Literal") {
        // Keys are compared as written, while this list normalizes whitespace: a line break would never match.
        if (/\n/.test(n.arguments[0].value)) console.error(`warning: line break in t() key (js/${f}): ${n.arguments[0].value.slice(0, 40)}`);
        add(n.arguments[0].value, "js/" + f);
      }
    },
  });
}

// ---------- static markup ----------
const html = fs.readFileSync(path.join(WEB, "index.html"), "utf8").replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "").replace(/<!--[\s\S]*?-->/g, "");
for (const seg of html.split(/<[^>]*>/)) add(seg.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"), "index.html");
for (const m of html.matchAll(/\b(?:title|placeholder|aria-label|alt|data-preset)="([^"]*)"/g)) add(m[1], "index.html");
const title = html.match(/<title>([^<]*)<\/title>/)?.[1];
if (title) add(title, "index.html");

// ---------- server messages ----------
// String literals and the static part of template literals in the server code, minus what is meant for the AI.
const SERVER = ["scripts/web.mjs", ...fs.readdirSync(path.join(ROOT, "scripts/lib")).filter((f) => f.endsWith(".mjs")).map((f) => "scripts/lib/" + f)];
const AI_TEXT = new Set(["WEB_NOTE", "CODEX_NOTE", "PROMPTS", "INSTRUCTIONS", "TTS_SAMPLE"]);
for (const f of SERVER) {
  const src = fs.readFileSync(path.join(ROOT, f), "utf8");
  const ast = acorn.parse(src, { ecmaVersion: "latest", sourceType: "module" });
  walk.fullAncestor(ast, (n, _s, anc) => {
    if (anc.some((a) => a.type === "VariableDeclarator" && AI_TEXT.has(a.id?.name))) return;
    if (anc.some((a) => a.type === "CallExpression" && a.callee.type === "MemberExpression" && a.callee.object.name === "console")) return;
    let text = null;
    if (n.type === "Literal" && typeof n.value === "string") text = n.value;
    else if (n.type === "TemplateLiteral") {
      // "前缀：${detail}" → the prefix is translated by tm(); other templates aren't matched as a whole.
      const q = n.quasis[0].value.cooked;
      if (n.expressions.length && q.includes("：")) text = q.slice(0, q.indexOf("："));
      else if (!n.expressions.length) text = q;
    }
    if (!text) return;
    // "前缀：" literals concatenated with a detail
    if (text.endsWith("：")) text = text.slice(0, -1);
    if (text.length < 120 && !text.includes("\n")) add(text, f);
  });
}

const all = [...keys.keys()].sort();
const load = async (l) => (await import(pathToFileURL(path.join(jsDir, "i18n", l + ".js")).href)).default;
const dicts = { ja: await load("ja"), en: await load("en") };

if (process.argv.includes("--all")) console.log(all.join("\n"));
else if (process.argv.includes("--unused")) {
  for (const l of ["ja", "en"]) for (const k of Object.keys(dicts[l])) if (!keys.has(k)) console.log(`${l}: ${k}`);
} else {
  const missing = all.filter((k) => !(k in dicts.ja) || !(k in dicts.en));
  if (process.argv.includes("--json")) console.log(JSON.stringify(missing, null, 1));
  else {
    for (const k of missing) console.log(`${keys.get(k).padEnd(28)} ${k}`);
    console.error(`\n${missing.length} missing of ${all.length} keys`);
  }
}
