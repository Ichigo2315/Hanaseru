// Entry point: loads every module (each wires its own part of the page) and starts the app.
import { route } from "./app/router.js";
import { translatePage } from "./core/i18n.js";
import { api } from "./core/api.js";
import { checkServer } from "./core/server.js";
import { applySettings } from "./core/settings.js";
import { connectEvents, iv, renderChat } from "./interview/chat.js";
import { loadEngines } from "./settings/engines.js";
import { loadAgentSettings, loadModels } from "./settings/models.js";
import { refreshStats } from "./views/stats.js";
import { studyRender } from "./views/study.js";
// Every view and settings section wires its own buttons when it is loaded; listed so none is left out.
import "./views/review.js";
import "./views/cards.js";
import "./views/reviews.js";
import "./views/history.js";
import "./views/audio-player.js";
import "./interview/listen.js";
import "./interview/voice.js";
import "./settings/page.js";
import "./settings/profile.js";
import "./settings/asr.js";
import "./settings/whisper.js";
import "./settings/mic.js";
import "./settings/usage.js";
import "./speech/tts.js";

window.hanaseruLoaded = true; // the update check in index.html: the modules did load
translatePage(); // the static markup; everything rendered later is translated where it is built
applySettings();
refreshStats();
loadAgentSettings().then(() => loadEngines()).catch(() => {}); // shows the "connect an AI" banner for a fresh install
// Model names for the chat chips and summaries (the list takes a few seconds the first time).
loadAgentSettings().then(() => loadModels()).then(() => { studyRender(false); if (iv.session) renderChat(false); }).catch(() => {});
checkServer();
setInterval(checkServer, 60_000);
// Know about a running interview before the first route, so a refresh lands back in it.
api("/api/agent").then((d) => { iv.session = d.session; iv.messages = d.messages; }).catch(() => {}).finally(() => { connectEvents(); route(); });
