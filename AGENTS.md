# Hanaseru（話せる）

日语面试口语训练：AI 模拟面试 → 自动复盘 → 把"说不出来的话"变成卡片 → 间隔重复练到说得出口。

面试和复盘没有 GUI：AI 编程助手（Claude Code / Codex）本身就是面试官，脚本负责注音、卡片调度和计时。不面试时，用户也可以用本地 Web 界面（`npm run web`）复习卡片、浏览复盘。

## 用户
读 `hanaseru.config.json`：`learner` 是用户的日语水平，`profile` 是 CV、ES、目标公司等文件路径（在仓库外，属于个人数据）。
讲解语言用 `learner.explainIn`（中文）；面试本身全程日语。

## 工作流
用户说了下面任一意思时，读对应文件并严格照做：

| 意图 | 文件 | Claude Code 命令 |
|---|---|---|
| 模拟面试（例：「面试 SEGA 45分钟」） | `workflows/interview.md` | `/interview` |
| 复盘面试、生成卡片 | `workflows/review.md` | `/review` |
| 练卡片、背单词 | `workflows/quiz.md` | `/quiz` |
| 面试前调研某公司 | `workflows/prep.md` | `/prep` |

## 目录
```
workflows/            各工作流的步骤（给 AI 看的说明书）
knowledge/            通用面试题库
decks/                内置卡组（商务日语、面试文法），用 `npm run import-decks` 导入
scripts/
  session.mjs         面试计时、记录（start/status/log/end/hook）
  cards.mjs           卡片：add/import/due/grade/stats/render/export-anki（FSRS 调度）
  furigana.mjs        注音（kuromoji）
  build-review.mjs    review.src.md → review.md（加注音、插入卡片）
  web.mjs             本地 Web 服务（`npm run web`，复习卡片、浏览复盘；不调用 LLM）
  lib/cards.mjs       卡片加载、筛选、FSRS 评分（CLI 和 Web 共用）
web/index.html        Web 界面（单文件，原生 JS）
data/                 个人数据，已 gitignore
  cards.json          所有卡片和复习状态
  active-session.json 进行中的面试（存在时 hook 会注入时间）
  interviews/<id>/    transcript.md、review.src.md、review.md、cards.json
  companies/<slug>.md /prep 的调研结果
```

## 约定
- **注音永远由脚本生成**（kuromoji），AI 不要手写假名或 `<ruby>`。需要注音的日语在 Markdown 里写成 `<jp>…</jp>`；读错时用 `{漢字|よみ}` 覆盖。
- 在聊天里展示读音用 `漢字（よみ）` 格式（`node scripts/furigana.mjs "<文>"` 第一行输出就是这个格式）。
- transcript 里用户的发言必须是原文，不修正。
- 卡片的正面（`prompt`）是中文提示，考的是**说出**日语，不是认出日语。
- 不要把 `data/`、`hanaseru.config.json` 或用户的个人信息写进会被提交的文件（`workflows/`、`decks/`、`knowledge/` 等），这个仓库将来会开源。
- 代码：Node ≥ 20，ESM（`.mjs`），不引入构建步骤。
