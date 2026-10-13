#!/usr/bin/env node
// Command-line version of 设置 → 语音输入 → 本机 Whisper → 安装 (the web UI does the same).
// Downloads whisper.cpp and a model into data/whisper/ (gitignored).
//   npm run whisper-setup                     whisper-server (Windows x64; plus the CUDA build when an NVIDIA GPU is found)
//                                             + large-v3-turbo-q5_0
//   npm run whisper-setup -- --model large-v3 another model: large-v3 | large-v3-turbo | medium | small …
//   npm run whisper-setup -- --model-only     only the model
//   npm run whisper-setup -- --gpu / --no-gpu always / never download the CUDA build
// Other platforms: build whisper.cpp (or `brew install whisper-cpp`) and set web.asr.whisper.server in hanaseru.config.json.
import { DEFAULT_MODEL, canInstallServer, installNow, nvidiaGpu } from "./lib/whisper-install.mjs";

const args = process.argv.slice(2);
const model = (args.includes("--model") && args[args.indexOf("--model") + 1]) || DEFAULT_MODEL;
if (!/^[\w.-]+$/.test(model)) throw new Error(`bad model name: ${model}`);
const server = !args.includes("--model-only");
const gpu = args.includes("--no-gpu") ? false : args.includes("--gpu") ? true : "auto";

if (server && !canInstallServer) console.log("Prebuilt whisper-server is only downloaded for Windows x64: build whisper.cpp yourself (or `brew install whisper-cpp`)\nand set web.asr.whisper.server in hanaseru.config.json. Continuing with the model only.");
if (server && gpu === "auto" && nvidiaGpu()) console.log(`NVIDIA GPU: ${nvidiaGpu()} — the CUDA build is downloaded too (skip with --no-gpu)`);
await installNow({ server, gpu, model });
console.log("Done. In the web UI: 设置 → 语音输入 → 语音识别引擎 → 本机 Whisper.");
