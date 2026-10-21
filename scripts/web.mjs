#!/usr/bin/env node
// Local web UI: mock interviews and company research (through the local Claude Code via the Agent SDK),
// card review, deck browsing and interview reviews.
//   node scripts/web.mjs [--port 5173]          → http://localhost:5173 (bound to 127.0.0.1 only)
//
// API (JSON):
//   GET  /api/health
//   GET  /api/stats
//   GET  /api/cards?source=&tag=&type=&q=      all matching cards + filter facets
//   GET  /api/due?source=&tag=&type=&limit=20&new=10
//   POST /api/grade   { id, rating }           rating: again|hard|good|easy → writes data/cards.json
//   POST /api/undo                              revert the last grade made through this server
//   GET  /api/interviews
//   GET  /api/interviews/<id>/review            { markdown, cards } — review.md and the cards it produced
//   POST /api/interviews/delete { id, cards }    delete an interview's folder (transcript, review, recordings); cards: its cards too
//   GET  /api/companies                         targets file + researched companies
//   GET  /api/session                           running interview clock (data/active-session.json)
//   Agent sessions run on two channels side by side: ch=main (interview / company research) and ch=study (free study).
//   GET  /api/agent?ch=main|study               current session of that channel + messages
//   GET  /api/agent/events?ch=main|study        SSE: snapshot, bubble, delta, meta
//   POST /api/agent/start { kind: interview|prep|study, company, minutes, mode, notes?, question, interview? }  notes: 面试设定  interview: a free
//                                                study conversation about that interview's debrief
//   POST /api/agent/send  { text, ch, audio?: [recording id], seconds?: { id: s } }  audio: recordings of this answer
//   POST /api/recordings?ch=&seconds=           body: the recording (audio/webm|ogg|mp4) → { id, url, seconds }
//   GET  /api/recordings/<scope>/<file>         a saved recording
//   GET  /api/interviews/<id>/recordings        [{ url, seconds, question, text, at }] — the answers recorded in an interview
//   GET  /api/tts                               { models, voices } for OpenAI text-to-speech
//   POST /api/tts { text, model, voice, speed } → audio/mpeg (OpenAI, with the user's key)
//   POST /api/agent/close { ch }
//   POST /api/agent/model { ch, role?, settings }  change a role's model from the chat page; applied to the running
//                                               session from its next message when it is on the same engine
//   GET  /api/conversations                     saved free-study conversations (newest first)
//   GET  /api/conversations/<id>                one conversation with its messages
//   POST /api/conversations/delete { id }
//   POST /api/agent/resume { id, text }         continue a saved conversation (on its own engine) with a new message
//   POST /api/cards/delete { id }               remove a card from the library
//   GET  /api/settings · POST /api/settings · GET /api/models
//   GET  /api/providers                         Claude Code / Codex: installed, version, logged in, login in progress
//   POST /api/providers/login { provider }      start the CLI's browser sign-in, returns its URL
//   POST /api/providers/login/code { provider, code } · /login/cancel { provider } · /logout { provider }
//   GET  /api/asr · POST /api/asr { engine, whisper: { model }, openai: { model, apiKey } } · POST /api/asr/warm
//   GET  /api/usage[?fresh=1]                   subscription plan and plan usage (percent of each window, reset time) of the logged-in engines
//   POST /api/transcribe?lang=ja|zh|mix&engine=   body: 16 kHz mono WAV (audio/wav) → { text, engine, model, seconds, elapsed }
//   POST /api/transcribe/compare?lang=ja|zh|mix  same body → { seconds, lang, gpu, current, results: [{ engine, model, text, elapsed, load } | { engine, model, error }] }
//   GET  /api/profile                           「我的资料」: learner, target companies, uploaded documents
//   POST /api/profile { learner?, targets? }
//   POST /api/profile/upload?kind=cv|applications|notes&name=   body: the file (.md .txt .pdf .docx)
//   POST /api/profile/delete { kind, name }
//   GET  /api/whisper                           what can be installed (platform, GPU, model catalog) + the install job
//   POST /api/whisper/install { model?, server?, gpu? }  /api/whisper/delete { name }
//   POST /api/os/speech-settings                open the system's speech settings (Windows: add Japanese voices)
//   POST /api/restart                           start a fresh server process on the same port, then exit
//   POST /api/shutdown
import "./lib/hide-windows.mjs";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { AgentSession, listCompanies } from "./lib/agent.mjs";
import { engineOf, modelPool } from "./lib/models.mjs";
import { CodexSession } from "./lib/codex.mjs";
import { deleteConversation, listConversations, loadConversation, trackConversation } from "./lib/history.mjs";
import { cancelLogin, logout, providerStatus, sendLoginCode, startLogin } from "./lib/providers.mjs";
import { planUsage } from "./lib/usage.mjs";
import { MAX_RECORDING_BYTES, attachRecordings, interviewRecordings, readRecording, saveRecording } from "./lib/recordings.mjs";
import { TTS_MODELS, TTS_VOICES, synthesize } from "./lib/tts.mjs";
import { MAX_UPLOAD, deleteUpload, profileReady, profileStatus, saveProfile, saveUpload } from "./lib/profile.mjs";
import { DEFAULT_MODEL, MODEL_CATALOG, brewPath, canInstallServer, deleteModel, installStatus, installedModels, nvidiaGpu, startInstall } from "./lib/whisper-install.mjs";
import { CARDS_FILE } from "./lib/store.mjs";

