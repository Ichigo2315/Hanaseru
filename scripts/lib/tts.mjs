// Text-to-speech with OpenAI for the interviewer's voice (the default is the browser's own speechSynthesis,
// which needs nothing from the server). Uses the same OpenAI key as speech recognition; billed per use.
import { openaiKey } from "./asr.mjs";

export const TTS_MODELS = ["gpt-4o-mini-tts", "tts-1-hd", "tts-1"];
export const TTS_VOICES = ["coral", "sage", "ash", "alloy", "ballad", "echo", "fable", "nova", "onyx", "shimmer", "verse"];
const OLD_VOICES = new Set(["alloy", "ash", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer"]); // tts-1 / tts-1-hd
// Only gpt-4o-mini-tts takes instructions.
const INSTRUCTIONS = "日本企業の新卒・中途採用面接の面接官として話してください。落ち着いた丁寧な口調で、はっきりと、自然な速さで。";

/** { text, model, voice, speed } → mp3 Buffer */
export async function synthesize({ text, model, voice, speed } = {}) {
  const key = openaiKey();
  if (!key) throw Object.assign(new Error("还没有设置 OpenAI API key（设置 → 语音输入 → OpenAI）"), { status: 409 });
  text = String(text ?? "").trim().slice(0, 4000);
  if (!text) throw Object.assign(new Error("没有要朗读的文字"), { status: 400 });
  model = TTS_MODELS.includes(model) ? model : TTS_MODELS[0];
  voice = TTS_VOICES.includes(voice) && (model === "gpt-4o-mini-tts" || OLD_VOICES.has(voice)) ? voice : "coral";
  const body = { model, voice, input: text, response_format: "mp3" };
  const s = Number(speed);
  if (s >= 0.5 && s <= 2) body.speed = s;
  if (model === "gpt-4o-mini-tts") body.instructions = INSTRUCTIONS;
  const res = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw Object.assign(new Error("OpenAI 朗读失败：" + (data.error?.message ?? res.statusText)), { status: res.status === 401 ? 401 : 502 });
  }
  return Buffer.from(await res.arrayBuffer());
}
