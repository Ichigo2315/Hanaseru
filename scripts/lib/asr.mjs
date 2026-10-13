// Speech recognition for the web UI's voice input, as an alternative to the browser's Web Speech API
// (which only recognises one language at a time). The browser records, converts to 16 kHz mono WAV and
// posts it to /api/transcribe; this module validates it and hands it to the chosen engine:
//   whisper  local whisper.cpp (whisper-server kept running while in use, see `npm run whisper-setup`)
//   openai   OpenAI's transcription API with the user's own key (billed per minute of audio)
// The engine choice lives in data/asr.json, the OpenAI key in data/secrets.json (both gitignored);
// defaults can be set in hanaseru.config.json under web.asr.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { DATA, loadConfig, readJson, writeJson } from "./store.mjs";

const FILE = path.join(DATA, "asr.json");
const SECRETS = path.join(DATA, "secrets.json");
export const WHISPER_DIR = path.join(DATA, "whisper");
export const ENGINES = ["browser", "whisper", "openai"];
export const OPENAI_MODELS = ["gpt-transcribe", "gpt-4o-transcribe", "gpt-4o-mini-transcribe", "whisper-1"];
export const MAX_SECONDS = 180;
export const MAX_BYTES = 44 + MAX_SECONDS * 16000 * 2 + 4096; // 16 kHz · 16-bit · mono, plus header slack
const IDLE_MS = 10 * 60 * 1000; // stop whisper-server after 10 minutes without use (frees ~1 GB of RAM)

// Whisper follows the style of the prompt more than its instructions, so the prompts are mostly a sample
// of the speech we expect: Japanese (or Chinese) with the other languages mixed in, written as spoken.
// Without one, whisper silently drops the Chinese parts of a Japanese answer.
const PROMPTS = {
  ja: "日本語の面接の回答です。中国語や英語が混ざることがあります。えっと、前のプロジェクトでは backend の API を設計していて、那个性能瓶颈的问题を解決しました。I think scalability が一番大事です。",
  zh: "我是学日语的，想问一下，「〜ております」的意思是什么？「〜わけではない」和「〜とは限らない」有什么区别？「させていただきます」什么时候用？还有，面试的时候说 backend の API 設計を担当しました，这样说自然吗？",
};
// "mix": the speaker switches between Japanese and Chinese inside one utterance (typical for questions about
// Japanese asked in Chinese). Whisper decodes one language per pass, and a forced wrong language turns the
// other part into nonsense in the forced one ("的意思是什么" → "大事です"), so both are tried and the more
// confident result wins.
export const LANGS = ["ja", "zh", "mix"];

// ---------- settings ----------
// "auto" uses the CUDA build of whisper-server when it is installed (data/whisper/bin-cuda, NVIDIA GPUs:
// tens of times faster than the CPU), otherwise the CPU build.
export const DEVICES = ["auto", "gpu", "cpu"];
function defaults() {
  const cfg = loadConfig().web?.asr ?? {};
  return {
    engine: ENGINES.includes(cfg.engine) ? cfg.engine : "browser",
    whisper: { model: String(cfg.whisper?.model ?? ""), device: DEVICES.includes(cfg.whisper?.device) ? cfg.whisper.device : "auto" },
    openai: { model: OPENAI_MODELS.includes(cfg.openai?.model) ? cfg.openai.model : "gpt-transcribe" },
  };
}

function clean(v, base) {
  return {
    engine: ENGINES.includes(v?.engine) ? v.engine : base.engine,
    whisper: {
      model: typeof v?.whisper?.model === "string" ? v.whisper.model : base.whisper.model,
      device: DEVICES.includes(v?.whisper?.device) ? v.whisper.device : base.whisper.device,
    },
    openai: { model: OPENAI_MODELS.includes(v?.openai?.model) ? v.openai.model : base.openai.model },
  };
}

export function loadAsrSettings() {
  return clean(readJson(FILE, {}), defaults());
}

export function openaiKey() {
  return process.env.OPENAI_API_KEY || readJson(SECRETS, {}).openaiApiKey || loadConfig().web?.asr?.openai?.apiKey || "";
}

