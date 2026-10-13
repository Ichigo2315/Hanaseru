// Installs local Whisper (whisper.cpp) for voice input into data/whisper/ (gitignored): the whisper-server
// build (Windows x64: CPU, plus CUDA when an NVIDIA GPU is present) and the speech models. Used by the
// settings page (one job at a time, progress polled) and by `npm run whisper-setup`.
// Sources: whisper.cpp's official GitHub release and ggerganov/whisper.cpp on Hugging Face.
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { WHISPER_DIR, systemServer } from "./asr.mjs";

const RELEASE = "b5454"; // = v1.9.5, 2026-10-06
const BIN_URL = `https://github.com/ggml-org/whisper.cpp/releases/download/${RELEASE}/whisper-bin-x64.zip`;
// CUDA 12.4 build (bundles the CUDA runtime); also runs on newer GPUs such as the RTX 50 series.
const CUDA_URL = `https://github.com/ggml-org/whisper.cpp/releases/download/${RELEASE}/whisper-bin-win-cuda-12.4.0-x64.zip`;
const MODEL_URL = (name) => `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${name}.bin`;
export const BIN_DIR = path.join(WHISPER_DIR, "bin");
export const CUDA_DIR = path.join(WHISPER_DIR, "bin-cuda");
const MODELS_DIR = path.join(WHISPER_DIR, "models");

/** Models offered for download, best first. mb: download size. */
export const MODEL_CATALOG = [
  { name: "large-v3-turbo-q5_0", mb: 574, note: "推荐：快，准确度接近 large-v3" },
  { name: "large-v3", mb: 3095, note: "最准；有 NVIDIA 显卡时推荐，只用 CPU 会慢好几倍" },
  { name: "large-v3-turbo", mb: 1624, note: "turbo 的完整精度版" },
  { name: "medium", mb: 1533, note: "" },
  { name: "small", mb: 488, note: "最快，但中文词常被写成片假名" },
];
export const DEFAULT_MODEL = MODEL_CATALOG[0].name;
/** Homebrew's brew, if installed (macOS): whisper-server comes from `brew install whisper.cpp` there. */
export function brewPath() {
  if (process.platform !== "darwin") return null;
  return ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"].find((f) => fs.existsSync(f)) ?? null;
}
const winX64 = process.platform === "win32" && process.arch === "x64";
export const canInstallServer = winX64 || Boolean(brewPath());

let gpuName; // undefined = not checked yet
/** Name of the NVIDIA GPU (via nvidia-smi), or null. */
export function nvidiaGpu() {
  if (gpuName !== undefined) return gpuName;
  try { gpuName = execFileSync("nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"], { encoding: "utf8", windowsHide: true, timeout: 10000 }).trim().split("\n")[0] || null; }
  catch { gpuName = null; }
  return gpuName;
}

export const modelFile = (name) => path.join(MODELS_DIR, `ggml-${name}.bin`);
export const installedModels = () => (fs.existsSync(MODELS_DIR) ? fs.readdirSync(MODELS_DIR).filter((f) => /^ggml-.+\.bin$/.test(f)).map((f) => f.slice(5, -4)) : []);

// ---------- the job ----------
const job = { running: false, steps: [], step: null, received: 0, total: 0, detail: "", error: null, finishedAt: null };
export const installStatus = () => ({ ...job, steps: job.steps.map((s) => ({ ...s })) });

async function download(url, file, onProgress) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`下载失败（HTTP ${res.status}）：${url}`);
  const total = Number(res.headers.get("content-length")) || 0;
  let got = 0;
  onProgress?.(0, total);
  const body = Readable.fromWeb(res.body);
  body.on("data", (c) => { got += c.length; onProgress?.(got, total); });
  await pipeline(body, fs.createWriteStream(file + ".part"));
  fs.renameSync(file + ".part", file);
}

function unzip(zip, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const tar = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"); // bsdtar, in Windows 10+
  return new Promise((resolve, reject) => execFile(tar, ["-xf", zip, "-C", dir], { windowsHide: true }, (err) => (err ? reject(err) : resolve())));
}

