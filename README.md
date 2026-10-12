# Hanaseru（話せる）

> AI mock interviews in Japanese that turn every answer you couldn't say into a flashcard.
> 話せなかった言葉を、次は話せる言葉に。

日语面试口语训练工具：AI 模拟面试 → 自动复盘（带注音）→ 把卡住的表达变成卡片 → 间隔重复练到说得出口。

**现阶段（Phase 0）** 不需要额外的 App：在这个文件夹里打开 Claude Code（或 Codex），AI 就是面试官，`scripts/` 负责注音、计时和卡片调度。

## 准备

```bash
npm install
cp hanaseru.config.example.json hanaseru.config.json   # 填入你的 CV、ES、目标公司文件路径
npm run import-decks                                    # 导入内置商务日语卡组（80 张）
```

## 一键启动（Windows）

```bash
powershell -ExecutionPolicy Bypass -File launcher/install-shortcut.ps1
```

开始菜单会出现 **Hanaseru**，打开后是一个菜单：模拟面试、刷卡片、调研、复盘、导出 Anki。首次运行会自动 `npm install`、创建配置、导入卡组。需要先安装 [Claude Code](https://claude.com/claude-code)（或 Codex）。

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

## 卡片
- 调度算法：[FSRS](https://github.com/open-spaced-repetition/ts-fsrs)
- 注音：kuromoji（脚本自动生成，不由 AI 手写）；读错时在 JSON 里写 `{漢字|よみ}` 覆盖
- 导出到 Anki：`npm run export-anki` → `data/hanaseru-anki.tsv`

## 隐私
`data/`（面试记录、卡片）和 `hanaseru.config.json` 已在 `.gitignore` 中，个人信息不会进入仓库。

## License

[MIT](LICENSE)

## Roadmap
- [x] Phase 0：基于 AI 编程助手的面试、复盘、卡片
- [ ] Phase 1：本地 Web 界面（卡片复习、复盘浏览、PWA）+ MCP Server（Claude Desktop / Codex 共用）
- [ ] Phase 2：语音面试（STT + TTS、计时、录音回放）
