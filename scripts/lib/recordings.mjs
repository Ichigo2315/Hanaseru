// Recordings of the user's spoken answers in a mock interview, for listening back in the chat and in 复盘.
// The page uploads what MediaRecorder produced (webm/ogg/mp4, Opus or AAC: ~0.1 MB a minute) and then sends
// the transcribed text with the recording's id; the answer is indexed with the question it replied to.
//   during an interview  data/interviews/<id>/audio/<file> + index.json
//   otherwise            data/recordings/<agent session id>/<file> (research sessions, an interview whose
//                        clock hasn't started yet)
// All of data/ is gitignored.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { activeSession } from "./clock.mjs";
import { DATA, INTERVIEWS, readJson, writeJson } from "./store.mjs";

export const MAX_RECORDING_BYTES = 15 * 1024 * 1024; // 3 minutes of Opus is well under 2 MB
const TYPES = { webm: "audio/webm", ogg: "audio/ogg", mp4: "audio/mp4", m4a: "audio/mp4", wav: "audio/wav" };
const FILE_RE = /^[\w-]+\.(webm|ogg|mp4|m4a|wav)$/;
const SCOPE_RE = /^(s-[0-9a-f-]{36}|[\w.-]+)$/;

/** Where the given agent session's recordings go: { scope, dir }. */
function target(session) {
  const iv = session.kind === "interview" ? activeSession() : null;
  // Only the interview this session is running (its clock started after the session did).
  if (iv?.id && iv.dir && Date.parse(iv.startedAt) >= session.createdAt - 60000) return { scope: iv.id, dir: path.join(INTERVIEWS, iv.id, "audio") };
  return { scope: "s-" + session.id, dir: path.join(DATA, "recordings", session.id) };
}

function dirOf(scope) {
  if (!SCOPE_RE.test(scope) || scope.startsWith(".")) return null;
  return scope.startsWith("s-") ? path.join(DATA, "recordings", scope.slice(2)) : path.join(INTERVIEWS, scope, "audio");
}

const extOf = (type) => (/webm/.test(type) ? "webm" : /ogg/.test(type) ? "ogg" : /mp4|m4a|aac/.test(type) ? "mp4" : /wav/.test(type) ? "wav" : null);

/** Save an uploaded recording for the session. → { id, url, seconds } */
export function saveRecording(session, buf, type, seconds) {
  const ext = extOf(String(type));
  if (!ext) throw Object.assign(new Error("不支持的录音格式"), { status: 415 });
  if (!buf.length) throw Object.assign(new Error("录音是空的"), { status: 400 });
  const { scope, dir } = target(session);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "");
  const file = `${stamp}-${crypto.randomBytes(3).toString("hex")}.${ext}`;
  fs.writeFileSync(path.join(dir, file), buf);
  const secs = Math.max(0, Math.min(600, Number(seconds) || 0));
  return { id: `${scope}/${file}`, url: `/api/recordings/${scope}/${file}`, seconds: Math.round(secs * 10) / 10 };
}

/** Resolve a recording id ("<scope>/<file>") to its file, or null. */
function resolve(id) {
  const [scope, file, extra] = String(id ?? "").split("/");
  if (extra !== undefined || !FILE_RE.test(file ?? "")) return null;
  const dir = dirOf(scope);
  const f = dir && path.join(dir, file);
  return f && fs.existsSync(f) ? { scope, file, dir, path: f } : null;
}

/** The answer was sent: attach its recordings (ids from saveRecording) and index them. → [{ url, seconds }] */
export function attachRecordings(ids, { text, question, seconds = {} }) {
  const out = [];
  for (const id of (Array.isArray(ids) ? ids : []).slice(0, 10)) {
    const r = resolve(id);
    if (!r) continue;
    const secs = Number(seconds[id]) || 0;
    const index = readJson(path.join(r.dir, "index.json"), []);
    if (!index.some((e) => e.file === r.file)) {
      index.push({ file: r.file, seconds: secs, question: question ?? null, text, at: new Date().toISOString() });
      writeJson(path.join(r.dir, "index.json"), index);
    }
    out.push({ url: `/api/recordings/${r.scope}/${r.file}`, seconds: secs });
  }
  return out;
}

/** GET /api/recordings/<scope>/<file> → { type, buf } or null. */
export function readRecording(scope, file) {
  const r = resolve(`${scope}/${file}`);
  return r ? { type: TYPES[path.extname(r.file).slice(1)], buf: fs.readFileSync(r.path) } : null;
}

/** The answers recorded in an interview, in order: [{ url, seconds, question, text, at }]. */
export function interviewRecordings(id) {
  const dir = dirOf(id);
  if (!dir || id.startsWith("s-")) return [];
  return readJson(path.join(dir, "index.json"), [])
    .filter((e) => FILE_RE.test(e.file) && fs.existsSync(path.join(dir, e.file)))
    .map((e) => ({ ...e, url: `/api/recordings/${id}/${e.file}` }));
}
