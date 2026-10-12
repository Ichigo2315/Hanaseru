# Hanaseru（話せる）

> AI mock interviews in Japanese that turn every answer you couldn't say into a flashcard.
> 話せなかった言葉を、次は話せる言葉に。

日语面试口语训练工具：AI 模拟面试 → 自动复盘（带注音）→ 把卡住的表达变成卡片 → 间隔重复练到说得出口。

所有操作都在一个本地 Web 界面里：面试和调研通过本机的 Claude Code（[Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview)）进行，用你自己的订阅登录，不需要 API key；复习卡片、浏览复盘不调用 AI。

## 准备

1. 安装 [Node.js](https://nodejs.org) 20 以上和 [Claude Code](https://claude.com/claude-code)。
2. **在普通终端里登录一次 Claude Code**，并信任这个文件夹（Web 面试用的是这个登录）：
   ```bash
   cd Hanaseru
   claude
   ```
   出现信任提示时选信任，然后 `/login` 用订阅账号登录，完成后 `/exit`。
3. 安装依赖和配置：
   ```bash
   npm install
   cp hanaseru.config.example.json hanaseru.config.json   # 填入你的 CV、ES、目标公司文件路径
   npm run import-decks                                    # 导入内置卡组：商务日语 80 + 面试例句 63 + 高频词汇 60 + 文法 73（共 276 张）
   ```

## 启动

**Windows（推荐）**：创建开始菜单快捷方式

```bash
powershell -ExecutionPolicy Bypass -File launcher/install-shortcut.ps1
```

点开始菜单里的 **Hanaseru**：服务没在运行就在后台（隐藏窗口）启动，然后用默认浏览器打开 http://localhost:5173 。首次运行会自动 `npm install`、创建配置、导入卡组。日志在 `data/web.log`、`data/web-error.log`。要停止服务，点设置里的「退出服务」。

**其他系统 / 手动**：`npm run web`，然后打开 http://localhost:5173 。

服务只监听本机 `127.0.0.1`。

### 第一次使用：连接 AI

面试、调研和自由会话需要一个 AI 引擎，用你自己的订阅账号登录，**不需要 API key，也不用另外安装**（两个命令行工具都随 `npm install` 装在 `node_modules` 里）：

| 引擎 | 账号 | 说明 |
|---|---|---|
| **Claude Code**（默认） | Claude 订阅（Pro / Max） | Opus / Sonnet / Haiku 等，Opus 支持 fast mode |
| **Codex** | ChatGPT 订阅（Plus / Pro 等） | Codex 模型目录里的 GPT 模型，大多支持 Fast 档 |

用哪个引擎由「模型」里选的模型决定，两个都可以登录、混着用。当前设置用到的引擎没登录时，页面顶部会提示，点「去登录」→ 设置页的「账号与 AI 引擎」→「登录」，浏览器会打开官方登录页面，登录完成后状态自动变成「已登录」。如果登录页面给了一段代码，粘贴到设置里的输入框提交。凭据保存在各自的位置（`~/.claude`、`~/.codex`），和你单独安装的 Claude Code / Codex 共用。

用 Codex 时的差别：Codex 没有斜杠命令和计时 hook，Hanaseru 会把工作流和面试计时写进发给它的消息里；它在自己的沙箱里运行（只能改仓库里的文件，调研时可以联网搜索）。Windows 上使用「unelevated」沙箱，不影响 Codex 桌面版自己的设置。

## Web 界面

- **面试**
  - 选公司（列出 targets 文件里的公司和已调研的公司）、时长（30–60 分钟）、模式（assist 卡住时给一行提示 / strict 不提示），开始后面试官用日语提问。
  - 点 🎤 用日语说话，文字会填进输入框，确认后再发送。默认用浏览器的语音识别（Chrome / Edge）；日语里常夹中文、英文的话，在设置里换成本机 Whisper 或 OpenAI（见下面的「语音识别」）。想不起来的词直接说中文或在句子里打 `？`，复盘时这些地方会优先变成卡片。
  - 面试官的话带注音（右上角「ふりがな」开关），「朗读」开关会自动朗读面试官的日语。
  - **语音面试**（「语音」开关，需要本机 Whisper 或 OpenAI 识别）：面试官的话读完后自动开始录音，你开口说、停顿一会儿（默认 2.5 秒，设置里可调）就自动识别，3 秒倒计时后发送，然后等面试官下一个问题。整场不用碰键盘：可以点「说完了」或按空格提前结束，「重录」重说，倒计时里点「修改」（或按 Esc）把文字放进输入框改好再发送。没有朗读声音时面试官的话只显示文字，循环照常。建议戴耳机。
  - **只听不看**（「只听」开关）：面试官的话只朗读，文字先模糊遮住，每条可以「再听一次」或「显示原文」，练现场听力。只有能朗读时（浏览器有日语语音，或设置了 OpenAI）才能打开。
  - **录音回放**：用麦克风回答的每段录音都会保存（`data/interviews/<id>/audio/`），对话里的回答下面和「复盘」页的「回答录音」里都能播放，旁边是对应的问题和识别出的文字。
  - 计时条显示已用时间、剩余时间和当前阶段。
  - 「中断」提前结束，AI 会自动复盘；复盘写好后出现「查看复盘」的链接，新卡片也会加入「复习」。
  - 刷新页面或断网重连都会回到同一场面试（服务在运行就不会丢）。
- **调研公司**（同一页）：联网搜集面试情报，存到 `data/companies/<slug>.md`，面试时用来出题。
- **会话**（自由会话）：不面试也能和 AI 聊。用中文提问单词、文法、敬语、近义词区别、“某句话怎么说”，AI 讲解后把知识点做成卡片（每张都带例句，已经在卡片库里的词会跳过）；也可以直接用日语聊天练口语，说得不自然时 AI 会给出更自然的说法并做成卡。卡片直接显示在对话里，不想要可以当场删掉。🎤 语音输入，「日 / 中」切换识别语言（用 Whisper / OpenAI 时是“主要说的语言”，夹杂的其他语言也会识别）。和面试是两个独立的会话，可以同时进行。每段对话边聊边自动保存（`data/conversations/`），点「历史」可以打开以前的对话、直接发消息接着聊（用当时的引擎恢复同一段对话，上下文还在），删除对话不会删掉卡片。点右上角的模型标签可以在对话中途换模型（同一引擎内从下一条消息生效）。
- **复习**：正面是中文提示，先**开口说出**日语，再翻面看带注音的答案、例句和说明，按记得的程度评分（FSRS 调度）。可以按来源（面试 / 卡组）、类型、标签选范围。
- **卡组**：按来源、类型、标签、状态筛选，搜索日语、读音、中文或例句。
- **复盘**：浏览 `data/interviews/` 下每场面试的 `review.md`（带注音）。复盘生成的知识卡片显示成卡片（可朗读、删除，带“你的原话”），点「练这些卡片」只复习这场面试的卡。复盘时生成的卡片也会直接出现在面试对话里。
- **麦克风**：设置里可以选输入设备和语音识别引擎，「测试麦克风」会显示音量，并用所选引擎识别一句话。浏览器引擎下，支持指定设备的 Chrome / Edge 会用选中的设备，否则用 Windows 的默认输入设备；Whisper / OpenAI 录音时直接用选中的设备。
- 🔊 用浏览器的日语语音朗读，速度和语音在设置里调。没有日语语音时，在 Windows「设置 → 时间和语言 → 语音」里添加日语。**面试官的声音**可以选：浏览器语音（默认；用 Edge 打开有微软的在线「自然」语音 Nanami、Keita，自然得多）、OpenAI（`gpt-4o-mini-tts` 按“日企面试官”的口吻读，用语音识别同一个 key，按字数计费，同一句重听不再计费）或不朗读。
- 支持亮色 / 暗色（跟随系统或手动切换）和手机宽度。

复习的快捷键：

| 快捷键 | 作用 |
|---|---|
| `Space` / `Enter` | 翻面 |
| `1` `2` `3` `4` | 重来 / 困难 / 良好 / 简单 |
| `R` / `E` | 朗读答案 / 朗读例句 |
| `F` | 注音开关 |
| `Z` | 撤销上一次评分 |

### 语音识别

浏览器自带的语音识别一次只能识别一种语言：日语里夹的中文词会被硬转成假名或直接丢掉。设置页 → 语音输入 → 「语音识别引擎」可以换成能识别中日英混说的引擎：

| 引擎 | 优点 | 缺点 / 费用 |
|---|---|---|
| 浏览器（默认） | 免费，边说边出字，不用安装 | 一次只能一种语言；声音发到 Google / 微软在线识别 |
| 本机 Whisper | 免费，录音不出本机，中日英混说可以识别 | 说完才出字：8 核 CPU（Ryzen 7 9700X）上 10 秒的话约 4–5 秒，1 分钟约 15 秒；需要下载约 560 MB，运行时占约 1 GB 内存（10 分钟不用自动释放） |
| OpenAI | 混说的效果最好，不占本机算力 | 录音上传到 OpenAI；需要自己的 API key，按录音时长计费：`gpt-transcribe` 约 $0.0045/分钟（默认，可以指定日中英三种语言）、`gpt-4o-transcribe` / `whisper-1` $0.006、`gpt-4o-mini-transcribe` $0.003。一场 45 分钟面试自己说话约 15–20 分钟 ≈ $0.1 |

**中日混说**：输入框左边的「日 / 中 / 混」选识别语言。一句话里中日混着说（例如「何々ております的意思是什么」）时用「混」：本机 Whisper 按日语和中文各识别一次，取把握度更高的结果；OpenAI 则同时允许日中英三种语言。只按日语识别时，中文部分会被硬听成日语（「的意思是什么」→「大事です」）。会话页默认「混」，面试页在 GPU 或 OpenAI 上默认「混」、只用 CPU 时默认「日」（识别两次在 CPU 上会慢一倍）。

**用显卡加速本机 Whisper**：有 NVIDIA 显卡时 `npm run whisper-setup` 会顺带下载官方 CUDA 版（约 685 MB，也可以 `npm run whisper-setup -- --gpu`），设置里「运行设备」默认「自动」就会用 GPU。实测 RTX 5070 Ti 上 5 秒的话约 0.1 秒（CPU 约 4 秒），「混」模式两次识别也只要约 0.2 秒。

用 Whisper / OpenAI 时，点 🎤 开始录音（显示时长和音量），说完再点一次，识别结果填进输入框，确认后再发送；一次最长 3 分钟。识别时会带上“日语为主、夹中文和英文技术词”的提示（会话页切到「中」时是“中文为主”）——没有这个提示，Whisper 会把日语回答里的中文部分直接丢掉。

**安装本机 Whisper**（[whisper.cpp](https://github.com/ggml-org/whisper.cpp)）：

```bash
npm run whisper-setup                      # Windows x64：whisper.cpp CPU 版（GitHub 官方发布，约 9 MB）+ 模型 large-v3-turbo-q5_0（Hugging Face ggerganov/whisper.cpp，约 550 MB）
npm run whisper-setup -- --model large-v3  # 最准的模型（约 3.1 GB）；有 GPU 时推荐，一句话约 0.3–1 秒
npm run whisper-setup -- --model small     # 另一个模型（small 约 470 MB，快约 2 倍，但中文词常被写成片假名）
```

**对比识别**：设置 → 语音输入 → 「对比识别」录一句话（最长 30 秒），用每个已下载的 Whisper 模型（设置了 OpenAI key 时也用 OpenAI）各识别一次，并排显示结果和用时，点「用这个」切换。用自己的声音挑最准的模型。

都下载到 `data/whisper/`。其他系统自己编译 whisper.cpp（或 `brew install whisper-cpp`），在 `hanaseru.config.json` 的 `web.asr.whisper.server` 写上 `whisper-server` 的路径，再运行 `npm run whisper-setup -- --model-only` 下载模型。Web 服务在第一次识别时启动 `whisper-server`（只监听 127.0.0.1 的随机端口），10 分钟不用或退出服务时停止。

**OpenAI API key**：在设置里填（保存在 `data/secrets.json`），或者设环境变量 `OPENAI_API_KEY`，都不会进入 git。

可选配置（`hanaseru.config.json` 的 `web.asr`）：`engine`（默认引擎）、`keywords`（常说的专有名词，例如公司名、技术名，会加进提示）、`prompt.ja` / `prompt.zh`（替换内置提示）、`whisper.threads`、`whisper.model`、`openai.model`。

### 设置页

右上角齿轮打开设置页（`#settings`），分为：账号与 AI 引擎、模型、语音输入、朗读、外观、服务。

**订阅和用量**：「账号与 AI 引擎」里，每个已登录的引擎下面显示订阅（例如 Claude Max、ChatGPT Pro Lite）和各个用量窗口（5 小时、每周、按模型）已用 / 剩余的百分比和重置时间，和 Claude Code 的 `/usage`、Codex 的 `/status` 是同一份数据（Agent SDK 和 `codex app-server` 读取，服务端缓存 1 分钟，可以点「刷新」）。订阅没有公开的 token 总额，所以只有百分比。

更新 Hanaseru（`git pull`）后，页面会立刻是新的，但本地服务还在运行旧代码：页面顶部会提示「Hanaseru 已更新」，点「立即重启」即可（设置页「服务」里也有「重启服务」）。

**模型**：「面试官」「复盘」「调研」「自由会话」各自从**同一个模型列表**里选，Claude 和 Codex 的模型都在里面；用哪个引擎由所选模型决定。列表是从本机的 Claude Code（Agent SDK）和 Codex（`codex debug models`）实时读取的，它们升级后这里跟着变，也可以点「刷新模型列表」。设置保存在 `data/settings.json`，默认值可以写在 `hanaseru.config.json` 的 `web.agent` 里（模型写成 `claude:sonnet`、`codex:gpt-6-luna` 这样，见 `hanaseru.config.example.json`）。

| 选项 | 说明 |
|---|---|
| 模型 | 默认推荐：面试官 Sonnet（快）、复盘 Opus（质量）、调研和自由会话 Sonnet。「默认」表示跟随 Claude Code / Codex 自己的设置 |
| 思考强度 | 选项随模型变化（Codex 的模型可能有 ultra），越高越仔细、越慢、用量越多 |
| 扩展思考 | 只有 Claude；关闭后回复更快 |
| fast mode | 只在支持的模型上可选。Claude：Opus 输出约快 2.5 倍，订阅用户从 usage credits 扣费；Codex：模型目录里的「Fast」档（1.5–2 倍速，用量更多）。Claude 没生效时界面会显示原因 |
| 最多轮数（调研，只有 Claude） | 一次调研最多调用工具多少轮，留空不限 |

复盘接着面试的对话进行，所以复盘和面试官必须用同一个引擎；两者不一致时，复盘继续用面试官的模型，设置页会提示。

**语音输入**：选麦克风、测试音量和识别。浏览器要先获得麦克风权限才会给出设备的真实名称，没权限时页面上有「允许访问麦克风」按钮。

用 Claude 时，AI 只能读文件、联网搜索、运行 `node scripts/*.mjs`、写 `data/` 下的文件，其他操作都会被拒绝；用 Codex 时由 Codex 自己的沙箱限制在仓库目录内。

## 备用：在终端里用（Claude Code / Codex）

`launcher/Hanaseru.ps1` 是终端菜单；也可以直接在这个文件夹里打开 Claude Code：

| 命令 | 作用 |
|---|---|
| `/prep SEGA` | 面试前联网调研这家公司，生成出题参考 |
| `/interview SEGA 45` | 45 分钟模拟面试（`strict` 模式不给提示） |
| `/review` | 复盘（面试结束后会自动执行） |
| `/study かなり是什么意思` | 自由会话：解答日语问题并生成卡片 |
| `/quiz 15` | 练 15 张到期卡片；`/quiz 10 interview` 只练面试里产生的卡 |

Codex：直接说「面试 SEGA 45分钟」「练卡片」即可，`AGENTS.md` 会把它指向同样的工作流。

## 卡片
- 内置卡组：`decks/business-ja.json`（商务日语、面试表达、敬语）、`decks/expressions-ja.json`（面试例句：按场景整理、可以直接说出口的整句）、`decks/vocab-ja.json`（面试和工程师工作的高频词汇）、`decks/grammar-hanabira.json`（从 [hanabira.org](https://hanabira.org) 的 N1/N2 文法中挑选面试、商务常用句型，补充中文并改写例句；已全部校对。来源与修改说明见 [decks/ATTRIBUTION.md](decks/ATTRIBUTION.md)）
- 调度算法：[FSRS](https://github.com/open-spaced-repetition/ts-fsrs)
- 注音：kuromoji（脚本自动生成，不由 AI 手写）；读错时在 JSON 里写 `{漢字|よみ}` 覆盖
- 导出到 Anki：`npm run export-anki` → `data/hanaseru-anki.tsv`

## 隐私
`data/`（面试记录、卡片、设置、OpenAI API key、Whisper 模型）和 `hanaseru.config.json` 已在 `.gitignore` 中，个人信息不会进入仓库。

## License

[MIT](LICENSE)

## Roadmap
- [x] Phase 0：基于 AI 编程助手的面试、复盘、卡片
- [ ] Phase 1：本地 Web 界面 + MCP Server
  - [x] 本地 Web 界面：卡片复习、卡组浏览、复盘浏览、注音开关、朗读
  - [x] Web 里进行面试和调研（Agent SDK，用订阅登录）、语音输入、模型和 fast mode 设置
  - [x] 文法卡组：hanabira.org N1/N2（CC BY 4.0）导入 + 校对（73 张）
  - [ ] PWA（手机上离线复习）
  - [ ] MCP Server（Claude Desktop / Codex 共用）
- [x] Phase 2：语音面试（自动对话循环 + 静音检测、TTS 面试官、只听不看、录音回放）
  - [ ] 口语指标：语速、回答时长、口头禅（えーと / あの）、长停顿
