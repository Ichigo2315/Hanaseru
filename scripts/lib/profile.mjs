// The user's profile for interviews: their Japanese level and the documents the interviewer reads (CV,
// entry sheets / 応募回答, job-search notes, target companies). Managed on the settings page and kept in
// data/profile/ (gitignored); hanaseru.config.json "learner" / "profile" (paths outside the repo) still work
// and are merged in. Agents get the merged result from `node scripts/profile.mjs`.
//   data/profile/profile.json      { learner: { level, nativeLanguage } }
//   data/profile/targets.json      [{ company, role, note }] → also written as targets.md (a table) for the agents
//   data/profile/<kind>/<file>     uploaded documents; Word files get a .txt copy with their text
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { DATA, loadConfig, readJson, writeJson } from "./store.mjs";

export const PROFILE_DIR = path.join(DATA, "profile");
const PROFILE_FILE = path.join(PROFILE_DIR, "profile.json");
const TARGETS_FILE = path.join(PROFILE_DIR, "targets.json");
const TARGETS_MD = path.join(PROFILE_DIR, "targets.md");
export const KINDS = { cv: "履历 / CV", applications: "ES / 应募回答", notes: "求职笔记" };
export const MAX_UPLOAD = 10 * 1024 * 1024;
const TEXT_EXT = /\.(md|txt|markdown)$/i;
const OK_EXT = /\.(md|txt|markdown|pdf|docx)$/i;
export const LANGUAGES = { "zh-CN": "简体中文", "zh-TW": "繁體中文", en: "English", ko: "한국어" };

const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

// ---------- files from hanaseru.config.json (paths or simple * globs) ----------
function expand(pattern) {
  if (!pattern || typeof pattern !== "string") return [];
  if (!pattern.includes("*")) return fs.existsSync(pattern) ? [path.resolve(pattern)] : [];
  const dir = path.dirname(pattern);
  const re = new RegExp("^" + path.basename(pattern).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$", "i");
  try { return fs.readdirSync(dir).filter((f) => re.test(f)).map((f) => path.resolve(dir, f)); } catch { return []; }
}
const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).flatMap(expand);

// ---------- uploaded files ----------
const kindDir = (kind) => {
  if (!KINDS[kind]) throw bad("资料类型不对");
  return path.join(PROFILE_DIR, kind);
};
function uploaded(kind) {
  const dir = kindDir(kind);
  if (!fs.existsSync(dir)) return [];
  // (a Word file's .docx.txt is its extracted text, listed with it)
  return fs.readdirSync(dir).filter((f) => OK_EXT.test(f) && !f.startsWith(".") && !/\.docx\.txt$/i.test(f)).sort().map((name) => {
    const file = path.join(dir, name);
    const text = /\.docx$/i.test(name) ? file + ".txt" : null;
    return { name, file, size: fs.statSync(file).size, text: text && fs.existsSync(text) ? text : null };
  });
}
/** The file an agent should read for an upload: the extracted text of a Word file, else the file itself. */
const readable = (u) => u.text ?? u.file;

function safeName(name) {
  const base = path.basename(String(name ?? "")).replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").trim();
  if (!base || base.startsWith(".") || !OK_EXT.test(base)) throw bad("只支持 .md / .txt / .pdf / .docx 文件");
  return base.slice(-120);
}

export function saveUpload(kind, name, buf) {
  const dir = kindDir(kind);
  name = safeName(name);
  if (!buf.length) throw bad("文件是空的");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, buf);
  if (/\.docx$/i.test(name)) {
    try { fs.writeFileSync(file + ".txt", docxText(buf), "utf8"); }
    catch (e) { fs.rmSync(file, { force: true }); throw bad("读不出这个 Word 文件的文字：" + e.message); }
  }
  return profileStatus();
}

export function deleteUpload(kind, name) {
  const file = path.join(kindDir(kind), safeName(name));
  fs.rmSync(file, { force: true });
  fs.rmSync(file + ".txt", { force: true });
  return profileStatus();
}

/** Plain text of a .docx (paragraphs, tabs, line breaks) from word/document.xml. */
function docxText(buf) {
  const xml = zipEntry(buf, "word/document.xml").toString("utf8");
  return xml
    .replace(/<w:tab\/>/g, "\t").replace(/<w:br[^>]*\/>/g, "\n").replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

/** One entry of a zip file (stored or deflated), found through the central directory. */
function zipEntry(buf, wanted) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("不是 Word（.docx）文件");
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = buf.readUInt16LE(eocd + 10); n > 0; n--) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    if (buf.toString("utf8", p + 46, p + 46 + nameLen) === wanted) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      return method === 0 ? data : zlib.inflateRawSync(data);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error("文件里没有正文（word/document.xml）");
}

