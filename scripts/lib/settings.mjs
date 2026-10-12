// Web UI settings: which model (and options) each agent role uses.
// Saved in data/settings.json; defaults can be set in hanaseru.config.json under "web".
import path from "node:path";
import { DATA, loadConfig, readJson, writeJson } from "./store.mjs";

const FILE = path.join(DATA, "settings.json");
export const ROLES = ["interviewer", "review", "prep", "study"];
export const MODELS = ["", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]; // "" = follow Claude Code's own setting
export const EFFORTS = ["", "low", "medium", "high", "xhigh", "max"];
export const THINKING = ["", "disabled"]; // "" = model default (adaptive)

const BUILTIN = {
  interviewer: { model: "claude-sonnet-5-5", effort: "", thinking: "", fast: false },
  review: { model: "claude-opus-5-5", effort: "", thinking: "", fast: false },
  prep: { model: "claude-sonnet-5-5", effort: "", thinking: "", fast: false, maxTurns: null },
  study: { model: "claude-sonnet-5-5", effort: "", thinking: "", fast: false },
};

function clean(role, v = {}) {
  const base = BUILTIN[role];
  const out = { ...base };
  if (MODELS.includes(v.model)) out.model = v.model;
  if (EFFORTS.includes(v.effort)) out.effort = v.effort;
  if (THINKING.includes(v.thinking)) out.thinking = v.thinking;
  if (typeof v.fast === "boolean") out.fast = v.fast;
  if ("maxTurns" in base) out.maxTurns = Number.isInteger(v.maxTurns) && v.maxTurns > 0 ? v.maxTurns : null;
  return out;
}

export function defaultSettings() {
  const cfg = loadConfig().web?.agent ?? {};
  return { agent: Object.fromEntries(ROLES.map((r) => [r, clean(r, cfg[r])])) };
}

export function loadSettings() {
  const defaults = defaultSettings();
  const saved = readJson(FILE, {}).agent ?? {};
  return { agent: Object.fromEntries(ROLES.map((r) => [r, clean(r, { ...defaults.agent[r], ...saved[r] })])) };
}

export function saveSettings(input) {
  const current = loadSettings();
  const agent = Object.fromEntries(ROLES.map((r) => [r, clean(r, { ...current.agent[r], ...input?.agent?.[r] })]));
  writeJson(FILE, { agent });
  return { agent };
}
