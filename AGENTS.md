# Hanaseru（話せる）

日语面试口语训练：AI 模拟面试 → 自动复盘 → 把"说不出来的话"变成卡片 → 间隔重复练到说得出口。

AI 编程助手（Claude Code / Codex）本身就是面试官，脚本负责注音、卡片调度和计时。用户主要通过本地 Web 界面（`npm run web`）使用：Web 里的面试和调研是用 Agent SDK 驱动本机 Claude Code，执行的仍是下面这些斜杠命令和工作流；用户的发言来自浏览器语音识别或打字。

## 用户
运行 `node scripts/profile.mjs`：列出用户的日语水平、讲解语言，以及要读的 CV、ES/応募回答、目标公司、求职笔记的文件路径（来自设置页「我的资料」和 `hanaseru.config.json`，都是个人数据）。
讲解用其中的讲解语言（通常是中文）；面试本身全程日语。

## 工作流
用户说了下面任一意思时，读对应文件并严格照做：

| 意图 | 文件 | Claude Code 命令 |
|---|---|---|
| 模拟面试（例：「面试 SEGA 45分钟」） | `workflows/interview.md` | `/interview` |
| 复盘面试、生成卡片 | `workflows/review.md` | `/review` |
| 练卡片、背单词 | `workflows/quiz.md` | `/quiz` |
| 自由会话：问日语问题、用日语聊天，并生成卡片 | `workflows/study.md` | `/study` |
| 面试前调研某公司 | `workflows/prep.md` | `/prep` |

## 目录
```
workflows/            各工作流的步骤（给 AI 看的说明书）
knowledge/            通用面试题库
decks/                内置卡组（商务日语、面试例句、高频词汇；文法改编自 hanabira.org，CC BY 4.0，见 decks/ATTRIBUTION.md），用 `npm run import-decks` 导入
scripts/
  session.mjs         面试计时、记录（start/status/log/end/hook）
  cards.mjs           卡片：add/import/due/grade/stats/render/export-anki（FSRS 调度）
  furigana.mjs        注音（kuromoji）
  study-card.mjs      自由会话的加卡（校验必须有例句、跳过卡片库里已有的词）
  build-review.mjs    review.src.md → review.md（加注音、插入卡片）
  web.mjs             本地 Web 服务（`npm run web`）：面试/调研、复习卡片、浏览复盘
  lib/agent.mjs       Web 面试/调研的 Agent SDK 会话（工具白名单：只能写 data/、只能运行 node scripts/*.mjs）
  lib/cards.mjs       卡片加载、筛选、FSRS 评分（CLI 和 Web 共用）
  lib/clock.mjs       面试计时和阶段（session.mjs 和 Web 共用）
  lib/settings.mjs    Web 的设置：各用途的模型（"claude:…" / "codex:…"，引擎由模型决定）和参数（data/settings.json）
  lib/history.mjs     自由会话的历史（data/conversations/<id>.json，含引擎的会话 ID，可以接着聊）
  lib/models.mjs      统一模型池：从 Claude Code 和 Codex 实时读取可用模型、思考强度和 fast mode 支持
  lib/codex.mjs       用 Codex SDK 跑同样的会话（没有斜杠命令：改为“按 workflows/<x>.md 执行”；计时信息附在每条用户消息前）
  lib/providers.mjs   Claude Code / Codex 的安装和登录状态、浏览器登录、退出登录
  lib/asr.mjs         Web 语音输入的识别引擎（本机 whisper.cpp / OpenAI），/api/transcribe 用
  whisper-setup.mjs   下载 whisper.cpp 和模型到 data/whisper/（`npm run whisper-setup`）
web/index.html        Web 界面（单文件，原生 JS）
launcher/start-web.ps1 开始菜单快捷方式：后台启动服务并打开浏览器
data/                 个人数据，已 gitignore
  cards.json          所有卡片和复习状态
  active-session.json 进行中的面试（存在时 hook 会注入时间）
  interviews/<id>/    transcript.md、review.src.md、review.md、cards.json
  companies/<slug>.md /prep 的调研结果
  conversations/      自由会话的历史
  asr.json、secrets.json  语音识别引擎设置、OpenAI API key
  whisper/            本机 Whisper 的程序和模型
```

## 约定
- **注音永远由脚本生成**（kuromoji），AI 不要手写假名或 `<ruby>`。需要注音的日语在 Markdown 里写成 `<jp>…</jp>`；读错时用 `{漢字|よみ}` 覆盖。
- 在聊天里展示读音用 `漢字（よみ）` 格式（`node scripts/furigana.mjs "<文>"` 第一行输出就是这个格式）。
- transcript 里用户的发言必须是原文，不修正。
- 卡片的正面（`prompt`）是中文提示，考的是**说出**日语，不是认出日语。
- 不要把 `data/`、`hanaseru.config.json` 或用户的个人信息写进会被提交的文件（`workflows/`、`decks/`、`knowledge/` 等），这个仓库将来会开源。
- 代码：Node ≥ 20，ESM（`.mjs`），不引入构建步骤。
