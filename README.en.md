[中文](README.md) | **English**

# Hanaseru（話せる）

> AI mock interviews in Japanese that turn every answer you couldn't say into a flashcard.
> 話せなかった言葉を、次は話せる言葉に。

A Japanese interview speaking trainer. An AI interviewer asks questions and follow-ups in Japanese based on your CV and target role; after the interview you get an automatic debrief (with furigana), and every expression you couldn't get out becomes a flashcard you drill with spaced repetition until it comes naturally.

- **Mock interviews**: 30–60 minutes. Go fully voice (the interviewer reads questions aloud, you answer out loud, and it sends automatically when you pause), or use listen-only mode to train your listening
- **Debrief + cards**: every spot where you got stuck becomes a card with example sentences, and you can play back your recording
- **Review**: FSRS spaced repetition, with 276 built-in cards covering business Japanese, interview expressions, high-frequency vocabulary, and N1/N2 grammar
- **Free chat**: ask about words, grammar, or keigo in Chinese; the AI explains and turns it into cards
- **Mixed Chinese / Japanese / English voice input**: via the browser, local Whisper (free, offline), or OpenAI

The interface supports **中文 / 日本語 / English** (Settings → Appearance → Interface language; follows your browser by default). Everything runs on your own machine and you use it in your browser. The AI runs on your own **Claude (Pro / Max) or ChatGPT (Plus / Pro, etc.) subscription** — no API key needed. If you only review cards, you don't need any account.

## Installation

Supports **Windows 10 / 11** and **macOS**.

1. **Download**: click **Code → Download ZIP** at the top right of this page and unzip it anywhere (or `git clone`).
2. **Install**:
   - Windows: double-click **`setup.cmd`**
   - macOS: double-click **`setup.command`**. If you see "cannot verify the developer": go to System Settings → Privacy & Security and click "Open Anyway"; or open Terminal, type `sh ` (with a trailing space), drag `setup.sh` into the window, and press Return

   The installer sets everything up for you: Node.js (if missing, it downloads the official portable build without changing system settings), dependencies (including Claude Code and Codex), then creates a shortcut and opens your browser. The first run takes about 2–5 minutes.
3. **Follow the "Getting started" steps in the browser**: sign in to your AI account (required; you'll be redirected to the official sign-in page) → upload your CV and enter your target company (recommended) → speech recognition and interviewer voice (optional; both can be installed or configured with one click on the page).

After that, open Hanaseru from the **Start menu** (Windows) or **Launchpad / Spotlight** (macOS).

## FAQ

**Does it cost anything?** Hanaseru itself is free (MIT). Interviews and chats use your subscription's quota; you can see usage under Settings → Account. The optional OpenAI speech recognition / text-to-speech is pay-as-you-go and requires your own API key.

**Who gets my data?** Your CV, interview records, and cards are stored only in the local `data/` folder. During interviews, your data is sent only to the AI you signed in to (Claude or ChatGPT).

**How do I update?** Download the ZIP again and overwrite the original folder (`data/` is kept), or `git pull`; then open Hanaseru and click "Restart now" when the page prompts you to update.

**Installation failed?** Check your network and run the installer again (it's safe to re-run). If it still fails, paste the output from the window into [Issues](https://github.com/Ichigo2315/Hanaseru/issues).

**How do I uninstall?** Delete the folder, then delete the shortcut: on Windows it's Hanaseru in the Start menu; on macOS it's `~/Applications/Hanaseru.app`.

## Documentation

- [User guide](docs/guide.md) (Chinese): interviews, voice interviews, review, chat, speech recognition, settings, keyboard shortcuts
- [Advanced](docs/advanced.md) (Chinese): config file, using Claude Code / Codex in the terminal, command-line scripts, data files

## Acknowledgements

The grammar decks are adapted from [hanabira.org](https://hanabira.org) (CC BY 4.0, see [decks/ATTRIBUTION.md](decks/ATTRIBUTION.md)); local speech recognition uses [whisper.cpp](https://github.com/ggml-org/whisper.cpp); furigana uses [kuroshiro](https://github.com/hexenq/kuroshiro) + kuromoji; scheduling uses [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs).

## License

[MIT](LICENSE)
