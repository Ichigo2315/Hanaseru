// Web UI settings: which AI engine runs the sessions (Claude Code or Codex) and the model options per engine.
// Saved in data/settings.json; defaults can be set in hanaseru.config.json under "web".
import path from "node:path";
import { DATA, loadConfig, readJson, writeJson } from "./store.mjs";

const FILE = path.join(DATA, "settings.json");
export const PROVIDERS = ["claude", "codex"];
export const ROLES = ["interviewer", "review", "prep", "study"];
export const MODELS = ["", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]; // "" = follow Claude Code's own setting
export const EFFORTS = ["", "low", "medium", "high", "xhigh", "max"];
export const THINKING = ["", "disabled"]; // "" = model default (adaptive)
export const CODEX_EFFORTS = ["", "minimal", "low", "medium", "high", "xhigh"]; // "" = Codex's own default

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

// Codex model names change often, so any plausible id is accepted ("" = Codex's default model).
function cleanCodex(v = {}) {
  const model = typeof v.model === "string" && /^[\w.:-]{0,64}$/.test(v.model.trim()) ? v.model.trim() : "";
  return { model, effort: CODEX_EFFORTS.includes(v.effort) ? v.effort : "" };
}

function build(provider, agent, codex) {
  return {
    provider: PROVIDERS.includes(provider) ? provider : "claude",
    agent: Object.fromEntries(ROLES.map((r) => [r, clean(r, agent?.[r])])),
    codex: cleanCodex(codex),
  };
}

export function defaultSettings() {
  const web = loadConfig().web ?? {};
  return build(web.provider, web.agent, web.codex);
}

export function loadSettings() {
  const d = defaultSettings();
  const saved = readJson(FILE, {});
  const agent = Object.fromEntries(ROLES.map((r) => [r, { ...d.agent[r], ...saved.agent?.[r] }]));
  return build(saved.provider ?? d.provider, agent, { ...d.codex, ...saved.codex });
}

export function saveSettings(input) {
  const cur = loadSettings();
  const agent = Object.fromEntries(ROLES.map((r) => [r, { ...cur.agent[r], ...input?.agent?.[r] }]));
  const next = build(input?.provider ?? cur.provider, agent, { ...cur.codex, ...input?.codex });
  writeJson(FILE, { ...readJson(FILE, {}), ...next });
  return next;
}
