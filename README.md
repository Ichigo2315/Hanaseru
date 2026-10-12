# Hanaseru（話せる）

> AI mock interviews in Japanese that turn every answer you couldn't say into a flashcard.
> 話せなかった言葉を、次は話せる言葉に。

日语面试口语训练工具：AI 模拟面试 → 自动复盘（带注音）→ 把卡住的表达变成卡片 → 间隔重复练到说得出口。

面试和复盘不需要额外的 App：在这个文件夹里打开 Claude Code（或 Codex），AI 就是面试官，`scripts/` 负责注音、计时和卡片调度。不面试的时候，用本地 [Web 界面](#web-界面不面试也能学) 复习卡片、浏览卡组和复盘。

## 准备

```bash
npm install
cp hanaseru.config.example.json hanaseru.config.json   # 填入你的 CV、ES、目标公司文件路径
npm run import-decks                                    # 导入内置卡组：商务日语 80 张 + 面试文法 40 张
```

## 一键启动（Windows）

```bash
powershell -ExecutionPolicy Bypass -File launcher/install-shortcut.ps1
```

开始菜单会出现 **Hanaseru**，打开后是一个菜单：模拟面试、刷卡片、调研、复盘、导出 Anki、学习（Web）。首次运行会自动 `npm install`、创建配置、导入卡组。需要先安装 [Claude Code](https://claude.com/claude-code)（或 Codex）。

## 使用（Claude Code）

| 命令 | 作用 |
|---|---|
| `/prep SEGA` | 面试前联网调研这家公司，生成出题参考 |
| `/interview SEGA 45` | 45 分钟模拟面试（`strict` 模式不给提示） |
| `/review` | 复盘（面试结束后会自动执行） |
| `/quiz 15` | 练 15 张到期卡片；`/quiz 10 interview` 只练面试里产生的卡 |

Codex：直接说「面试 SEGA 45分钟」「练卡片」即可，`AGENTS.md` 会把它指向同样的工作流。

**口语练习的诀窍**
- 用 **Win+H**（Windows 语音输入，日语输入法下）说出回答，不要打字润色。
- 卡住时直接说中文，或在句子里打 `？`，复盘时这些地方会优先变成卡片。
- 复盘文件 `data/interviews/<id>/review.md` 用 VS Code 的 Markdown 预览打开，就能看到注音。

## Web 界面（不面试也能学）

```bash
npm run web
```

然后打开 http://localhost:5173 （或在启动菜单里选「7 学习（Web）」，会在后台启动服务并打开浏览器）。服务只监听本机 `127.0.0.1`，不调用任何 AI，数据直接读写 `data/cards.json`，和 `/quiz`、`node scripts/cards.mjs` 共用同一份复习进度。

- **复习**：正面是中文提示，先**开口说出**日语，再翻面看带注音的答案、例句和说明，按记得的程度评分（FSRS 调度）。可以按来源（面试 / 卡组）、类型、标签选范围。
- **卡组**：按来源、类型、标签、状态筛选，搜索日语、读音、中文或例句。
- **复盘**：浏览 `data/interviews/` 下每场面试的 `review.md`（带注音）。
- 右上角「ふりがな」切换注音（关掉后鼠标悬停仍可看）；🔊 用浏览器的日语语音朗读，速度和语音在设置里调。没有日语语音时，在 Windows「设置 → 时间和语言 → 语音」里添加日语。
- 支持亮色 / 暗色（跟随系统或手动切换）和手机宽度。

| 快捷键 | 作用 |
|---|---|
| `Space` / `Enter` | 翻面 |
| `1` `2` `3` `4` | 重来 / 困难 / 良好 / 简单 |
| `R` / `E` | 朗读答案 / 朗读例句 |
| `F` | 注音开关 |
| `Z` | 撤销上一次评分 |

## 卡片
- 内置卡组：`decks/business-ja.json`（商务日语、面试表达、敬语）、`decks/grammar-ja.json`（面试和商务场景常用的 N1 级文法）
- 调度算法：[FSRS](https://github.com/open-spaced-repetition/ts-fsrs)
- 注音：kuromoji（脚本自动生成，不由 AI 手写）；读错时在 JSON 里写 `{漢字|よみ}` 覆盖
- 导出到 Anki：`npm run export-anki` → `data/hanaseru-anki.tsv`

## 隐私
`data/`（面试记录、卡片）和 `hanaseru.config.json` 已在 `.gitignore` 中，个人信息不会进入仓库。

## License

[MIT](LICENSE)

## Roadmap
- [x] Phase 0：基于 AI 编程助手的面试、复盘、卡片
- [ ] Phase 1：本地 Web 界面 + MCP Server
  - [x] 本地 Web 界面：卡片复习、卡组浏览、复盘浏览、注音开关、朗读
  - [x] 面试文法卡组（40 张）
  - [ ] PWA（手机上离线复习）
  - [ ] MCP Server（Claude Desktop / Codex 共用）
- [ ] Phase 2：语音面试（STT + TTS、计时、录音回放）
