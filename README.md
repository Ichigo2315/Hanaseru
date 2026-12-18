**中文** | [English](README.en.md)

# Hanaseru（話せる）

> AI mock interviews in Japanese that turn every answer you couldn't say into a flashcard.
> 話せなかった言葉を、次は話せる言葉に。

日语面试口语训练工具。AI 面试官根据你的 CV 和目标岗位用日语提问、追问；面试后自动复盘（带注音），把你没说出来的表达变成卡片，用间隔重复练到能脱口而出。

- **模拟面试**：30–60 分钟，可以全程语音（面试官朗读问题，你开口回答，停顿后自动发送），也可以「只听不看」练听力
- **复盘 + 卡片**：每个卡住的地方都会变成带例句的卡片，录音可以回放
- **复习**：FSRS 间隔重复，内置商务日语、面试表达、高频词汇、N1/N2 文法共 276 张
- **自由会话**：用中文问单词、文法、敬语，AI 讲解并做成卡片
- **中日英混说的语音输入**：浏览器、本机 Whisper（免费、不联网）或 OpenAI

界面支持**中文 / 日本語 / English**（设置 → 外观 → 界面语言，默认跟随浏览器）。一切都在本机运行，打开浏览器使用。AI 用你自己的 **Claude（Pro / Max）或 ChatGPT（Plus / Pro 等）订阅**，不需要 API key；只复习卡片的话不需要任何账号。

## 安装

支持 **Windows 10 / 11** 和 **macOS**。

1. **下载**：本页右上角 **Code → Download ZIP**，解压到任意位置（或 `git clone`）。
2. **安装**：
   - Windows：双击 **`setup.cmd`**
   - macOS：双击 **`setup.command`**。如果提示“无法验证开发者”：到「系统设置 → 隐私与安全性」点「仍要打开」；或者打开「终端」，输入 `sh `（后面有空格），把 `setup.sh` 拖进窗口，回车

   安装程序会自动准备好一切：Node.js（没有的话下载官方便携版，不改系统设置）、依赖（含 Claude Code 和 Codex），然后创建快捷方式并打开浏览器。第一次大约 2–5 分钟。
3. **在浏览器里按「开始使用」的提示操作**：登录 AI 账号（必需，跳转到官方页面登录）→ 上传 CV、填目标公司（推荐）→ 语音识别、面试官声音（可选，都能在页面里一键安装或设置）。

以后从 **开始菜单**（Windows）或 **启动台 / Spotlight**（macOS）打开 Hanaseru。

## 常见问题

**要花钱吗？** Hanaseru 本身免费（MIT）。面试和会话用的是你订阅里的额度，设置 → 账号里能看到用量。可选的 OpenAI 语音识别 / 朗读按量计费，需要自己的 API key。

**我的资料会发给谁？** CV、面试记录、卡片都只保存在本机的 `data/` 文件夹。面试时，资料只发给你登录的 AI（Claude 或 ChatGPT）。

**怎么更新？** 重新下载 ZIP 覆盖原文件夹（`data/` 会保留），或者 `git pull`；然后打开 Hanaseru，页面提示更新时点「立即重启」。

**安装失败？** 检查网络后重新运行安装程序（可以重复运行）。还不行的话，把窗口里的信息贴到 [Issues](https://github.com/Ichigo2315/Hanaseru/issues)。

**怎么卸载？** 删掉文件夹，再删掉快捷方式：Windows 是开始菜单里的 Hanaseru，macOS 是 `~/Applications/Hanaseru.app`。

## 文档

- [使用说明](docs/guide.md)：面试、语音面试、复习、会话、语音识别、设置项、快捷键
- [进阶](docs/advanced.md)：配置文件、在终端里用 Claude Code / Codex、命令行脚本、数据文件

## 致谢

文法卡组改编自 [hanabira.org](https://hanabira.org)（CC BY 4.0，见 [decks/ATTRIBUTION.md](decks/ATTRIBUTION.md)）；本机语音识别用 [whisper.cpp](https://github.com/ggml-org/whisper.cpp)；注音用 [kuroshiro](https://github.com/hexenq/kuroshiro) + kuromoji；调度用 [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs)。

## License

[MIT](LICENSE)