// route() returns this for non-JSON answers (audio).
const raw = (type, buf) => ({ [RAW]: true, type, buf });
const RAW = Symbol("raw");
import { MAX_BYTES, asrStatus, compareTranscribe, saveAsrSettings, stopWhisper, transcribe, warmWhisper } from "./lib/asr.mjs";
import { RATINGS, gradeCard, isDue, isNew, isStudy, loadCards, matches, previewGrades, removeCard, saveCards, selectDue, statsBySource } from "./lib/cards.mjs";
import { PHASES, activeSession } from "./lib/clock.mjs";
import { KIND_ROLE, ROLES, loadSettings, saveSettings } from "./lib/settings.mjs";

const PROVIDERS = ["claude", "codex"];
import { DATA, INTERVIEWS, ROOT, loadConfig } from "./lib/store.mjs";

const args = process.argv.slice(2);
const PORT = Number((args.includes("--port") && args[args.indexOf("--port") + 1]) || process.env.PORT || 5173);
const HOST = "127.0.0.1";
const WEB = path.join(ROOT, "web");
const INDEX = path.join(WEB, "index.html");
// The page's stylesheets and ES modules (web/css, web/js), read from disk on every request like index.html.
const STATIC_TYPES = { ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8" };
function staticFile(pathname) {
  if (!/^\/(css|js)\/[\w./-]+$/.test(pathname) || pathname.includes("..")) return null;
  const type = STATIC_TYPES[path.extname(pathname)];
  const file = path.join(WEB, pathname);
  return type && file.startsWith(WEB + path.sep) ? { file, type } : null;
}
const ICON = path.join(ROOT, "assets", "hanaseru.ico");

// index.html is read from disk on every request, but this server's own code only at startup. After an update
// the page can be newer than the server; /api/health reports that so the page can offer a restart.
const STARTED = Date.now();
function codeChanged(dir = path.join(ROOT, "scripts")) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() ? codeChanged(p) : e.name.endsWith(".mjs") && fs.statSync(p).mtimeMs > STARTED) return true;
  }
  return false;
}

const undoStack = []; // [{ id, srs }] — previous scheduling state, newest last
const withPreview = (c, now) => ({ ...c, next: previewGrades(c, now) });
const filterOpt = (q) => ({ source: q.get("source"), tag: q.get("tag"), type: q.get("type"), q: q.get("q") });

function stats() {
  const cards = loadCards();
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const nextDue = cards.filter((c) => isStudy(c) && !isNew(c) && !isDue(c, now)).map((c) => c.srs.due).sort()[0] ?? null;
  return {
    total: cards.length,
    due: cards.filter((c) => isDue(c, now)).length,
    new: cards.filter(isNew).length,
    reviewedToday: cards.filter((c) => c.srs?.last_review && new Date(c.srs.last_review) >= today).length,
    nextDue,
    bySource: statsBySource(cards, now),
  };
}

