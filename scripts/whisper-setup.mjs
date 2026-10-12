#!/usr/bin/env node
// Download local Whisper (whisper.cpp) for the web UI's voice input into data/whisper/ (gitignored).
//   npm run whisper-setup                     CPU build for Windows x64 + large-v3-turbo-q5_0 (~560 MB in total)
//   npm run whisper-setup -- --model small    another model: tiny | base | small | medium | large-v3-turbo | large-v3-turbo-q5_0 …
//   npm run whisper-setup -- --model-only     only the model (whisper-server already installed or configured)
//   npm run whisper-setup -- --gpu            also the CUDA build for NVIDIA GPUs (~685 MB, tens of times faster);
//                                             asked automatically when nvidia-smi finds a GPU, --no-gpu skips it
// Sources: whisper.cpp's official GitHub release and ggerganov/whisper.cpp on Hugging Face.
// Other platforms: build whisper.cpp (or `brew install whisper-cpp`) and set web.asr.whisper.server in hanaseru.config.json.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { WHISPER_DIR } from "./lib/asr.mjs";

const RELEASE = "b5454"; // = v1.9.5, 2026-10-06
const BIN_URL = `https://github.com/ggml-org/whisper.cpp/releases/download/${RELEASE}/whisper-bin-x64.zip`;
// CUDA 12.4 build (bundles the CUDA runtime); also runs on newer GPUs such as the RTX 50 series.
const CUDA_URL = `https://github.com/ggml-org/whisper.cpp/releases/download/${RELEASE}/whisper-bin-win-cuda-12.4.0-x64.zip`;
const MODEL_URL = (name) => `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${name}.bin`;

const args = process.argv.slice(2);
const model = (args.includes("--model") && args[args.indexOf("--model") + 1]) || "large-v3-turbo-q5_0";
if (!/^[\w.-]+$/.test(model)) throw new Error(`bad model name: ${model}`);
const binDir = path.join(WHISPER_DIR, "bin");
const cudaDir = path.join(WHISPER_DIR, "bin-cuda");
const modelFile = path.join(WHISPER_DIR, "models", `ggml-${model}.bin`);

async function download(url, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 0;
  console.log(`↓ ${url}${total ? `  (${(total / 1e6).toFixed(0)} MB)` : ""}`);
  let got = 0;
  let shown = 0;
  const body = Readable.fromWeb(res.body);
  body.on("data", (c) => {
    got += c.length;
    if (process.stdout.isTTY && got - shown > 5e6) { shown = got; process.stdout.write(`\r  ${(got / 1e6).toFixed(0)}${total ? ` / ${(total / 1e6).toFixed(0)}` : ""} MB`); }
  });
  await pipeline(body, fs.createWriteStream(file + ".part"));
  if (process.stdout.isTTY) process.stdout.write("\n");
  fs.renameSync(file + ".part", file);
}

if (!args.includes("--model-only")) {
  if (process.platform !== "win32" || process.arch !== "x64") {
    console.log("Prebuilt whisper-server is only downloaded for Windows x64. Build whisper.cpp yourself (or `brew install whisper-cpp`)\nand set web.asr.whisper.server in hanaseru.config.json; continuing with the model only.");
  } else if (fs.existsSync(binDir)) {
    console.log(`✓ whisper.cpp already in ${binDir} (delete the folder to reinstall)`);
  } else {
    const zip = path.join(WHISPER_DIR, `whisper-bin-x64-${RELEASE}.zip`);
    await download(BIN_URL, zip);
    fs.mkdirSync(binDir, { recursive: true });
    execFileSync(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), ["-xf", zip, "-C", binDir], { stdio: "inherit" });
    fs.rmSync(zip);
    console.log(`✓ whisper.cpp ${RELEASE} → ${binDir}`);
  }
}

function nvidiaGpu() {
  try { return execFileSync("nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"], { encoding: "utf8", windowsHide: true }).trim().split("\n")[0] || null; }
  catch { return null; }
}
async function extract(url, dir, label) {
  const zip = path.join(WHISPER_DIR, `${path.basename(dir)}-${RELEASE}.zip`);
  await download(url, zip);
  fs.mkdirSync(dir, { recursive: true });
  execFileSync(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), ["-xf", zip, "-C", dir], { stdio: "inherit" });
  fs.rmSync(zip);
  console.log(`✓ whisper.cpp ${RELEASE} (${label}) → ${dir}`);
}

if (!args.includes("--model-only") && !args.includes("--no-gpu") && process.platform === "win32" && process.arch === "x64") {
  const gpu = nvidiaGpu();
  if (fs.existsSync(cudaDir)) console.log(`✓ CUDA build already in ${cudaDir}`);
  else if (args.includes("--gpu") || gpu) {
    console.log(gpu ? `NVIDIA GPU found: ${gpu} — downloading the CUDA build too (skip with --no-gpu)` : "Downloading the CUDA build (--gpu)");
    await extract(CUDA_URL, cudaDir, "CUDA");
  }
}

if (fs.existsSync(modelFile)) console.log(`✓ model already downloaded: ${modelFile}`);
else {
  await download(MODEL_URL(model), modelFile);
  console.log(`✓ model → ${modelFile}`);
}
console.log("Done. In the web UI: 设置 → 语音输入 → 语音识别引擎 → 本机 Whisper (运行设备: 自动 uses the GPU build when present).");
