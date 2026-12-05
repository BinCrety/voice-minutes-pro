<div align="center">
  <img src="macos/AppIcon.iconset/icon_256x256.png" width="88" height="88" alt="智声纪要 Pro 图标" />
  <h1>智声纪要 Pro (Voice Minutes Pro)</h1>
  <p>把长会议录音完整转成可点击回听的结构化纪要，并直接写入本地 Obsidian 笔记库。</p>
  <p>
    <strong>简体中文</strong> ·
    <a href="docs/i18n/README.zh-TW.md">繁體中文</a> ·
    <a href="docs/i18n/README.en.md">English</a> ·
    <a href="docs/i18n/README.ja.md">日本語</a> ·
    <a href="docs/i18n/README.ko.md">한국어</a> ·
    <a href="docs/i18n/README.es.md">Español</a> ·
    <a href="docs/i18n/README.fr.md">Français</a>
  </p>
</div>

<p align="center">
  <img src="docs/screenshots/home.png" width="100%" alt="智声纪要 Pro 首页工作台" />
</p>
<p align="center">
  <img src="docs/screenshots/minutes-detail.png" width="100%" alt="可点击时间点回听的结构化纪要与右侧核对栏" />
</p>

## 下载安装（v1.1.0 免配置版）

安装包已内置 Node.js、FFmpeg 与 `whisper.cpp` 离线语音引擎，无需打开终端或单独安装运行库。前往 [GitHub Releases v1.1.0](https://github.com/BinCrety/voice-minutes-pro/releases/tag/v1.1.0) 下载对应系统版本：

- Windows 10 / 11（64 位）：下载 `VoiceMinutesPro-Setup-1.1.0-win64.exe`，双击安装即可运行（基于 `.NET 8` 与 `WebView2` 原生窗口）。
- macOS（Apple Silicon M 系列芯片）：下载 `VoiceMinutesPro-1.1.0-macOS-arm64.dmg`，拖入「应用程序」即可使用（基于 Swift `WKWebView` 原生窗口）。

## 它解决什么问题

很多转写工具处理一两小时的长录音时，容易只摘要前十几分钟、把听不清的数字强行编造出来，或者生成的纪要没法回头核对原话。智声纪要 Pro 围绕「录得稳、转得全、核得准」做了四件事：

### 先锁定时长，再生成纪要
导入音视频后，先用 `ffprobe` 读取精确总时长，再由 `ffmpeg` 切分为 16kHz 单声道音频逐片转写。只有整段录音全部转写完毕，系统才允许进入纪要总结阶段，杜绝只看开头就下结论。

### 离线与云端双模式，不确定的内容绝不瞎猜
支持本机 `whisper.cpp` 完全离线转写，也支持接入你自己的 Gemini、DeepSeek、硅基流动、Groq 或 OpenAI 兼容接口。内置繁简转换、Whisper 尾部重复句清理与同音错词修正；遇到低置信度的人名、公司名、日期、金额、比例和点位，会明确标出「听不清」或「待确认」，留给你二次核对。

### 点击时间点直接回听原话
生成的结构化纪要包含 10 个固定章节。正文里的每个关键结论都带有 `[MM:SS]` 时间标签，点一下就能把内置播放器跳回当时的那句话，并按「明确陈述」「判断预测」「未确认推测」区分发言性质。

### 直接写入本地 Obsidian 仓库
一键把纪要保存为本地 Obsidian Vault 中的 Markdown 文件，自动生成 YAML 属性头、Callouts 折叠块、`mermaid` 跟进图与待办事项。在软件里给「发言人 1、发言人 2」改名或勾选待办后，本地笔记也会同步更新，并可直接唤起 Obsidian 客户端定位到该篇笔记。

## 首次使用设置

打开软件右上角的「设置」：

1. 选择语音转写方式：全本地离线使用可在模型面板一键下载 Whisper 模型（Mac 推荐 `Large-v3-Turbo`，Windows CPU 环境推荐轻量的 `Small-Q5`）；追求速度也可填入云端语音与大模型 API Key。
2. 选择你的本地 Obsidian 仓库目录，同步后的会议笔记会自动存入指定子目录（默认 `01-Meetings`）。

## 数据与隐私

录音原文件、音频切片、会话记录、API 密钥（`config.json`）、已下载的本地模型和自定义词库全部保存在你电脑本地，不会上传到任何第三方中转服务器：

- macOS 独立版：`~/Library/Application Support/VoiceMinutesPro`
- Windows 独立版：`%LOCALAPPDATA%\VoiceMinutesPro`
- 源码运行模式：仓库根目录下的 `data/`（已在 `.gitignore` 中整目录忽略）

如果团队内部有常被听错的专有名词，可以在上述数据目录新建 `custom-corrections.json` 自动替换同音错字：

```json
[
  {
    "from": "星云课记",
    "to": "星云科技",
    "category": "公司名",
    "note": "同音专有名词修正示例"
  }
]
```

## 从源码运行与打包

如果你是开发者，想直接在本地修改代码或自行打包，请先准备 Node.js 20+、`ffmpeg` 与 `whisper-cpp`（macOS 可执行 `brew install node ffmpeg whisper-cpp`）。

启动本地网页工作台（默认地址 `http://127.0.0.1:8765`）：

```bash
git clone https://github.com/BinCrety/voice-minutes-pro.git
cd voice-minutes-pro
npm start
```

运行全量自动化测试：

```bash
npm test
```

桌面端打包：
- macOS：执行 `npm run build:dmg` 生成免环境 `.app` 与 `.dmg` 安装镜像。
- Windows：推送代码后由 [`.github/workflows/build-windows.yml`](.github/workflows/build-windows.yml) 在 GitHub Actions `windows-latest` 环境自动拉取独立运行时、跑完测试并编译 Inno Setup 安装包。

## 开源协议

基于 [MIT License](./LICENSE) 开源。