const keySource = () => (process.env.OPENAI_API_KEY ? "env" : readJson(SECRETS, {}).openaiApiKey ? "saved" : loadConfig().web?.asr?.openai?.apiKey ? "config" : null);

/** Settings plus what is installed; never includes the API key itself. */
export function asrStatus() {
  const s = loadAsrSettings();
  const bin = findServer();
  const models = whisperModels();
  const key = openaiKey();
  return {
    ...s,
    maxSeconds: MAX_SECONDS,
    whisperStatus: {
      platform: process.platform, installed: Boolean(bin), models: models.map((m) => m.name), model: pickModel(s.whisper.model, models)?.name ?? null, running: Boolean(whisper.child),
      gpuInstalled: Boolean(findServer("gpu")), cpuInstalled: Boolean(findServer("cpu")), usingGpu: isGpuBuild(bin), runningGpu: whisper.child ? isGpuBuild(whisper.bin) : null,
    },
    openaiStatus: { models: OPENAI_MODELS, hasKey: Boolean(key), keySource: keySource(), keyHint: key ? key.slice(0, 3) + "…" + key.slice(-4) : null },
  };
}

/** { engine, whisper: { model }, openai: { model, apiKey } } — apiKey "" removes the saved key. */
export function saveAsrSettings(input = {}) {
  const key = typeof input.openai?.apiKey === "string" ? input.openai.apiKey.trim() : null;
  if (key && !/^sk-[\w-]{20,}$/.test(key)) throw Object.assign(new Error("API key 格式不对（应以 sk- 开头）"), { status: 400 });
  const cur = loadAsrSettings();
  const next = clean({ engine: input.engine ?? cur.engine, whisper: { ...cur.whisper, ...input.whisper }, openai: { ...cur.openai, ...input.openai } }, cur);
  writeJson(FILE, next);
  if (key !== null) {
    const secrets = readJson(SECRETS, {});
    if (key) secrets.openaiApiKey = key;
    else delete secrets.openaiApiKey;
    writeJson(SECRETS, secrets);
  }
  if (next.engine !== "whisper" || next.whisper.device !== cur.whisper.device) whisper.stop();
  return asrStatus();
}

// ---------- audio ----------
/** Check that the body is the 16 kHz mono 16-bit PCM WAV the page sends; returns its duration in seconds. */
export function wavSeconds(buf) {
  const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") throw bad("不是 WAV 音频");
  let fmt = null;
  for (let o = 12; o + 8 <= buf.length; ) {
    const id = buf.toString("ascii", o, o + 4);
    const size = buf.readUInt32LE(o + 4);
    if (id === "fmt ") fmt = { format: buf.readUInt16LE(o + 8), channels: buf.readUInt16LE(o + 10), rate: buf.readUInt32LE(o + 12), bits: buf.readUInt16LE(o + 22) };
    if (id === "data") {
      if (!fmt || fmt.format !== 1 || fmt.channels !== 1 || fmt.rate !== 16000 || fmt.bits !== 16) throw bad("需要 16 kHz 单声道 16 位 PCM WAV");
      return Math.min(size, buf.length - o - 8) / 32000;
    }
    o += 8 + size + (size & 1);
  }
  throw bad("WAV 里没有音频数据");
}

// ---------- local whisper.cpp ----------
function walk(dir, depth = 0) {
  if (depth > 3 || !fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name), depth + 1) : [path.join(dir, d.name)]));
}

function findServer(device = loadAsrSettings().whisper.device) {
  const configured = loadConfig().web?.asr?.whisper?.server;
  if (configured) return fs.existsSync(configured) ? configured : null;
  const exe = process.platform === "win32" ? "whisper-server.exe" : "whisper-server";
  const find = (dir) => walk(path.join(WHISPER_DIR, dir)).find((f) => path.basename(f) === exe) ?? null;
  const gpu = find("bin-cuda");
  const cpu = find("bin") ?? systemServer();
  return device === "cpu" ? cpu ?? null : device === "gpu" ? gpu ?? null : gpu ?? cpu;
}
/** macOS / Linux: whisper-server from Homebrew (`brew install whisper.cpp`) or anywhere on PATH. */
export function systemServer() {
  if (process.platform === "win32") return null;
  const dirs = ["/opt/homebrew/bin", "/usr/local/bin", ...String(process.env.PATH ?? "").split(path.delimiter)];
  return dirs.map((d) => path.join(d, "whisper-server")).find((f) => fs.existsSync(f)) ?? null;
}
// The CUDA build, or any build on Apple silicon (whisper.cpp uses Metal there).
const isGpuBuild = (bin) => Boolean(bin && (/[\\/]bin-cuda[\\/]/.test(bin) || (process.platform === "darwin" && process.arch === "arm64")));

