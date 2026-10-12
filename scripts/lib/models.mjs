// One model pool across both engines, read from the installed CLIs so it follows their updates.
//   Claude Code: the Agent SDK's supportedModels()      Codex: `codex debug models` (its model catalog)
// Ids are "<engine>:<model>", e.g. "claude:claude-sonnet-5-5", "codex:gpt-6-luna"; "<engine>:" (empty model)
// means that engine's own default.
import { execFile } from "node:child_process";
import { childEnv, supportedModels } from "./agent.mjs";
import { cli } from "./providers.mjs";

export const engineOf = (id) => (String(id ?? "").startsWith("codex:") ? "codex" : "claude");
export const modelOf = (id) => String(id ?? "").replace(/^(claude|codex):/, "");

function codexCatalog() {
  const c = cli("codex");
  if (!c) return Promise.resolve([]);
  return new Promise((resolve) => {
    execFile(c[0], [...c.slice(1), "debug", "models"], { env: childEnv(), timeout: 20000, maxBuffer: 32 << 20, windowsHide: true }, (err, stdout) => {
      try { resolve(err ? [] : JSON.parse(stdout).models ?? []); } catch { resolve([]); }
    });
  });
}

let cache = { at: 0, value: null };
/** [{ id, engine, model, name, efforts, defaultEffort, fast, fastNote, isDefault }] */
export async function modelPool({ fresh = false } = {}) {
  if (!fresh && cache.value && Date.now() - cache.at < 10 * 60_000) return cache.value;
  const [claude, codex] = await Promise.all([supportedModels({ fresh }).catch(() => []), codexCatalog()]);
  const pool = [
    ...claude.map((m) => ({
      id: `claude:${m.value === "default" ? "" : m.value}`,
      engine: "claude",
      model: m.value === "default" ? "" : m.value,
      resolved: m.resolved ?? m.value, // the full id Claude Code reports while running, e.g. claude-sonnet-5-5
      name: m.value === "default" ? "默认（跟随 Claude Code 设置）" : (m.name ?? m.value),
      efforts: m.efforts ?? [],
      defaultEffort: null,
      fast: Boolean(m.fast),
      fastNote: "输出约快 2.5 倍；订阅用户从 usage credits 扣费，费用更高",
      isDefault: m.value === "default",
    })),
    { id: "codex:", engine: "codex", model: "", name: "默认（跟随 Codex 设置）", efforts: [], defaultEffort: null, fast: false, fastNote: "", isDefault: true },
    ...codex
      .filter((m) => m.visibility === "list")
      .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99))
      .map((m) => {
        const tier = (m.service_tiers ?? []).find((t) => t.id === "priority");
        return {
          id: `codex:${m.slug}`,
          engine: "codex",
          model: m.slug,
          resolved: m.slug,
          name: m.display_name ?? m.slug,
          efforts: (m.supported_reasoning_levels ?? []).map((l) => l.effort ?? l).filter(Boolean),
          defaultEffort: m.default_reasoning_level ?? null,
          fast: Boolean(tier),
          fastNote: tier?.description ?? "",
          isDefault: false,
        };
      }),
  ];
  cache = { at: Date.now(), value: pool };
  return pool;
}

/** The pool entry for a settings id; unknown ids (e.g. a model the CLI no longer lists) get a bare entry. */
export function findModel(pool, id) {
  return pool?.find((m) => m.id === id) ?? { id, engine: engineOf(id), model: modelOf(id), name: modelOf(id) || "默认", efforts: [], fast: false };
}
