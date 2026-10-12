// Interview clock shared by session.mjs (CLI + hook) and the web server.
import { SESSION_FILE, readJson } from "./store.mjs";

// Rough share of the interview each phase gets; the interviewer adapts, this is only a pacing hint.
export const PHASES = [
  [0.1, "導入・自己紹介"],
  [0.35, "経歴・ガクチカの深掘り"],
  [0.55, "志望動機・企業/職種理解"],
  [0.8, "職種適性・技術・価値観"],
  [0.92, "逆質問"],
  [1.0, "クロージング"],
];

export const activeSession = () => readJson(SESSION_FILE, null);

export function clock(s, now = Date.now()) {
  const elapsed = (now - Date.parse(s.startedAt)) / 60000;
  const ratio = elapsed / s.minutes;
  const phase = ratio >= 1 ? "時間超過 → すぐにクロージングへ" : PHASES.find(([end]) => ratio < end)[1];
  return { elapsed: Math.floor(elapsed), remaining: Math.max(0, Math.ceil(s.minutes - elapsed)), phase };
}