/** The steps needed for { server, gpu, model }: server/gpu only on Windows x64 and when missing. */
function plan({ server = true, gpu = "auto", model = null } = {}) {
  const steps = [];
  if (server && winX64 && !fs.existsSync(BIN_DIR)) steps.push({ id: "cpu", label: "whisper.cpp（CPU 版，约 9 MB）" });
  if (server && !winX64 && brewPath() && !systemServer()) steps.push({ id: "brew", label: "whisper.cpp（Homebrew 安装，Apple 芯片用 Metal 加速，要几分钟）" });
  const wantGpu = gpu === true || (gpu === "auto" && Boolean(nvidiaGpu()));
  if (server && winX64 && wantGpu && !fs.existsSync(CUDA_DIR)) steps.push({ id: "gpu", label: "whisper.cpp（NVIDIA 显卡版，约 685 MB）" });
  if (model && !fs.existsSync(modelFile(model))) {
    const m = MODEL_CATALOG.find((c) => c.name === model);
    steps.push({ id: "model", model, label: `模型 ${model}${m ? `（约 ${m.mb >= 1000 ? (m.mb / 1000).toFixed(1) + " GB" : m.mb + " MB"}）` : ""}` });
  }
  return steps;
}

function brewInstall(onLine) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, HOMEBREW_NO_AUTO_UPDATE: "1", HOMEBREW_NO_INSTALL_CLEANUP: "1", HOMEBREW_NO_ENV_HINTS: "1" };
    const proc = execFile(brewPath(), ["install", "whisper.cpp"], { env, maxBuffer: 64 << 20 }, (err, stdout, stderr) =>
      err ? reject(new Error("brew install whisper.cpp 失败：" + String(stderr || err.message).trim().split("\n").slice(-2).join(" "))) : resolve());
    proc.stdout?.on("data", (d) => onLine?.(String(d).trim().split("\n").pop()));
  });
}

async function runStep(step, onProgress) {
  const progress = (got, total) => { job.received = got; job.total = total; onProgress?.(step, got, total); };
  if (step.id === "brew") {
    await brewInstall((line) => { job.detail = line; });
    if (!systemServer()) throw new Error("装好了 whisper.cpp，但没找到 whisper-server");
  } else if (step.id === "cpu" || step.id === "gpu") {
    const dir = step.id === "cpu" ? BIN_DIR : CUDA_DIR;
    const zip = path.join(WHISPER_DIR, `${path.basename(dir)}-${RELEASE}.zip`);
    await download(step.id === "cpu" ? BIN_URL : CUDA_URL, zip, progress);
    try { await unzip(zip, dir + ".tmp"); fs.renameSync(dir + ".tmp", dir); }
    finally { fs.rmSync(zip, { force: true }); fs.rmSync(dir + ".tmp", { recursive: true, force: true }); }
  } else {
    await download(MODEL_URL(step.model), modelFile(step.model), progress);
  }
}

/** Start installing in the background. { server: whisper-server too, gpu: "auto" | true | false, model }. */
export function startInstall(opts = {}) {
  if (job.running) throw Object.assign(new Error("已经在下载了"), { status: 409 });
  if (opts.model && !/^[\w.-]+$/.test(opts.model)) throw Object.assign(new Error("模型名不对"), { status: 400 });
  const steps = plan(opts);
  Object.assign(job, { running: steps.length > 0, steps: steps.map((s) => ({ ...s, state: "waiting" })), step: null, received: 0, total: 0, detail: "", error: null, finishedAt: steps.length ? null : Date.now() });
  if (!steps.length) return installStatus();
  (async () => {
    for (const s of job.steps) {
      job.step = s.id;
      s.state = "running";
      try { await runStep(s); s.state = "done"; }
      catch (e) { s.state = "failed"; job.error = e.message; break; }
    }
    Object.assign(job, { running: false, step: null, finishedAt: Date.now() });
  })();
  return installStatus();
}

/** For the command line: run the same steps in the foreground with a progress line. */
export async function installNow(opts = {}, log = console.log) {
  const steps = plan(opts);
  if (!steps.length) { log("✓ 已经安装好了"); return; }
  for (const s of steps) {
    log(`↓ ${s.label}`);
    let shown = 0;
    await runStep(s, (_, got, total) => {
      if (process.stdout.isTTY && got - shown > 5e6) { shown = got; process.stdout.write(`\r  ${(got / 1e6).toFixed(0)}${total ? ` / ${(total / 1e6).toFixed(0)}` : ""} MB`); }
    });
    if (process.stdout.isTTY) process.stdout.write("\n");
    log(`✓ ${s.label}`);
  }
}

/** Delete a downloaded model (not while it is being downloaded). */
export function deleteModel(name) {
  if (!/^[\w.-]+$/.test(name)) throw Object.assign(new Error("模型名不对"), { status: 400 });
  if (job.running && job.steps.some((s) => s.model === name)) throw Object.assign(new Error("正在下载这个模型"), { status: 409 });
  fs.rmSync(modelFile(name), { force: true });
}