// ---------- learner + targets ----------
const cell = (s) => String(s ?? "").replace(/[|\r\n]+/g, " ").trim().slice(0, 300);

export function loadTargets() {
  return readJson(TARGETS_FILE, []).filter((t) => t && t.company);
}

export function saveProfile({ learner, targets } = {}) {
  if (learner) {
    const cur = readJson(PROFILE_FILE, {});
    const level = String(learner.level ?? cur.learner?.level ?? "").slice(0, 1000);
    const nativeLanguage = LANGUAGES[learner.nativeLanguage] ? learner.nativeLanguage : cur.learner?.nativeLanguage ?? "zh-CN";
    writeJson(PROFILE_FILE, { ...cur, learner: { level, nativeLanguage } });
  }
  if (Array.isArray(targets)) {
    const rows = targets.map((t) => ({ company: cell(t.company), role: cell(t.role), note: cell(t.note) })).filter((t) => t.company).slice(0, 100);
    writeJson(TARGETS_FILE, rows);
    if (rows.length) {
      fs.writeFileSync(TARGETS_MD, "# 目标公司（Hanaseru 设置页维护）\n\n| 公司 | 岗位 / 职种 | 备注 |\n|---|---|---|\n" + rows.map((t) => `| **${t.company}** | ${t.role} | ${t.note} |`).join("\n") + "\n", "utf8");
    } else fs.rmSync(TARGETS_MD, { force: true });
  }
  return profileStatus();
}

/** Learner info: settings page, else hanaseru.config.json, else a neutral default. */
export function learner() {
  const own = readJson(PROFILE_FILE, {}).learner ?? {};
  const cfg = loadConfig().learner ?? {};
  const nativeLanguage = own.nativeLanguage ?? cfg.nativeLanguage ?? "zh-CN";
  return { level: own.level || cfg.level || "", nativeLanguage, explainIn: cfg.explainIn ?? nativeLanguage };
}

/** Everything the agents should read, as absolute paths: { cv, applications, notes, targets }. */
export function profileFiles() {
  const cfg = loadConfig().profile ?? {};
  return {
    cv: [...list(cfg.cv), ...uploaded("cv").map(readable)],
    applications: [...list(cfg.applications), ...uploaded("applications").map(readable)],
    notes: [...list(cfg.notes), ...uploaded("notes").map(readable)],
    targets: [...list(cfg.targets), ...(fs.existsSync(TARGETS_MD) ? [TARGETS_MD] : [])],
  };
}

/** For the settings page. */
export function profileStatus() {
  const cfg = loadConfig().profile ?? {};
  return {
    learner: learner(),
    languages: LANGUAGES,
    kinds: KINDS,
    targets: loadTargets(),
    uploads: Object.fromEntries(Object.keys(KINDS).map((k) => [k, uploaded(k).map(({ name, size, text }) => ({ name, size, converted: Boolean(text) }))])),
    // Files configured in hanaseru.config.json, shown read-only (names only).
    configured: Object.fromEntries(["cv", "applications", "notes", "targets"].map((k) => [k, list(cfg[k]).map((f) => path.basename(f))])),
    // Companies read from that targets file and not in the table yet (the page offers to import them).
    configuredCompanies: fileCompanies().filter((c) => !loadTargets().some((t) => t.company === c.name)),
  };
}

/** Is there enough for a useful interview? (some CV text or at least one target company) */
export function profileReady() {
  const f = profileFiles();
  return f.cv.length > 0 || loadTargets().length > 0 || f.targets.length > 0;
}

/** Target companies for the interview form: settings page first, then the targets file from hanaseru.config.json. */
export function targetCompanies() {
  const names = new Map();
  for (const t of loadTargets()) names.set(t.company, { name: t.company, role: t.role });
  for (const c of fileCompanies()) if (!names.has(c.name)) names.set(c.name, c);
  return [...names.values()];
}

/** Companies in the targets file(s) of hanaseru.config.json: a Markdown table with a 公司 column (bold names preferred). */
function fileCompanies() {
  const names = new Map();
  for (const file of list(loadConfig().profile?.targets)) {
    try {
      let col = -1;
      for (const line of fs.readFileSync(file, "utf8").split("\n")) {
        if (!line.trim().startsWith("|")) { col = -1; continue; }
        const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        if (/^:?-+/.test(cells[0])) continue;
        const header = cells.findIndex((c) => c.includes("公司"));
        if (header >= 0 && col === -1) { col = header; continue; }
        if (col < 0 || !cells[col]) continue;
        const c = cells[col];
        const name = (c.match(/\*\*(.+?)\*\*/)?.[1] ?? c).trim();
        const role = c.includes("**") ? c.replace(/\*\*.+?\*\*/, "").trim() : "";
        if (name && !names.has(name)) names.set(name, { name, role });
      }
    } catch {}
  }
  return [...names.values()];
}
