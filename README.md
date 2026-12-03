# 智声纪要 Pro (Voice Minutes Pro)

一款面向 macOS 的长录音转写、可回听会议纪要生成与 Obsidian 本地知识库双向同步工作台。

## 核心特性

- **100% 时长完整性门禁**：通过 `ffprobe` 提取真实音频时长、`ffmpeg` 进行 16kHz 物理切片并逐段校对，拦截半截转写与凭空编造。
- **双引擎转写与中文专项精修**：支持本地 `whisper.cpp` 离线转写与云端大模型二次精修，内置繁简转换、Whisper 尾部复读幻觉剔除、自然段智能聚合以及本地可配置私有词库纠偏。
- **投研级可回听会议纪要**：输出 10 大结构化章节、行内 `[MM:SS]` 可点击回听时间胶囊、三类观点定性标签（明确陈述 / 判断预测 / 未确认推测）与关键实体二次核对清单（人名、公司名、日期、金额、比例、点位）。
- **Obsidian 双向同步**：直写本地 Obsidian Vault，自动生成 YAML Frontmatter、Callouts、`mermaid` 跟进路线图及 Tasks 待办清单，并支持发音人全局重命名增量更新。
- **Mac 原生桌面体验**：提供无外置浏览器地址栏的 Swift `WKWebView` 桌面外壳（`智声纪要 Pro.app`），启动时动态定位项目目录并拉起本地后端服务。

## 运行环境要求

- macOS（推荐 Apple Silicon Mac）
- 通过 [Homebrew](https://brew.sh/) 安装基础依赖：

```bash
brew install node ffmpeg whisper-cpp
```

## 快速开始

### 1. 克隆仓库并启动网页工作台

```bash
git clone https://github.com/BinCrety/voice-minutes-pro.git
cd voice-minutes-pro
npm start
```

启动后在浏览器访问 `http://127.0.0.1:8765` 即可使用。

### 2. 构建并运行 Mac 原生客户端（可选）

```bash
npm run build:mac
open "智声纪要 Pro.app"
```

> 若将仓库整体拷贝到另一台 Mac，建议在该机器重新执行一次 `npm run build:mac`，并在工作台「设置」页中重新填入个人 API Key 与本地 Obsidian Vault 路径。

### 3. 首次运行配置

1. 打开右上角「设置」页面：
   - 若使用云端转写与纪要精修，请填入 Gemini 或 OpenAI 兼容 API Key；
   - 若使用全本地离线转写，请在模型管理面板下载或指定本地 Whisper GGML 模型；
   - 填写你的本地 Obsidian Vault 目录路径。
2. 如需针对特定行业或团队缩写修正同音错别字，可在本地 `data/custom-corrections.json` 中添加私有词库（格式示例见下方隐私说明）。

## 隐私与数据安全

- **私有数据隔离**：所有音频文件、切片缓存、会议记录 JSON、API 密钥配置（`data/config.json`）、本地下载的模型以及私有词库全部保存在本地 `data/` 目录中。`.gitignore` 已将 `data/` 整目录忽略，不会被提交到 Git 仓库。
- **自定义私有同音词纠偏词库**（可选）：在 `data/custom-corrections.json` 放置如下格式的数组，即可在不改动源码的前提下自动修正专有名词：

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
