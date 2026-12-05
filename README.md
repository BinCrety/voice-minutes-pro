# 智声纪要 Pro (Voice Minutes Pro)

一款面向 **macOS & Windows** 的长录音转写、可回听会议纪要生成与 Obsidian 本地知识库双向同步桌面工作台。

## 📦 开箱即用安装包下载（v1.1.0 免环境版）

所有独立安装包均**内置 Node.js + FFmpeg + Whisper 离线引擎**，下载后无需配置命令行或安装第三方运行库，双击即可使用：

- 👉 前往 [GitHub Releases v1.1.0](https://github.com/BinCrety/voice-minutes-pro/releases/tag/v1.1.0) 下载：
  - **Windows 10 / 11 (64位)**：`VoiceMinutesPro-Setup-1.1.0-win64.exe`（双击安装，基于 `.NET 8 + WebView2` 原生桌面窗口）
  - **macOS (Apple Silicon M 系列)**：`VoiceMinutesPro-1.1.0-macOS-arm64.dmg`（打开镜像拖入「应用程序」，基于 Swift `WKWebView` 原生透明标题栏窗口）

## 核心特性

- **100% 时长完整性门禁**：通过 `ffprobe` 提取真实音频时长、`ffmpeg` 进行 16kHz 物理切片并逐段校对，拦截半截转写与凭空编造。
- **双引擎转写与中文专项精修**：支持本地 `whisper.cpp` 离线转写与云端大模型二次精修，内置繁简转换、Whisper 尾部复读幻觉剔除、自然段智能聚合以及本地可配置私有词库纠偏。
- **投研级可回听会议纪要**：输出 10 大结构化章节、行内 `[MM:SS]` 可点击回听时间胶囊、三类观点定性标签（明确陈述 / 判断预测 / 未确认推测）与关键实体二次核对清单（人名、公司名、日期、金额、比例、点位）。
- **Obsidian 双向同步**：直写本地 Obsidian Vault，自动生成 YAML Frontmatter、Callouts、`mermaid` 跟进路线图及 Tasks 待办清单，并支持发音人全局重命名增量更新与跨平台一键唤起客户端。
- **双端原生桌面体验**：macOS 提供集成透明红绿灯标题栏的 Swift `WKWebView` 应用（`智声纪要 Pro.app`）；Windows 提供自动避让占用端口、支持系统原生文件/目录选择器的 `.NET 8 + WebView2` 桌面应用。

## 开发者从源码运行与构建

- **系统环境要求**：Node.js 20+、`ffmpeg` / `ffprobe`、`whisper-cpp`（macOS 可通过 `brew install node ffmpeg whisper-cpp` 安装）。

### 1. 克隆仓库并启动网页工作台

```bash
git clone https://github.com/BinCrety/voice-minutes-pro.git
cd voice-minutes-pro
npm start
```

启动后在浏览器访问 `http://127.0.0.1:8765` 即可使用。

### 2. 本地打包桌面端安装镜像

- **macOS 打包免环境 `.app` 与 `.dmg` 镜像**：

```bash
npm run build:dmg
```

- **Windows 打包**：推送代码至 GitHub 后，[`.github/workflows/build-windows.yml`](.github/workflows/build-windows.yml) 会在 `windows-latest` Runner 自动下载 win-x64 独立运行时、运行全量测试并使用 Inno Setup 6 编译输出 `VoiceMinutesPro-Setup-1.1.0-win64.exe`。

### 3. 首次运行配置

1. 打开右上角「设置」页面：
   - 若使用云端转写与纪要精修，请填入 Gemini 或 OpenAI 兼容 API Key；
   - 若使用全本地离线转写，请在模型管理面板下载或指定本地 Whisper GGML 模型；
   - 填写或通过原生目录选择器选取你的本地 Obsidian Vault 目录路径。
2. 如需针对特定行业或团队缩写修正同音错别字，可在数据目录的 `custom-corrections.json` 中添加私有词库（格式示例见下方隐私说明）。

## 隐私与数据安全

- **私有数据与密钥隔离**：所有录音文件、切片缓存、会议记录 JSON、API 密钥配置（`config.json`）、本地下载的模型以及私有词库均保存在本地应用数据目录中，不会上传或提交至代码仓库：
  - **macOS 独立版**：`~/Library/Application Support/VoiceMinutesPro`
  - **Windows 独立版**：`%LOCALAPPDATA%\VoiceMinutesPro`
  - **源码开发模式**：仓库根目录下的 `data/`（已被 `.gitignore` 整目录忽略）
- **自定义私有同音词纠偏词库**（可选）：在对应数据目录下创建 `custom-corrections.json`，放置如下格式的数组，即可在不改动源码的前提下自动修正专有名词：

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

## 运行测试

```bash
npm test
```

## 开源协议

本项目基于 [MIT License](./LICENSE) 免费开源。