function facets(cards) {
  const count = (keys) => Object.entries(keys.reduce((m, k) => ((m[k] = (m[k] ?? 0) + 1), m), {})).sort((a, b) => a[0].localeCompare(b[0]));
  return {
    sources: count(cards.map((c) => c.source)),
    tags: count(cards.flatMap((c) => c.tags ?? [])),
    types: count(cards.map((c) => c.type ?? "card")),
  };
}

function interviews() {
  if (!fs.existsSync(INTERVIEWS)) return [];
  const cards = loadCards();
  return fs
    .readdirSync(INTERVIEWS, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map(({ name: id }) => {
      const dir = path.join(INTERVIEWS, id);
      const review = path.join(dir, "review.md");
      const hasReview = fs.existsSync(review);
      const title = hasReview ? (fs.readFileSync(review, "utf8").match(/^#\s+(.+)$/m)?.[1] ?? id) : id;
      return { id, title, hasReview, cards: cards.filter((c) => c.source === `interview:${id}`).length };
    })
    .sort((a, b) => b.id.localeCompare(a.id));
}

const validInterviewId = (id) => typeof id === "string" && /^[\w.-]+$/.test(id) && !id.startsWith(".") && fs.existsSync(path.join(INTERVIEWS, id));

/** Delete an interview: its folder (transcript, review, recordings) and, if asked, the cards it produced. */
function deleteInterview({ id, cards }) {
  if (!validInterviewId(id)) throw Object.assign(new Error("没有这场面试"), { status: 404 });
  const live = sessions.main;
  if (activeSession()?.id === id || (live && live.interviewId === id && live.state === "busy")) throw Object.assign(new Error("这场面试还在进行，先结束它再删除"), { status: 409 });
  fs.rmSync(path.join(INTERVIEWS, id), { recursive: true, force: true });
  let removedCards = 0;
  if (cards) {
    const all = loadCards();
    const keep = all.filter((c) => c.source !== `interview:${id}`);
    removedCards = all.length - keep.length;
    if (removedCards) saveCards(keep);
  }
  return { ok: true, removedCards };
}

function readReview(id) {
  if (!/^[\w.-]+$/.test(id) || id.startsWith(".")) return null;
  const file = path.join(INTERVIEWS, id, "review.md");
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
}

function grade({ id, rating }) {
  const cards = loadCards();
  const card = cards.find((c) => c.id === id);
  if (!card) throw Object.assign(new Error(`unknown card: ${id}`), { status: 404 });
  if (!RATINGS[rating]) throw Object.assign(new Error("rating must be again|hard|good|easy"), { status: 400 });
  if (!isStudy(card)) throw Object.assign(new Error(`${id} is browse-only`), { status: 400 });
  const prev = card.srs;
  gradeCard(card, rating);
  saveCards(cards);
  undoStack.push({ id, srs: prev });
  if (undoStack.length > 50) undoStack.shift();
  return { card: withPreview(card, new Date()), canUndo: true };
}

function undo() {
  const last = undoStack.pop();
  if (!last) throw Object.assign(new Error("nothing to undo"), { status: 409 });
  const cards = loadCards();
  const card = cards.find((c) => c.id === last.id);
  if (!card) throw Object.assign(new Error(`unknown card: ${last.id}`), { status: 404 });
  card.srs = last.srs;
  saveCards(cards);
  return { card: withPreview(card, new Date()), canUndo: undoStack.length > 0 };
}

async function readBody(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1e5) throw Object.assign(new Error("body too large"), { status: 413 });
  }
  return raw ? JSON.parse(raw) : {};
}

async function readBytes(req, max) {
  if (Number(req.headers["content-length"]) > max) throw Object.assign(new Error("录音太大"), { status: 413 });
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw Object.assign(new Error("录音太大"), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readAudio(req) {
  if (!/^audio\/wav\b/.test(req.headers["content-type"] ?? "")) throw Object.assign(new Error("body must be audio/wav"), { status: 415 });
  if (Number(req.headers["content-length"]) > MAX_BYTES) throw Object.assign(new Error("录音太长"), { status: 413 });
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BYTES) throw Object.assign(new Error("录音太长"), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function route(req, url) {
  const q = url.searchParams;
  const p = url.pathname;
  if (req.method === "GET") {
    if (p === "/api/health") return { app: "hanaseru", stale: codeChanged() };
    if (p === "/api/stats") return stats();
    if (p === "/api/cards") {
      const cards = loadCards();
      return { cards: cards.filter((c) => matches(c, filterOpt(q))), facets: facets(cards) };
    }
    if (p === "/api/due") {
      const now = new Date();
      const pool = loadCards().filter((c) => matches(c, filterOpt(q)));
      const { reviews, newCount, picked } = selectDue(pool, { limit: Number(q.get("limit") ?? 20), newLimit: Number(q.get("new") ?? 10), now });
      return { dueCount: reviews.length, newCount, cards: picked.map((c) => withPreview(c, now)) };
    }
    if (p === "/api/interviews") return interviews();
    const rm = p.match(/^\/api\/interviews\/([^/]+)\/recordings$/);
    if (rm) return interviewRecordings(decodeURIComponent(rm[1]));
    const fm = p.match(/^\/api\/recordings\/([^/]+)\/([^/]+)$/);
    if (fm) {
      const r = readRecording(decodeURIComponent(fm[1]), decodeURIComponent(fm[2]));
      if (!r) throw Object.assign(new Error("not found"), { status: 404 });
      return raw(r.type, r.buf);
    }
    if (p === "/api/tts") return { models: TTS_MODELS, voices: TTS_VOICES };
    if (p === "/api/profile") return { ...profileStatus(), ready: profileReady() };
    if (p === "/api/whisper") {
      return {
        platform: process.platform, arch: process.arch, canInstallServer, brew: Boolean(brewPath()), gpu: nvidiaGpu(),
        catalog: MODEL_CATALOG, defaultModel: DEFAULT_MODEL, installed: installedModels(), job: installStatus(),
      };
    }
    const m = p.match(/^\/api\/interviews\/([^/]+)\/review$/);
    if (m) {
      const markdown = readReview(decodeURIComponent(m[1]));
      if (markdown === null) throw Object.assign(new Error("review.md not found"), { status: 404 });
      const source = `interview:${decodeURIComponent(m[1])}`;
      return { markdown, cards: loadCards().filter((c) => c.source === source) };
    }
    if (p === "/api/companies") return listCompanies();
    if (p === "/api/conversations") return listConversations();
    const cm = p.match(/^\/api\/conversations\/([\w-]+)$/);
    if (cm) return loadConversation(cm[1]);
    if (p === "/api/session") {
      const s = activeSession();
      return s ? { active: true, id: s.id, company: s.company, minutes: s.minutes, mode: s.mode, startedAt: s.startedAt, phases: PHASES } : { active: false };
    }
    if (p === "/api/agent") return snapshot(channelOf(q.get("ch")));
    if (p === "/api/settings") return { ...loadSettings(), defaultMinutes: loadConfig().interview?.defaultMinutes ?? 45, defaultMode: loadConfig().interview?.mode ?? "assist" };
    if (p === "/api/models") return { models: await modelPool({ fresh: q.get("fresh") === "1" }) };
    if (p === "/api/providers") return providerStatus({ fresh: q.get("fresh") === "1" });
    if (p === "/api/usage") {
      const st = await providerStatus();
      return planUsage({ fresh: q.get("fresh") === "1", claude: st.claude.loggedIn, codex: st.codex.loggedIn });
    }
    if (p === "/api/asr") return asrStatus();
  }
  if (req.method === "POST") {
    // Only same-origin pages may write (blocks other sites from posting to localhost).
    const origin = req.headers.origin;
    if (origin && origin !== `http://${req.headers.host}`) throw Object.assign(new Error("forbidden origin"), { status: 403 });
    if (p === "/api/grade") return grade(await readBody(req));
    if (p === "/api/undo") return undo();
    if (p === "/api/agent/start") return startAgent(await readBody(req));
    if (p === "/api/interviews/delete") return deleteInterview(await readBody(req));
    if (p === "/api/agent/resume") return resumeConversation(await readBody(req));
    if (p === "/api/conversations/delete") {
      const { id } = await readBody(req);
      // Stop the session that writes this conversation (live or just closed with a save still pending).
      if (sessions.study?.historyId === id) { sessions.study.forgetHistory = true; sessions.study.close(); }
      return deleteConversation(id);
    }
    if (p === "/api/agent/send") {
      const { text, ch, audio: ids, seconds } = await readBody(req);
      const agent = sessions[channelOf(ch)];
      if (!agent) throw Object.assign(new Error("没有进行中的会话"), { status: 409 });
      if (!String(text ?? "").trim()) throw Object.assign(new Error("内容为空"), { status: 400 });
      const body = String(text).slice(0, 4000);
      // The question this answer replies to: the interviewer's last words (not tool notes).
      const question = ids?.length ? [...agent.messages].reverse().find((m) => m.role === "assistant" && !m.aside && m.text.trim())?.text ?? null : null;
      const audio = ids?.length ? attachRecordings(ids, { text: body, question, seconds }) : null;
      agent.send(body, { audio });
      return agent.summary();
    }
    if (p === "/api/recordings") {
      if (origin !== `http://${req.headers.host}`) throw Object.assign(new Error("forbidden origin"), { status: 403 });
      const agent = sessions[channelOf(q.get("ch"))];
      if (!agent || agent.state === "closed") throw Object.assign(new Error("没有进行中的会话"), { status: 409 });
      return saveRecording(agent, await readBytes(req, MAX_RECORDING_BYTES), req.headers["content-type"] ?? "", q.get("seconds"));
    }
    if (p === "/api/tts") return raw("audio/mpeg", await synthesize(await readBody(req)));
    if (p === "/api/profile") return { ...saveProfile(await readBody(req)), ready: profileReady() };
    if (p === "/api/profile/upload") {
      if (origin !== `http://${req.headers.host}`) throw Object.assign(new Error("forbidden origin"), { status: 403 });
      return { ...saveUpload(q.get("kind"), q.get("name"), await readBytes(req, MAX_UPLOAD)), ready: profileReady() };
    }
    if (p === "/api/profile/delete") { const { kind, name } = await readBody(req); return { ...deleteUpload(kind, name), ready: profileReady() }; }
    if (p === "/api/whisper/install") {
      const { model, server = true, gpu = "auto" } = await readBody(req);
      const job = startInstall({ model: model ?? null, server: Boolean(server), gpu });
      return job;
    }
    if (p === "/api/whisper/delete") { deleteModel(String((await readBody(req)).name ?? "")); return { ok: true }; }
    if (p === "/api/os/speech-settings") {
      if (process.platform === "win32") spawn("cmd.exe", ["/c", "start", "", "ms-settings:speech"], { detached: true, stdio: "ignore" }).unref();
      else if (process.platform === "darwin") spawn("open", ["x-apple.systempreferences:com.apple.preference.universalaccess?SpeechSettings"], { detached: true, stdio: "ignore" }).unref();
      else throw Object.assign(new Error("这个系统不支持"), { status: 400 });
      return { ok: true };
    }
    if (p === "/api/agent/model") {
      const { ch, role, settings: patch } = await readBody(req);
      const session = sessions[channelOf(ch)];
      const live = session && session.state !== "closed" && session.state !== "error" ? session : null;
      const r = role ?? live?.role ?? (channelOf(ch) === "study" ? "study" : "interviewer");
      if (!ROLES.includes(r)) throw Object.assign(new Error("unknown role"), { status: 400 });
      const saved = saveSettings({ agent: { [r]: patch ?? {} } });
      // true: the running session uses it from its next message; false: it's on the other engine, so only a new
      // session can use it; null: nothing running for this role.
      const applied = live && live.role === r ? await live.applyModel() : null;
      return { agent: saved.agent, role: r, applied, engine: live?.engine ?? null };
    }
    if (p === "/api/agent/close") {
      sessions[channelOf((await readBody(req)).ch)]?.close();
      return { ok: true };
    }
    if (p === "/api/cards/delete") {
      const { id } = await readBody(req);
      const card = removeCard(String(id ?? ""));
      if (!card) throw Object.assign(new Error(`unknown card: ${id}`), { status: 404 });
      for (const s of Object.values(sessions)) s?.markDeleted(card.id);
      return { ok: true, id: card.id };
    }
    if (p === "/api/settings") return saveSettings(await readBody(req));
    const pm = p.match(/^\/api\/providers\/(login|login\/code|login\/cancel|logout)$/);
    if (pm) {
      const body = await readBody(req);
      if (!PROVIDERS.includes(body.provider)) throw Object.assign(new Error("provider must be claude|codex"), { status: 400 });
      if (pm[1] === "login") return startLogin(body.provider);
      if (pm[1] === "login/code") return sendLoginCode(body.provider, body.code ?? "");
      if (pm[1] === "login/cancel") return cancelLogin(body.provider);
      return logout(body.provider);
    }
    if (p === "/api/asr") return saveAsrSettings(await readBody(req));
    if (p === "/api/asr/warm") return { ok: warmWhisper() };
    if (p === "/api/transcribe") {
      // Audio is only taken from this app's own page: the Origin must be present and ours.
      if (origin !== `http://${req.headers.host}`) throw Object.assign(new Error("forbidden origin"), { status: 403 });
      return transcribe(await readAudio(req), { lang: q.get("lang"), engine: q.get("engine") });
    }
    if (p === "/api/transcribe/compare") {
      if (origin !== `http://${req.headers.host}`) throw Object.assign(new Error("forbidden origin"), { status: 403 });
      return compareTranscribe(await readAudio(req), { lang: q.get("lang") });
    }
    if (p === "/api/restart") {
      setTimeout(restart, 100);
      return { ok: true };
    }
    if (p === "/api/shutdown") {
      setTimeout(shutdown, 100);
      return { ok: true };
    }
  }
  throw Object.assign(new Error("not found"), { status: 404 });
}

// ---------- agent sessions (interview / research on "main", free study on "study") ----------
const sessions = { main: null, study: null };
const channelOf = (ch) => (ch === "study" ? "study" : "main");
const snapshot = (ch) => (sessions[ch] ? { session: sessions[ch].summary(), messages: sessions[ch].messages } : { session: null, messages: [] });
const sseClients = new Set(); // attach() of each open event stream

const ENGINE_NAMES = { claude: "Claude Code（Claude 账号）", codex: "Codex（ChatGPT 账号）" };

async function startAgent({ kind, company, minutes, mode, notes, question, force, interview }) {
  if (!["interview", "prep", "study"].includes(kind)) throw Object.assign(new Error("kind must be interview|prep|study"), { status: 400 });
  const ch = kind === "study" ? "study" : "main";
  company = String(company ?? "").replace(/\s+/g, " ").trim();
  if (kind !== "study" && (!company || company.length > 80)) throw Object.assign(new Error("请填写公司"), { status: 400 });
  // The engine follows the model chosen for this kind's role (interviewer / prep / study).
  const provider = engineOf(loadSettings().agent[KIND_ROLE[kind]].model);
  const engine = (await providerStatus())[provider];
  if (!engine?.loggedIn) throw Object.assign(new Error(`这里选的是 ${ENGINE_NAMES[provider]} 的模型，但还没有登录：请在「设置 → AI 引擎」里点「登录」，或换一个已登录引擎的模型。`), { status: 409, needLogin: provider });
  const prev = sessions[ch];
  if (prev && prev.state === "busy" && !force) throw Object.assign(new Error("还有一个会话正在进行"), { status: 409 });
  prev?.close();
  if (kind === "interview") {
    minutes = Math.min(60, Math.max(30, Math.round(Number(minutes) || 45)));
    mode = mode === "strict" ? "strict" : "assist";
  }
  const Session = provider === "codex" ? CodexSession : AgentSession;
  const session = (sessions[ch] = new Session({ kind, company, minutes, mode }));
  if (kind === "study") trackConversation(session, { id: session.id });
  question = String(question ?? "").trim().slice(0, 4000);
  // A study conversation about an interview's debrief: the AI reads it first (the user only sees their question).
  const about = kind === "study" && validInterviewId(interview) ? interview : null;
  const context = about ? `【关于面试复盘 ${about}】先读 data/interviews/${about}/review.md（复盘）和 data/interviews/${about}/transcript.md（面试记录），了解这场面试和复盘指出的问题，再回答下面的问题；回答时结合这场面试的具体内容，需要时把要点做成卡片。问题：` : "";
  // 面试设定 from the form rides along after the arguments; the workflow gives it priority over its defaults.
  notes = kind === "interview" ? String(notes ?? "").trim().slice(0, 1000) : "";
  const setting = notes ? `\n【面试设定（用户补充，优先遵守）】\n${notes}` : "";
  const first = { interview: `/interview ${company} ${minutes} ${mode}${setting}`, prep: `/prep ${company}`, study: `/study ${context}${question}`.trim() }[kind];
  const label = { interview: `模拟面试：${company} · ${minutes} 分钟 · ${mode}`, prep: `调研：${company}`, study: about ? `自由会话 · 面试复盘 ${about}` : "自由会话" }[kind];
  session.messages.push({ id: "start", role: "system", text: label, done: true });
  if (notes) session.messages.push({ id: "notes", role: "system", text: `面试设定：${notes}`, done: true });
  // The first question rides along with /study; show it as the user's own message.
  if (kind === "study" && question) session.messages.push({ id: "q0", role: "user", text: question, done: true });
  session.start(first).catch((e) => session.meta({ state: "error", error: e.message }));
  for (const attach of sseClients) attach();
  return session.summary();
}

/** Continue a saved free-study conversation: same engine, its own session/thread resumed, then send the new message. */
async function resumeConversation({ id, text }) {
  const conv = loadConversation(id);
  text = String(text ?? "").trim().slice(0, 4000);
  if (!text) throw Object.assign(new Error("内容为空"), { status: 400 });
  const engine = conv.engine === "codex" ? "codex" : "claude";
  if (!(await providerStatus())[engine]?.loggedIn) throw Object.assign(new Error(`这段对话是在 ${ENGINE_NAMES[engine]} 上进行的，但它还没有登录：请在「设置 → AI 引擎」里登录。`), { status: 409, needLogin: engine });
  sessions.study?.close();
  const Session = engine === "codex" ? CodexSession : AgentSession;
  const session = (sessions.study = new Session({ kind: "study" }));
  const note = conv.engineSessionId ? "继续之前的对话" : "之前的上下文接不上了，从这里重新开始（上面的内容 AI 看不到）";
  session.messages.push(...conv.messages, { id: "resumed-" + Date.now(), role: "system", text: note, done: true });
  session.engineSessionId = conv.engineSessionId;
  trackConversation(session, { id: conv.id, createdAt: conv.createdAt });
  for (const attach of sseClients) attach();
  try {
    await session.start(conv.engineSessionId ? null : "/study", { resume: conv.engineSessionId ?? undefined });
    session.send(text);
  } catch (e) {
    session.meta({ state: "error", error: e.message });
  }
  return session.summary();
}

function events(req, res, ch) {
  res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", Connection: "keep-alive" });
  const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  let current = null;
  const listener = (type, data) => send(type, data);
  const attach = () => {
    const agent = sessions[ch];
    if (current === agent) return;
    current?.listeners.delete(listener);
    current = agent;
    send("snapshot", snapshot(ch));
    agent?.listeners.add(listener);
  };
  attach();
  sseClients.add(attach);
  // Pick up a session started from another tab, and keep proxies/browsers from timing out.
  const timer = setInterval(() => { attach(); res.write(": ping\n\n"); }, 5000);
  req.on("close", () => { clearInterval(timer); sseClients.delete(attach); current?.listeners.delete(listener); });
}

/** Start a new server process (same command, logs appended to data/web*.log), then exit this one. */
function restart() {
  for (const s of Object.values(sessions)) s?.close();
  fs.mkdirSync(DATA, { recursive: true });
  const out = fs.openSync(path.join(DATA, "web.log"), "a");
  const err = fs.openSync(path.join(DATA, "web-error.log"), "a");
  spawn(process.execPath, process.argv.slice(1), { cwd: ROOT, detached: true, windowsHide: true, stdio: ["ignore", out, err], env: { ...process.env, HANASERU_RESTART: "1" } }).unref();
  console.log("Hanaseru: restarting");
  server.close();
  setTimeout(() => process.exit(0), 300);
}

function shutdown() {
  for (const s of Object.values(sessions)) s?.close();
  stopWhisper();
  console.log("Hanaseru: shutting down");
  server.close();
  setTimeout(() => process.exit(0), 300);
}

function sendFile(res, file, type) {
  fs.readFile(file, (err, buf) => {
    if (err) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" }).end(buf);
  });
}

const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

const server = http.createServer(async (req, res) => {
  // Reject other host names (DNS rebinding): the cards and reviews are personal data.
  if (!ALLOWED_HOSTS.has(req.headers.host)) return res.writeHead(421).end();
  const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);
  if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) return sendFile(res, INDEX, "text/html; charset=utf-8");
  if (req.method === "GET" && url.pathname === "/favicon.ico") return sendFile(res, ICON, "image/x-icon");
  const asset = (req.method === "GET" || req.method === "HEAD") && staticFile(url.pathname);
  if (asset) return sendFile(res, asset.file, asset.type);
  if (req.method === "GET" && url.pathname === "/api/agent/events") return events(req, res, channelOf(url.searchParams.get("ch")));
  try {
    const body = await route(req, url);
    if (body?.[RAW]) return res.writeHead(200, { "Content-Type": body.type, "Content-Length": body.buf.length, "Cache-Control": "no-store" }).end(body.buf);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }).end(JSON.stringify(body));
  } catch (e) {
    const status = e.status ?? (e instanceof SyntaxError ? 400 : 500);
    if (status === 500) console.error(e);
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify({ error: e.message }));
  }
});

