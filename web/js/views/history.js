// 会话 → 历史: saved conversations, reopen or delete.
import { locale, t } from "../core/i18n.js";
import { api } from "../core/api.js";
import { $, esc, toast } from "../core/dom.js";
import { ENGINE_LABEL } from "../settings/models.js";
import { st, studyRender } from "./study.js";

export const fmtWhen = (iso) => new Date(iso).toLocaleString(locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
export const currentConvId = () => st.viewing?.id ?? (st.session && st.session.state !== "closed" ? st.session.historyId : null);
export async function toggleHistory() {
  const pop = $("#st-history");
  if (!pop.hidden) { pop.hidden = true; return; }
  $("#st-model-pop").hidden = true;
  pop.hidden = false;
  await renderHistory();
}
export async function renderHistory() {
  const pop = $("#st-history");
  const list = await api("/api/conversations").catch(() => []);
  const cur = currentConvId();
  pop.innerHTML = `<div class="model-pop-head"><b>${t("历史对话")}</b><span class="help">${list.length ? t("共 {0} 段，点开可以接着聊；删除只删对话，卡片保留", list.length) : ""}</span><button class="link-btn" type="button" data-close>${t("收起")}</button></div>` +
    (list.length ? `<div class="history-list">${list.map((c) => `<div class="history-item${c.id === cur ? " current" : ""}">
        <button type="button" class="history-open" data-open="${esc(c.id)}"><span class="h-title">${esc(c.title)}</span>
          <span class="h-meta">${t("{0} · {1} · {2} 轮{3}{4}", esc(fmtWhen(c.updatedAt)), esc(ENGINE_LABEL[c.engine] ?? c.engine), c.turns, c.cards ? ` ${t("· {0} 张卡", c.cards)}` : "", c.id === cur ? ` ${t("· 当前")}` : "")}</span></button>
        <button type="button" class="link-btn" data-del-conv="${esc(c.id)}">${t("删除")}</button>
      </div>`).join("")}</div>` : `<p class="help">${t("还没有保存的对话。每段对话会在聊天时自动保存。")}</p>`);
}
$("#st-history-btn").onclick = toggleHistory;
$("#st-history").addEventListener("click", async (e) => {
  if (e.target.closest("[data-close]")) { $("#st-history").hidden = true; return; }
  const del = e.target.closest("[data-del-conv]")?.dataset.delConv;
  if (del) {
    if (!confirm(t("删除这段对话记录？已经生成的卡片会保留。"))) return;
    await api("/api/conversations/delete", { id: del }).catch((err) => toast(err.message));
    if (st.viewing?.id === del) { st.viewing = null; st.messages = []; studyRender(true); }
    return renderHistory();
  }
  const id = e.target.closest("[data-open]")?.dataset.open;
  if (!id) return;
  if (id === currentConvId()) { $("#st-history").hidden = true; return; }
  if (st.session?.state === "busy" && !confirm(t("AI 还在回答，确定切换到另一段对话吗？"))) return;
  try {
    const conv = await api(`/api/conversations/${encodeURIComponent(id)}`);
    if (st.session && st.session.state !== "closed") await api("/api/agent/close", { ch: "study" }).catch(() => {});
    st.session = null;
    st.viewing = conv;
    st.messages = conv.messages;
    $("#st-history").hidden = true;
    studyRender(true);
    window.scrollTo({ top: document.body.scrollHeight });
  } catch (err) { toast(err.message); }
});
