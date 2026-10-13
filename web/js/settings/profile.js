// 我的资料: learner level, uploaded documents, target companies.
import { api } from "../core/api.js";
import { $, esc, toast } from "../core/dom.js";
import { renderInterviewSetup } from "../interview/chat.js";
import { renderOnboard } from "../views/onboard.js";

export let profile = null; // from /api/profile
export async function loadProfile() {
  try { profile = await api("/api/profile"); } catch { profile = null; }
  return profile;
}
export const KB = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1e3)) + " KB");
export async function renderProfile() {
  const box = $("#profile-box");
  if (!profile) await loadProfile();
  if (!profile) { box.innerHTML = '<p class="help">读取失败</p>'; return; }
  const p = profile;
  const kinds = Object.entries(p.kinds);
  const fileRow = ([kind, label]) => `<div class="profile-row" data-kind="${kind}">
      <span class="lbl">${esc(label)}</span>
      <div class="file-list">
        ${p.uploads[kind].map((u) => `<span class="file-chip">${esc(u.name)} <small>${KB(u.size)}${u.converted ? " · 已转文字" : ""}</small><button type="button" data-del-file="${esc(u.name)}" title="删除" aria-label="删除">✕</button></span>`).join("")}
        ${(p.configured[kind] ?? []).map((n) => `<span class="file-chip cfg" title="来自 hanaseru.config.json">${esc(n)}</span>`).join("")}
        <label class="btn" style="cursor:pointer">上传<input type="file" multiple accept=".md,.txt,.markdown,.pdf,.docx" hidden data-upload="${kind}"></label>
        <span class="drop-hint">也可以把文件拖到这里</span>
      </div>
    </div>`;
  const rows = p.targets.length ? p.targets : [{ company: "", role: "", note: "" }];
  box.innerHTML = `
    <div class="profile-row">
      <label for="pf-level">日语水平</label>
      <textarea id="pf-level" placeholder="例：JLPT N1 160 分，日常会话没问题，遇到生词和复杂表达会卡住；商务日语练得不多">${esc(p.learner.level)}</textarea>
      <div class="asr-line">母语（讲解用的语言） <select id="pf-lang">${Object.entries(p.languages).map(([v, l]) => `<option value="${v}"${v === p.learner.nativeLanguage ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></div>
    </div>
    ${kinds.map(fileRow).join("")}
    <div class="profile-row">
      <span class="lbl">目标公司 <small class="muted" style="font-weight:400">面试页的公司列表来自这里；岗位和备注越具体，问题越贴近</small></span>
      <div class="targets" id="pf-targets">${rows.map(targetRow).join("")}</div>
      <div><button type="button" class="btn" id="pf-add">＋ 添加公司</button>${p.configured.targets?.length ? `<span class="help"> 另外还有 hanaseru.config.json 里的 ${esc(p.configured.targets.join("、"))}</span>` : ""}</div>
    </div>`;
  let timer = 0;
  const saveLearner = () => api("/api/profile", { learner: { level: $("#pf-level").value, nativeLanguage: $("#pf-lang").value } }).then((d) => { profile = d; renderOnboard(); }).catch((e) => toast("保存失败：" + e.message));
  $("#pf-level").oninput = () => { clearTimeout(timer); timer = setTimeout(saveLearner, 700); };
  $("#pf-level").onblur = () => { clearTimeout(timer); saveLearner(); };
  $("#pf-lang").onchange = saveLearner;
  const saveTargets = () => {
    const targets = [...document.querySelectorAll("#pf-targets .target-row")].map((r) => ({ company: r.children[0].value, role: r.children[1].value, note: r.children[2].value }));
    return api("/api/profile", { targets }).then((d) => { profile = { ...d }; renderOnboard(); renderInterviewSetup().catch(() => {}); }).catch((e) => toast("保存失败：" + e.message));
  };
  let ttimer = 0;
  $("#pf-targets").oninput = () => { clearTimeout(ttimer); ttimer = setTimeout(saveTargets, 700); };
  $("#pf-targets").onclick = (e) => {
    if (!e.target.closest("[data-del-target]")) return;
    e.target.closest(".target-row").remove();
    if (!$("#pf-targets").children.length) $("#pf-targets").insertAdjacentHTML("beforeend", targetRow({}));
    saveTargets();
  };
  $("#pf-add").onclick = () => { $("#pf-targets").insertAdjacentHTML("beforeend", targetRow({})); $("#pf-targets").lastElementChild.querySelector("input").focus(); };
  const upload = async (kind, files) => {
    for (const file of files) {
      if (file.size > 10 * 1024 * 1024) { toast(`${file.name} 太大（最多 10 MB）`); continue; }
      try {
        const res = await fetch(`/api/profile/upload?kind=${kind}&name=${encodeURIComponent(file.name)}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || res.statusText);
        profile = d;
      } catch (e) { toast(`${file.name}：${e.message}`); }
    }
    renderProfile();
    renderOnboard();
  };
  box.querySelectorAll("[data-upload]").forEach((inp) => { inp.onchange = () => upload(inp.dataset.upload, [...inp.files]); });
  box.querySelectorAll(".profile-row[data-kind]").forEach((row) => {
    row.ondragover = (e) => { e.preventDefault(); row.classList.add("drag"); };
    row.ondragleave = () => row.classList.remove("drag");
    row.ondrop = (e) => { e.preventDefault(); row.classList.remove("drag"); upload(row.dataset.kind, [...e.dataTransfer.files]); };
    row.onclick = async (e) => {
      const name = e.target.closest("[data-del-file]")?.dataset.delFile;
      if (!name || !confirm(`删除 ${name}？`)) return;
      try { profile = await api("/api/profile/delete", { kind: row.dataset.kind, name }); } catch (err) { toast("删除失败：" + err.message); }
      renderProfile();
      renderOnboard();
    };
  });
}
export function targetRow(t) {
  return `<div class="target-row"><input placeholder="公司（例：SEGA）" value="${esc(t.company ?? "")}" aria-label="公司"><input placeholder="岗位 / 职种（例：开发职 · 服务器）" value="${esc(t.role ?? "")}" aria-label="岗位"><input placeholder="备注（工作内容、语言要求、截止日…）" value="${esc(t.note ?? "")}" aria-label="备注"><button type="button" data-del-target title="删除这一行" aria-label="删除">✕</button></div>`;
}