let listenRetries = 0;
server.on("error", (e) => {
  // A restart starts this process while the old one is still letting go of the port.
  if (e.code === "EADDRINUSE" && process.env.HANASERU_RESTART && listenRetries++ < 40) return void setTimeout(() => server.listen(PORT, HOST), 250);
  if (e.code === "EADDRINUSE") console.error(`port ${PORT} is already in use — Hanaseru may already be running at http://localhost:${PORT}`);
  else console.error(e);
  process.exit(1);
});

// First start on a fresh install: import the built-in decks (business Japanese, interview phrases,
// vocabulary, grammar) so 复习 has something from the start. Same as `npm run import-decks`.
function importBuiltinDecks() {
  if (fs.existsSync(CARDS_FILE)) return;
  const steps = [
    ["scripts/cards.mjs", "import", "decks/business-ja.json", "--source", "deck:business-ja"],
    ["scripts/cards.mjs", "import", "decks/expressions-ja.json", "--source", "deck:expressions-ja"],
    ["scripts/cards.mjs", "import", "decks/vocab-ja.json", "--source", "deck:vocab-ja"],
    ["scripts/import-hanabira.mjs", "import"],
  ];
  (async () => {
    for (const args of steps) {
      await new Promise((resolve) => execFile(process.execPath, args, { cwd: ROOT, windowsHide: true }, (err, _out, stderr) => {
        if (err) console.error("import-decks:", args.join(" "), String(stderr || err.message).trim());
        resolve();
      }));
    }
    console.log("Hanaseru: built-in decks imported");
  })();
}
importBuiltinDecks();

process.title = "Hanaseru Web";
server.listen(PORT, HOST, () => console.log(`Hanaseru → http://localhost:${PORT}  (Ctrl+C to stop)`));
