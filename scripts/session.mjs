#!/usr/bin/env node
// Interview session clock + transcript log.
//   node scripts/session.mjs start <company-slug> [minutes] [assist|strict]
//   node scripts/session.mjs status          # elapsed / remaining / phase hint
//   node scripts/session.mjs log <<'EOF'     # append stdin to the transcript
//   node scripts/session.mjs log --file data/tmp/log.md   # same, from a UTF-8 file (PowerShell pipes mangle non-ASCII)
//   node scripts/session.mjs end
//   node scripts/session.mjs hook            # Claude Code UserPromptSubmit hook (silent when idle)
import fs from "node:fs";
import path from "node:path";
import { activeSession as active, clock } from "./lib/clock.mjs";
import { INTERVIEWS, SESSION_FILE, loadConfig, localStamp, writeJson } from "./lib/store.mjs";

function today() {
  return localStamp().slice(0, 10);
}

function describe(s) {
  const c = clock(s);
  return `面接 ${s.id}（${s.mode}）: 経過 ${c.elapsed}分 / 予定 ${s.minutes}分（残り ${c.remaining}分）｜フェーズ目安: ${c.phase}`;
}

const [cmd, ...args] = process.argv.slice(2);

switch (cmd) {
  case "start": {
    const [slug, minutesArg, modeArg] = args;
    if (!slug) throw new Error("usage: start <company-slug> [minutes] [assist|strict]");
    const cfg = loadConfig().interview ?? {};
    const minutes = Math.min(60, Math.max(30, Number(minutesArg) || cfg.defaultMinutes || 45));
    const mode = ["assist", "strict"].includes(modeArg) ? modeArg : (cfg.mode ?? "assist");
    let id = `${today()}_${slug}`;
    for (let n = 2; fs.existsSync(path.join(INTERVIEWS, id)); n++) id = `${today()}_${slug}_${n}`;
    const dir = path.join(INTERVIEWS, id);
    fs.mkdirSync(dir, { recursive: true });
    const s = { id, company: slug, minutes, mode, startedAt: new Date().toISOString(), dir };
    fs.writeFileSync(path.join(dir, "transcript.md"), `# 面接記録 ${id}\n\n- 開始: ${localStamp()}\n- 予定: ${minutes}分 / モード: ${mode}\n\n`, "utf8");
    writeJson(SESSION_FILE, s);
    console.log(JSON.stringify(s, null, 2));
    break;
  }
  case "status": {
    const s = active();
    console.log(s ? describe(s) : "進行中の面接はありません。");
    break;
  }
  case "hook": {
    const s = active();
    if (!s) break;
    // A session left open for hours is stale; don't keep nagging every prompt.
    if (clock(s).elapsed > s.minutes * 3) break;
    console.log(`[Hanaseru] ${describe(s)}`);
    break;
  }
  case "log": {
    const s = active();
    if (!s) throw new Error("no active session");
    const file = args[0] === "--file" ? args[1] : null;
    const text = fs.readFileSync(file ?? 0, "utf8").trimEnd();
    if (/\?{3,}|�/.test(text) && !/[぀-ヿ一-鿿]/.test(text)) {
      throw new Error("输入里的日语/中文变成了 ?（PowerShell 管道的编码问题）。先把内容写进 data/tmp/ 下的 UTF-8 文件，再用 --file 传入。");
    }
    fs.appendFileSync(path.join(s.dir, "transcript.md"), text + "\n\n", "utf8");
    console.log(`appended ${text.length} chars → ${path.join(s.dir, "transcript.md")}`);
    break;
  }
  case "end": {
    const s = active();
    if (!s) {
      console.log("進行中の面接はありません。");
      break;
    }
    const c = clock(s);
    fs.appendFileSync(path.join(s.dir, "transcript.md"), `---\n- 終了: ${localStamp()}（実施 ${c.elapsed}分）\n`, "utf8");
    fs.rmSync(SESSION_FILE);
    console.log(JSON.stringify({ ...s, actualMinutes: c.elapsed }, null, 2));
    break;
  }
  default:
    console.error("usage: session.mjs start|status|log|end|hook");
    process.exit(1);
}
