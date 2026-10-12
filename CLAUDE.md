@AGENTS.md

## Claude Code
- 斜杠命令在 `.claude/commands/`，都只是指向 `workflows/` 的薄封装；改流程请改 `workflows/`。
- 面试进行中，`UserPromptSubmit` hook 会在每次用户发言时注入 `[Hanaseru] 面接 … 経過 X分 …`，用它掌握时间，不需要再跑 `session.mjs status`。
