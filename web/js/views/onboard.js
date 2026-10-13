// 开始使用 checklist on the interview page.
import { t } from "../core/i18n.js";
import { $ } from "../core/dom.js";
import { store } from "../core/settings.js";
import { engineState, loadEngines } from "../settings/engines.js";
import { loadProfile, profile } from "../settings/profile.js";
import { ttsSource } from "../speech/tts.js";
import { engineProblem, recording } from "../voice/input.js";

export async function renderOnboard() {
  const box = $("#onboard");
  if (!box) return;
  if (!engineState) await loadEngines().catch(() => {});
  if (!profile) await loadProfile();
  const loggedIn = engineState && Object.values(engineState).some((e) => e?.loggedIn);
  const steps = [
    { done: Boolean(loggedIn), title: t("登录 AI 账号"), tag: t("必需"), text: t("用 Claude（Pro / Max）或 ChatGPT（Plus / Pro）订阅登录，不需要 API key"), href: "#settings/account", btn: t("去登录") },
    { done: Boolean(profile?.ready), title: t("填写我的资料"), tag: t("推荐"), text: t("上传 CV / ES、填目标公司，面试官会按你的经历和岗位提问"), href: "#settings/profile", btn: t("去填写") },
    { done: recording() && !engineProblem(), title: t("语音识别"), tag: t("可选"), text: t("默认用浏览器识别；中日混着说的话一键安装本机 Whisper（免费）"), href: "#settings/mic-input", btn: t("去设置") },
    { done: Boolean(ttsSource()), title: t("面试官的声音"), tag: t("可选"), text: t("朗读面试官的话、只听不看模式需要它"), href: "#settings/speech", btn: t("去设置") },
  ];
  const required = steps.slice(0, 2).every((x) => x.done);
  if (required) store.set("onboarded", true); // from now on the app opens on 复习 again
  box.hidden = store.get("onboardHidden", false) || steps.every((x) => x.done);
  if (box.hidden) return;
  box.innerHTML = `<div class="onboard-head"><h2>${t("开始使用")}</h2><span class="help">${t("完成前两步就可以开始模拟面试；复习卡片现在就能用。")}</span><button type="button" class="link-btn" id="onboard-hide">${required ? t("完成，隐藏") : t("以后再说")}</button></div>`
    + steps.map((x, i) => `<div class="onboard-step${x.done ? " done" : ""}"><span class="num">${x.done ? "✓" : i + 1}</span><span class="t"><b>${x.title}<span class="tag">${x.tag}</span></b><span>${x.text}</span></span>${x.done ? "" : `<a class="btn${i === steps.findIndex((y) => !y.done) ? " primary" : ""}" href="${x.href}">${x.btn}</a>`}</div>`).join("");
  $("#onboard-hide").onclick = () => { store.set("onboardHidden", true); box.hidden = true; };
}