// Better models first; large-v3-turbo is the sweet spot on CPU (quality close to large-v3, much faster).
const MODEL_ORDER = ["large-v3-turbo-q5_0", "large-v3-turbo-q8_0", "large-v3-turbo", "large-v3-q5_0", "large-v3", "medium-q5_0", "medium", "small", "small-q5_1", "base", "tiny"];
function whisperModels() {
  const dirs = [path.join(WHISPER_DIR, "models"), loadConfig().web?.asr?.whisper?.modelsDir].filter(Boolean);
  const files = dirs.flatMap((d) => walk(d)).filter((f) => /^ggml-.+\.bin$/.test(path.basename(f)) && !/silero|vad/i.test(f));
  const rank = (n) => (MODEL_ORDER.indexOf(n) + 1 || 99);
  return files.map((file) => ({ name: path.basename(file).slice(5, -4), file })).sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
}

function pickModel(name, models = whisperModels()) {
  return models.find((m) => m.name === name) ?? models[0] ?? null;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer().once("error", reject);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

// whisper-server keeps the model in memory between requests. It listens on 127.0.0.1 only, on a random
// port and under a random path prefix, so other local pages can't find it (it sends CORS headers for *).
const whisper = {
  child: null, url: null, model: null, ready: null, stderr: "", timer: null,
  async ensure(bin, model) {
    if (this.child && this.model === model.file && this.bin === bin) return this.ready;
    this.stop();
    const port = await freePort();
    const prefix = "/" + crypto.randomBytes(16).toString("hex");
    const threads = Number(loadConfig().web?.asr?.whisper?.threads) || Math.min(16, Math.max(4, os.availableParallelism?.() ?? os.cpus().length));
    const child = spawn(bin, ["-m", model.file, "--host", "127.0.0.1", "--port", String(port), "--request-path", prefix, "-t", String(threads), "-l", "ja", "-nt"], {
      cwd: path.dirname(bin), stdio: ["ignore", "ignore", "pipe"], windowsHide: true,
    });
    Object.assign(this, { child, bin, url: `http://127.0.0.1:${port}${prefix}`, model: model.file, stderr: "" });
    child.stderr.on("data", (d) => { this.stderr = (this.stderr + d).slice(-2000); });
    const exited = new Promise((_, reject) => child.once("exit", (code) => {
      if (this.child === child) Object.assign(this, { child: null, bin: null, url: null, model: null, ready: null });
      reject(new Error(`whisper-server 退出了（code ${code}）：${this.stderr.trim().split("\n").slice(-3).join(" ")}`));
    }));
    exited.catch(() => {});
    const healthy = (async () => {
      for (const t = Date.now(); Date.now() - t < 120000; await new Promise((r) => setTimeout(r, 200))) {
        if (this.child !== child) throw new Error("whisper-server 已停止");
        const ok = await fetch(`${this.url}/health`).then((r) => r.ok, () => false);
        if (ok) return;
      }
      throw new Error("whisper-server 启动超时");
    })();
    this.ready = Promise.race([healthy, exited]);
    this.ready.catch(() => { if (this.child === child) this.stop(); });
    return this.ready;
  },
  touch() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.stop(), IDLE_MS);
    this.timer.unref?.();
  },
  stop() {
    clearTimeout(this.timer);
    this.child?.kill();
    Object.assign(this, { child: null, url: null, model: null, ready: null });
  },
};
process.on("exit", () => whisper.child?.kill());

