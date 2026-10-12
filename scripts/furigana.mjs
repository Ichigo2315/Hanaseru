#!/usr/bin/env node
// node scripts/furigana.mjs "御社を志望した理由"     → plain + ruby + reading
// node scripts/furigana.mjs --file in.md [out.md]    → replace every <jp>…</jp> with <ruby> markup
import fs from "node:fs";
import { renderJpTags, rubyToPlain, toReading, toRuby } from "./lib/furigana.mjs";

const args = process.argv.slice(2);
if (args[0] === "--file") {
  const html = await renderJpTags(fs.readFileSync(args[1], "utf8"));
  if (args[2]) fs.writeFileSync(args[2], html, "utf8");
  else process.stdout.write(html);
} else if (args.length) {
  const text = args.join(" ");
  const ruby = await toRuby(text);
  console.log(rubyToPlain(ruby));
  console.log(ruby);
  console.log(await toReading(text));
} else {
  console.error('usage: furigana.mjs "<text>" | --file in.md [out.md]');
  process.exit(1);
}
