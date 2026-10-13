# 进阶

普通使用不需要这里的任何内容：安装运行 `setup.cmd` / `setup.command`，其余都在网页里完成。

## 手动安装和启动

需要 Node.js 20+。

```bash
npm install
npm start                # = node scripts/web.mjs，然后打开 http://localhost:5173
```

服务只监听 `127.0.0.1`，拒绝其他主机名和跨站请求。日志在 `data/web.log`、`data/web-error.log`。
`setup` 下载的便携版 Node.js 在 `runtime/node`；快捷方式运行的是 `launcher/start-web.ps1`（Windows）/ `launcher/start-web.sh`（macOS、Linux），它们在 `package.json` 变化后会自动重新 `npm install`。

Linux 也可以运行 `./setup.sh`（生成应用菜单项）；本机 Whisper 需要自己编译 whisper.cpp，把 `whisper-server` 放进 PATH。

## 配置文件（可选）

`hanaseru.config.json`（复制 `hanaseru.config.example.json`，已在 `.gitignore` 中）可以提供默认值，网页里的设置优先：

| 键 | 作用 |
|---|---|
| `learner` | 日语水平、母语（网页「我的资料」没填时使用） |
| `profile.cv` / `notes` | 仓库外的文件路径（数组），和网页上传的文件合并 |
| `profile.applications` | 文件路径，可以用 `*` 通配 |
| `profile.targets` | 目标公司文件（Markdown 表格，有一列表头含「公司」） |
| `interview.defaultMinutes` / `mode` | 面试表单的默认值 |
| `web.agent` | 各用途的默认模型（`claude:sonnet`、`codex:<模型>`） |
| `web.claudePath` | 指定 Claude Code 可执行文件（默认用 `~/.local/bin/claude`，没有就用 SDK 自带的） |
| `web.asr` | `engine`、`keywords`（常说的专有名词，加进识别提示）、`prompt.ja` / `prompt.zh`、`whisper.server`（whisper-server 路径）、`whisper.modelsDir`、`whisper.threads`、`openai.model` |

AI 通过 `node scripts/profile.mjs` 读取合并后的资料。

## 在终端里用（Claude Code / Codex）

在仓库目录里打开 Claude Code（Windows 上也可以用 `launcher/Hanaseru.ps1` 的菜单）：

| 命令 | 作用 |
|---|---|
| `/prep SEGA` | 联网调研这家公司，生成出题参考 |
| `/interview SEGA 45` | 45 分钟模拟面试（加 `strict` 不给提示） |
| `/review` | 复盘（面试结束后会自动执行） |
| `/study かなり是什么意思` | 解答日语问题并生成卡片 |
| `/quiz 15` | 练 15 张到期卡片；`/quiz 10 interview` 只练面试里产生的卡 |

Codex：直接说「面试 SEGA 45分钟」「练卡片」，`AGENTS.md` 会指向同样的工作流（`workflows/`）。

## 命令行脚本

| 命令 | 作用 |
|---|---|
| `npm run whisper-setup` | 和网页里的「一键安装」相同；`-- --model large-v3`、`--model-only`、`--gpu` / `--no-gpu` |
| `npm run import-decks` | 重新导入内置卡组（第一次启动时会自动导入） |
| `npm run export-anki` | 导出到 `data/hanaseru-anki.tsv` |
| `node scripts/cards.mjs …` | 卡片的增删查（不带参数显示用法） |
| `node scripts/profile.mjs` | 显示合并后的用户资料 |

## 数据

都在 `data/`（不进 git）：

| 路径 | 内容 |
|---|---|
| `cards.json` | 卡片和复习记录 |
| `interviews/<id>/` | 面试记录 `transcript.md`、复盘 `review.md`、回答录音 `audio/` |
| `companies/` | 公司调研 |
| `conversations/` | 自由会话历史 |
| `profile/` | 我的资料（上传的文件、目标公司） |
| `settings.json`、`asr.json` | 模型和语音设置 |
| `secrets.json` | OpenAI API key（只在本机） |
| `whisper/` | whisper.cpp 和模型 |

备份或换电脑时复制整个 `data/` 即可。

## 卡片

- 内置卡组：`decks/business-ja.json`（商务日语、敬语）、`decks/expressions-ja.json`（面试例句）、`decks/vocab-ja.json`（高频词汇）、`decks/grammar-hanabira.json`（hanabira.org N1/N2 文法改编，见 [ATTRIBUTION](../decks/ATTRIBUTION.md)）
- 注音由 kuromoji 自动生成，读错时在 JSON 里写 `{漢字|よみ}` 覆盖

## 代码结构

| 路径 | 内容 |
|---|---|
| `scripts/web.mjs` | 本地服务器：页面、静态文件和 JSON API |
| `scripts/lib/` | 服务器的各部分：AI 会话（`agent.mjs`、`codex.mjs`）、卡片、语音识别、朗读、录音、资料、Whisper 安装… |
| `web/index.html` | 页面结构（各个视图的 HTML） |
| `web/css/` | 样式，按区域分文件，按 `index.html` 里的顺序加载 |
| `web/js/main.js` | 入口；不需要构建，浏览器直接加载 ES 模块 |
| `web/js/core/` | 通用：DOM、API、文本、标签、Markdown、本地设置、服务器状态 |
| `web/js/views/` | 复习、卡组、复盘、会话、历史等视图 |
| `web/js/interview/` | 面试对话、语音面试、只听不看 |
| `web/js/settings/` | 设置页的各部分 |
| `web/js/speech/`、`web/js/voice/` | 朗读；录音和语音识别 |
| `web/js/i18n/` | 界面的日语、英语翻译 |
| `workflows/` | AI 的工作流（面试、复盘、调研、出题、自由会话） |

## 界面翻译

界面文字在代码里写中文原文，用 `t()` 包起来（`web/js/core/i18n.js`），例如 `t("已用 {0}%", used)`。日语和英语在 `web/js/i18n/ja.js`、`en.js`，以中文原文为键。`index.html` 里的静态文字和 title / placeholder 在加载时按原文替换（`translate="no"` 的元素除外）；服务器返回的报错和状态经过 `tm()` 翻译（整句，或「前缀：细节」的前缀）。没有翻译的键显示中文原文。

改了界面文字以后：

```bash
node scripts/i18n-extract.mjs            # 列出 ja.js / en.js 里还缺的键（需要开发依赖 acorn：npm install）
node scripts/i18n-extract.mjs --unused   # 已经用不到的翻译
```

AI 的讲解语言跟随「我的资料 → 母语」；卡片内容（中文释义）不随界面语言变化。