let queue = Promise.resolve(); // whisper-server handles one request at a time anyway
async function transcribeWhisper(wav, lang, prompt, model = pickModel(loadAsrSettings().whisper.model)) {
  const bin = findServer();
  if (!bin) throw Object.assign(new Error("还没有安装本机 Whisper：设置 → 语音输入 → 本机 Whisper → 一键安装"), { status: 409 });
  if (!model) throw Object.assign(new Error("没有找到 Whisper 模型：在 设置 → 语音输入 → 本机 Whisper 里下载"), { status: 409 });
  const run = queue.then(async () => {
    const t = Date.now();
    await whisper.ensure(bin, model);
    const load = (Date.now() - t) / 1000;
    whisper.touch();
    const fd = new FormData();
    fd.append("file", new Blob([wav], { type: "audio/wav" }), "speech.wav");
    fd.append("language", lang);
    fd.append("prompt", prompt);
    fd.append("response_format", "verbose_json");
    fd.append("temperature", "0");
    const res = await fetch(`${whisper.url}/inference`, { method: "POST", body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw new Error("Whisper 识别失败：" + (data.error ?? res.statusText));
    return { text: String(data.text ?? ""), model: model.name, lang, score: confidence(data.segments), load };
  });
  queue = run.catch(() => {});
  return run;
}

/** Duration-weighted mean avg_logprob of whisper's segments (closer to 0 = more confident). */
function confidence(segments = []) {
  let sum = 0, total = 0;
  for (const sg of segments) {
    if (typeof sg.avg_logprob !== "number") continue;
    const w = Math.max(0.1, (sg.end ?? 0) - (sg.start ?? 0));
    sum += sg.avg_logprob * w;
    total += w;
  }
  return total ? sum / total : -Infinity;
}

/** Decode as Japanese and as Chinese, keep the more confident one. */
async function transcribeWhisperMix(wav, model) {
  const ja = await transcribeWhisper(wav, "ja", promptFor("ja"), model);
  const zh = await transcribeWhisper(wav, "zh", promptFor("zh"), model);
  const best = zh.score > ja.score ? zh : ja;
  return { ...best, load: ja.load + zh.load, mix: { ja: ja.score, zh: zh.score } };
}

export const stopWhisper = () => whisper.stop();

/** Start whisper-server ahead of the first recording so the model is loaded by the time it is needed. */
export function warmWhisper() {
  const bin = findServer();
  const model = pickModel(loadAsrSettings().whisper.model);
  if (!bin || !model) return false;
  whisper.ensure(bin, model).then(() => whisper.touch(), () => {});
  return true;
}

// ---------- OpenAI ----------
async function transcribeOpenAI(wav, lang, prompt) {
  const key = openaiKey();
  if (!key) throw Object.assign(new Error("还没有设置 OpenAI API key（设置 → 语音识别）"), { status: 409 });
  const model = loadAsrSettings().openai.model;
  const fd = new FormData();
  fd.append("file", new Blob([wav], { type: "audio/wav" }), "speech.wav");
  fd.append("model", model);
  fd.append("response_format", "json");
  fd.append("prompt", prompt);
  // gpt-transcribe takes the list of expected languages; whisper-1 only one. The gpt-4o models get none,
  // so a forced language doesn't push them to translate the mixed-in parts.
  const langs = lang === "mix" ? ["ja", "zh", "en"] : [lang, ...["ja", "zh", "en"].filter((x) => x !== lang)];
  if (model === "gpt-transcribe") for (const l of langs) fd.append("languages[]", l);
  if (model === "whisper-1" && lang !== "mix") fd.append("language", lang);
  if (model === "gpt-transcribe") for (const k of keywords()) fd.append("keywords[]", k);
  const res = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: fd, signal: AbortSignal.timeout(120000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error("OpenAI 识别失败：" + (data.error?.message ?? res.statusText)), { status: res.status === 401 ? 401 : 502 });
  return { text: String(data.text ?? ""), model };
}

// ---------- entry ----------
function keywords() {
  const k = loadConfig().web?.asr?.keywords;
  return Array.isArray(k) ? k.map((s) => String(s).replace(/[<>\r\n]/g, "").trim()).filter(Boolean).slice(0, 50) : [];
}

function promptFor(lang) {
  if (lang === "mix") lang = "zh"; // mixed questions are usually framed in Chinese around Japanese phrases
  const custom = loadConfig().web?.asr?.prompt?.[lang];
  const terms = keywords();
  return (typeof custom === "string" && custom ? custom : PROMPTS[lang]) + (terms.length ? " " + terms.join("、") : "");
}

/** wav: Buffer from the page; lang: the main language spoken ("ja" | "zh"), or "mix" for both within one utterance. */
export async function transcribe(wav, { lang = "ja", engine } = {}) {
  const seconds = wavSeconds(wav);
  if (seconds > MAX_SECONDS + 1) throw Object.assign(new Error(`录音太长（最多 ${MAX_SECONDS} 秒）`), { status: 413 });
  if (seconds < 0.3) throw Object.assign(new Error("录音太短"), { status: 400 });
  lang = LANGS.includes(lang) ? lang : "ja";
  engine = ENGINES.includes(engine) && engine !== "browser" ? engine : loadAsrSettings().engine;
  if (engine === "browser") throw Object.assign(new Error("当前的语音识别引擎是浏览器"), { status: 400 });
  const t = Date.now();
  const out = engine === "openai" ? await transcribeOpenAI(wav, lang, promptFor(lang))
    : lang === "mix" ? await transcribeWhisperMix(wav)
    : await transcribeWhisper(wav, lang, promptFor(lang));
  return { ...out, text: tidy(out.text), engine, seconds: Math.round(seconds * 10) / 10, elapsed: Math.round((Date.now() - t) / 100) / 10 };
}

/** The same recording through every installed Whisper model, plus OpenAI when a key is set, so the user can
 *  pick the most accurate one for their own voice. One at a time: switching models restarts whisper-server
 *  (its load time is reported apart from the decoding time). Afterwards the chosen model is loaded again. */
export async function compareTranscribe(wav, { lang = "ja" } = {}) {
  const seconds = wavSeconds(wav);
  if (seconds > 31) throw Object.assign(new Error("对比识别最多 30 秒"), { status: 413 });
  if (seconds < 0.3) throw Object.assign(new Error("录音太短"), { status: 400 });
  lang = LANGS.includes(lang) ? lang : "ja";
  const results = [];
  const timed = async (engine, name, fn) => {
    const t = Date.now();
    try {
      const out = await fn();
      const elapsed = (Date.now() - t) / 1000 - (out.load ?? 0);
      results.push({ engine, model: name, text: tidy(out.text), elapsed: Math.round(elapsed * 100) / 100, load: out.load ? Math.round(out.load * 10) / 10 : 0 });
    } catch (e) { results.push({ engine, model: name, error: e.message }); }
  };
  if (findServer()) {
    for (const model of whisperModels()) {
      await timed("whisper", model.name, () => (lang === "mix" ? transcribeWhisperMix(wav, model) : transcribeWhisper(wav, lang, promptFor(lang), model)));
    }
    warmWhisper();
  }
  if (openaiKey()) await timed("openai", loadAsrSettings().openai.model, () => transcribeOpenAI(wav, lang, promptFor(lang)));
  const s = loadAsrSettings();
  const current = s.engine === "openai" ? s.openai.model : s.engine === "whisper" ? pickModel(s.whisper.model)?.name : null;
  return { seconds: Math.round(seconds * 10) / 10, lang, gpu: isGpuBuild(findServer()), current, results };
}

// Whisper's classic hallucinations on silence or noise (subtitle credits from its training data).
const HALLUCINATIONS = /^(ご視聴ありがとうございました|ご清聴ありがとうございました|字幕(制作|提供)?.*|チャンネル登録.*|请不吝点赞.*|謝謝觀看|谢谢观看|Thank you for watching\.?)[。.!！]?$/i;
// Also collapses decoder loops ("何の意味ではない。何の意味ではない。何の意味ではない。…").
function tidy(text) {
  const t = text.replace(/\s*\n\s*/g, "").replace(/(.{4,}?)\1{2,}/g, "$1").trim();
  return HALLUCINATIONS.test(t) ? "" : t;
}
