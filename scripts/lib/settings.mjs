// Web UI settings: the model (and its options) each role uses, picked from one pool across Claude Code and Codex.
// Model ids are "<engine>:<model>" (see models.mjs); the engine a session runs on follows from its role's model.
// Saved in data/settings.json; defaults can be set in hanaseru.config.json under "web.agent".
import path from "node:path";
import { DATA, loadConfig, readJson, writeJson } from "./store.mjs";

const FILE = path.join(DATA, "settings.json");
export const ROLES = ["interviewer", "review", "prep", "study"];
/** Which role's model decides the engine of a session of each kind. */
export const KIND_ROLE = { interview: "interviewer", prep: "prep", study: "study" };
export const EFFORTS = ["", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"]; // union of both engines; "" = model default
export const THINKING = ["", "disabled"]; // Claude only; "" = model default (adaptive)

const BUILTIN = {
  interviewer: { model: "claude:sonnet", effort: "", thinking: "", fast: false },
  review: { model: "claude:opus", effort: "", thinking: "", fast: false },
  prep: { model: "claude:sonnet", effort: "", thinking: "", fast: false, maxTurns: null },
  study: { model: "claude:sonnet", effort: "", thinking: "", fast: false },
};
const MODEL_ID = /^(claude|codex):[\w.:\-[\]]{0,80}$/;

// Older settings: bare Claude model ids, plus a global { provider: "codex", codex: { model, effort } }.
function migrate(role, v, legacy) {
  if (!v || typeof v.model !== "string" || MODEL_ID.test(v.model)) return v;
  if (legacy.provider === "codex") return { ...v, model: `codex:${legacy.codex?.model ?? ""}`, effort: legacy.codex?.effort ?? "" };
  return { ...v, model: `claude:${v.model}` };
}

function clean(role, v = {}) {
  const base = BUILTIN[role];
  const out = { ...base };
  if (MODEL_ID.test(v.model ?? "")) out.model = v.model;
  if (EFFORTS.includes(v.effort)) out.effort = v.effort;
  if (THINKING.includes(v.thinking)) out.thinking = v.thinking;
  if (typeof v.fast === "boolean") out.fast = v.fast;
  if ("maxTurns" in base) out.maxTurns = Number.isInteger(v.maxTurns) && v.maxTurns > 0 ? v.maxTurns : null;
  if (out.model.startsWith("codex:")) out.thinking = "";
  return out;
}

function build(agent, legacy = {}) {
  return { agent: Object.fromEntries(ROLES.map((r) => [r, clean(r, migrate(r, agent?.[r], legacy))])) };
}

export function defaultSettings() {
  const web = loadConfig().web ?? {};
  return build(web.agent, web);
}

export function loadSettings() {
  const d = defaultSettings();
  const saved = readJson(FILE, {});
  const agent = Object.fromEntries(ROLES.map((r) => [r, { ...d.agent[r], ...migrate(r, saved.agent?.[r], saved) }]));
  return build(agent);
}

/** Merge a partial { agent: { role: {...} } } into the saved settings. Unknown top-level keys are kept. */
export function saveSettings(input) {
  const cur = loadSettings();
  const agent = Object.fromEntries(ROLES.map((r) => [r, { ...cur.agent[r], ...input?.agent?.[r] }]));
  const next = build(agent);
  const { provider, codex, ...rest } = readJson(FILE, {}); // drop the pre-pool keys once settings are saved
  writeJson(FILE, { ...rest, ...next });
  return next;
}
