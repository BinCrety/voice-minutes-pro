# 技术架构与实现方案 —— 智声纪要 Pro (Mac mini M2 专属版)

> **版本**：v1.0.0-MVP
> **目标运行环境**：macOS (Apple Silicon M2 深度优化，兼容 M1/M3/M4)
> **关联文档**：[PRD.md](../PRD.md)

---

## 一、 架构设计目标与针对 M2 芯片的优化策略

结合 [PRD.md](../PRD.md) 中的四大核心铁律（**100% 时长完整性门禁、7 类关键实体二次核对、三类观点定性剥离、共识可视化与 Obsidian 本地闭环**）以及用户的 **Mac mini M2** 硬件特性，本技术方案遵循以下设计准则：

1. **榨干 Apple Silicon (M2) 硬件算力**：
   - 本地转写引擎利用 M2 的 **Metal GPU** 与 **16 核神经网络引擎 (ANE)**，通过 `whisper.cpp` (Metal/CoreML) 与阿里 `FunASR` 本地边车服务，实现 60 分钟长音频在 1.5~3 分钟内离线转写完毕，并原生支持多发言人声纹分离（`发言人1`、`发言人2`）。
2. **主进程与重计算隔离（零卡顿 UI）**：
   - 音频转码切片（FFmpeg）与本地模型推理由独立子进程（Child Process / Sidecar）承载，通过流式标准输出（stdout）或本地 IPC 向渲染进程推送实时进度，确保 React 双栏工作台保持 60fps 丝滑交互。
3. **代码级强制门禁（Guardrails in Code）**：
   - 在架构层面设置状态机门禁：未通过 `DurationValidator` 的 100% 时长覆盖校验，代码层直接锁死 LLM 总结调用入口，从物理上杜绝“只看开头片段总结”。
4. **两阶段 LLM 零幻觉管道（Two-Pass LLM Pipeline）**：
   - 拆分「二次核对（Pass 1）」与「10大模块纪要 + 共识跟进图生成（Pass 2）」，强制输出带时间戳与置信度状态的严格 JSON Schema，对低置信度片段强制落入第 10 章《听不清、无法确认或可能识别错误的内容》。

---

## 二、 整体技术栈选型清单

| 架构分层 | 核心技术选型 | 选型理由与职责说明 |
| :--- | :--- | :--- |
| **桌面容器层** | **Electron 33+ (Node.js 20+)** | 提供完整的本地文件系统权限（直写 Obsidian Vault）、子进程调度（FFmpeg / 本地模型）、以及 `obsidian://` URL Scheme 唤醒能力。 |
| **前端视图层** | **React 18 + TypeScript 5 + Vite** | 类型安全地管理复杂的双栏音字联动状态、发言人全局重命名映射、二次核对表格与多标签工作台。 |
| **UI 与可视化层** | **Tailwind CSS + Mermaid.js + Lucide** | 快速构建高对比度生产力暗色界面；内置 Mermaid 引擎实时将会议共识与跟进路径渲染为可视化流程图。 |
| **音频处理底座** | **FFmpeg / FFprobe (arm64 原生二进制)** | 毫秒级提取音频精确总时长（`durationMs`）；统一将 `.mp3/.m4a/.mp4/.mov/.wav` 转换为 `16kHz 单声道 PCM WAV`；按静音检测（`silencedetect`）智能切片。 |
| **转写与声纹层 (双引擎)** | **本地引擎**：`FunASR` (Paraformer + CAM++ 说话人分离) / `whisper.cpp` (Metal GPU 加速)<br>**云端引擎**：OpenAI Whisper 兼容 API (OpenAI / Groq) | 统一封装为 `ITranscriptionEngine` 接口。本地支持纯离线转写与多发言人区分；云端支持超 25MB 长音频并发分片请求与时间戳重对齐。 |
| **核对与纪要层 (LLM)** | **OpenAI SDK 兼容层**（支持 DeepSeek-V3/R1、Claude 3.5/3.7、GPT-4o、Gemini、通义千问及本地 Ollama） | 利用 128K 长上下文一次性吞入整场万字逐字稿，执行 Pass 1（7类关键实体二次核对）与 Pass 2（10大模块纪要 + 三类定性标签 + Mermaid 跟进图）。 |
| **本地持久化与集成** | **SQLite (`better-sqlite3`) / 本地 JSON + Node `fs/promises`** | 本地保存全部会议任务、音频切片索引与核对状态；零网络依赖直写本地 Obsidian Vault `.md` 文件。 |
| **自动化测试框架** | **Vitest + Node Test Runner** | 严格落实 `AGENTS.md` 规范，对完整性门禁、发言人改名、二次核对状态机、10模块纪要与 Obsidian 导出进行全量回归测试。 |

---

## 三、 系统分层架构图

```mermaid
flowchart TB
    subgraph UI["渲染进程 (React 18 + TypeScript + Tailwind + Mermaid.js)"]
        Player["🎵 顶部全局倍速波形播放器 & 时长校验状态栏"]
        LeftPane["📝 左栏：全量逐字稿流 (音字同步跳转 / 发言人改名 / 听不清高亮)"]
        RightPane["🗂️ 右栏四标签工作台"]
        Tab1["🎯 Tab1: 共识与目标跟进图文看板 (Mermaid路线图 + Tasks)"]
        Tab2["📑 Tab2: 10大标准模块纪要 (明确陈述/判断预测/未确认推测)"]
        Tab3["🔍 Tab3: 7类实体二次核对中心 (人名/公司/日期/金额/比例/点位/结论)"]
        Tab4["🟣 Tab4: Obsidian 本地 Vault 实时预览与一键同步"]
        RightPane --> Tab1 & Tab2 & Tab3 & Tab4
    end

    subgraph Main["Electron 主进程 / 核心领域服务层 (Node.js + TypeScript)"]
        IPC["IPC 通信桥 (ContextBridge 类型安全接口)"]
        AudioSvc["AudioPreprocessor (FFprobe 时长锁定 + FFmpeg 16kHz 静音切片)"]
        Guard["CoverageGatekeeper (100% 时长覆盖率强制门禁)"]
        ASRSvc["DualEngineTranscriber (本地/云端双引擎调度 + 发言人对齐)"]
        VerifySvc["SecondPassVerifier (Pass 1: 7类关键实体交叉核对与听不清拦截)"]
        MinutesSvc["MinutesGenerator (Pass 2: 10大模块 + 三类观点定性 + Mermaid 生成)"]
        ObsidianSvc["ObsidianVaultBridge (本地 .md 直写 + YAML/Callouts/Tasks + URL 唤醒)"]
        Store["LocalStore (SQLite / JSON 本地会话与音频缓存持久化)"]
    end

    subgraph External["Mac mini M2 本地算力与外部生态"]
        LocalBin["💻 M2 Metal 加速引擎 (FunASR 说话人分离 / whisper.cpp / FFmpeg arm64)"]
        CloudAPI["☁️ 云端 ASR & LLM API (Whisper / DeepSeek / Claude / OpenAI / Ollama)"]
        ObsidianApp["🟣 本地 Obsidian Vault 文件夹 & Obsidian 客户端"]
    end

    UI <--> IPC
    IPC --> AudioSvc --> ASRSvc --> Guard
    Guard -- "校验通过 (100%覆盖)" --> VerifySvc --> MinutesSvc --> ObsidianSvc
    AudioSvc & ASRSvc & VerifySvc & MinutesSvc <--> Store
    AudioSvc & ASRSvc --> LocalBin
    ASRSvc & VerifySvc & MinutesSvc --> CloudAPI
    ObsidianSvc --> ObsidianApp
```

---

## 四、 核心业务流水线技术实现细节

### 4.1 Stage 1：音频预处理与精确时长锁定 (`AudioPreprocessor`)
1. **防丢录音落盘**：
   - 使用麦克风录音时，前端每 `3000ms` 触发一次 `MediaRecorder.ondataavailable`，通过 IPC 追加写入本地临时目录 `~/Library/Application Support/VoiceMinutesPro/recordings/<sessionId>.webm`，防止长会议中途崩溃丢数据。
2. **精确时长提取（铁律 1 前置条件）**：
   - 调用 `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 input.ext` 获取精确到毫秒的 `totalDurationSeconds`。
3. **标准化与静音智能切片**：
   - 统一转码为 `16000Hz, 单声道, s16le WAV`。
   - 对超过 15 分钟的长音频，利用 `ffmpeg -af silencedetect=noise=-35dB:d=0.6` 自动寻找句间静音点进行无损切片（每片约 10 分钟），记录每片的精确起始偏移量 `chunkOffsetSeconds`，确保切片处不截断词语，且合并后时间戳与原音频 100% 对齐。

### 4.2 Stage 2：双引擎全量转写、多发言人区分与完整性门禁 (`DualEngineTranscriber` & `CoverageGatekeeper`)
1. **统一转写接口抽象**：
   ```typescript
   export interface TranscriptSegment {
     id: string;
     startSeconds: number;
     endSeconds: number;
     speakerId: string;       // 默认 "spk-1" -> 显示为 "发言人1"
     text: string;
     confidence: number;      // 0.0 ~ 1.0 声学置信度
     isUnclear: boolean;      // confidence < 0.65 时自动置为 true
   }
   ```
2. **多发言人分离（Speaker Diarization）实现策略**：
   - **本地模式（Mac mini M2 推荐）**：调用本地 `FunASR` 服务（内置 `Paraformer-large` 语音识别 + `CAM++` 说话人聚类模型），直接输出每句话的 `spk_id`；或使用 `whisper.cpp` 搭配 `pyannote / sherpa-onnx` 本地声纹聚类。所有未命名发言人按首次出场顺序统一编号为 `发言人1`、`发言人2`、`发言人3`...
   - **云端模式**：调用支持 `verbose_json`（含 segment/word 时间戳与 `no_speech_prob`）的 Whisper API 及声纹分离接口。
3. **低置信度自动标记“听不清”（铁律：不猜测）**：
   - 当某语段 `confidence < 0.65` 或存在高背景噪声时，系统禁止大模型自行脑补连顺句子，强制在文本中插入 `【听不清 MM:SS】` 或 `【待确认：疑似XXX MM:SS】` 标记。
4. **100% 完整性门禁算法 (`CoverageGatekeeper`)**：
   - 计算所有成功转写切片的累计覆盖时长 `transcribedSeconds`。
   - **硬性断言**：仅当 `transcribedSeconds >= totalDurationSeconds * 0.99`（允许末尾静音误差 <1%）且所有切片状态均为 `COMPLETED` 时，`canGenerateMinutes` 才返回 `true`；否则直接抛出 `INCOMPLETE_TRANSCRIPTION_ERROR`，UI 显示红色拦截门禁。

### 4.3 Stage 3：7 类关键实体第二次核对 (`SecondPassVerifier` - LLM Pass 1)
在整段转写 100% 完成后，不直接生成纪要，而是先执行专门的 **Pass 1 二次核对 Prompt**：
- **输入**：带时间戳与发言人的完整逐字稿 + 低置信度片段索引。
- **专项扫描目标（7 类）**：`人名`、`公司名`、`日期`、`金额`、`比例`、`点位`、`核心结论`。
- **核对逻辑**：
  1. **前后文一致性比对**：检查同一数字、专有名词在会议前中后段是否出现矛盾或同音异字（如 `陈明远` vs `陈鸣远`，`580万` vs `500万`）。
  2. **声学置信度交叉验证**：若某实体落在低置信度区间（如 34:18 咳嗽声处提到的供应商名称），强制将其核对状态设为 `inaudible`（听不清）或 `pending`（待确认），绝不输出未经证实的确定名称。
  3. **输出结构**：生成《二次核对与存疑清单》，每条绑定 `timeSeconds`，供用户在 UI 上点击一键重听原声并手动点击“✅ 已确认 / ⚠️ 待确认 / ❓ 听不清”。

### 4.4 Stage 4：10 大模块结构化纪要、三类观点定性与共识看板 (`MinutesGenerator` - LLM Pass 2)
结合全量逐字稿与 Pass 1 核对结果，生成严格遵循 JSON Schema 的纪要对象：
1. **结构模板引擎**：
   - 若用户提供自定义结构模板，则按用户模板渲染；
   - 若未指定，默认强制生成 **10 大标准模块**：
     1. `会议基本信息`（含总时长、100% 覆盖校验结果、发言人清单）
     2. `一页摘要`
     3. `核心结论`
     4. `分主题详细纪要`
     5. `重要数据与时间节点`
     6. `共识、分歧与待确认事项`
     7. `风险提示`
     8. `行动清单`
     9. `按时间顺序的详细记录`
     10. `听不清、无法确认或可能识别错误的内容`（独立防幻觉专章）
2. **三类观点定性强制分类器**：
   - 每个重要观点必须包含 `timeSeconds`（录音时间戳）与 `statementType` 枚举：
     - `explicit`（🟢 **录音中明确陈述的内容**）：既定事实、历史数据、当场拍板的决议。
     - `judgment`（🔵 **发言人的判断或预测**）：带有“我认为、我判断、预计明年能到...”等主观推演或趋势预测。
     - `unconfirmed`（🟠 **尚未确认的推测**）：带有“我猜、大概、还没跑过压测、待核实”等未经证实的假设。
3. **共识与后续跟进 Mermaid 自动生成**：
   - 自动将提取出的 `consensusList`（共识）、`disagreements`（分歧）、`unclearSegments`（待核实项）与 `actionItems`（含负责人、截止日期的行动项）编译为 `flowchart LR` 格式的 Mermaid 路线图代码，直观展示“达成了什么共识 ➔ 后面如何进一步跟进”。

### 4.5 Stage 5：Obsidian 本地知识库深度同步引擎 (`ObsidianVaultBridge`)
1. **原生增强 Markdown 组装**：
   - **YAML Frontmatter**：写入 `title`, `date`, `duration`, `coverage`, `speakers`, `consensus_count`, `pending_tasks`, `unverified_count`, `tags`，无缝对接 Obsidian 的 **Dataview** 与 **Bases** 数据库查询。
   - **Callouts 视觉卡片**：使用 `> [!success]` 渲染核心共识，`> [!warning]` 渲染分歧与待确认，`> [!danger]` 渲染第 10 章“听不清与可能识别错误的内容”。
   - **Mermaid 流程图块**：原样嵌入 `mermaid` 代码块，Obsidian 零插件直接渲染跟进路线图。
   - **Obsidian Tasks 待办格式**：将行动清单渲染为 `- [ ] 任务描述 👤 [[发言人1]] ⏫ 📅 2026-12-05 ⏱️ [08:32]`。
2. **本地直写与双向状态同步**：
   - 通过 Node.js `fs.writeFile` 直接写入用户配置的本地 Obsidian Vault 路径（如 `~/Documents/Obsidian/<Vault>/01-Meetings/`）。
   - 当用户在 App 内重命名发言人（如 `发言人1` ➔ `张总`）或勾选某项行动完成时，重新触发增量覆写，并可通过 `shell.openExternal('obsidian://open?vault=...&file=...')` 一键唤起本地 Obsidian 客户端查看。

---

## 五、 项目工程目录结构规划

```text
录音转文字/
├── AGENTS.md                   # 研发铁律：每次改动必写测试、测试全过、原子化 Git Commit
├── PRD.md                      # 产品设计文档
├── docs/
│   └── TECHNICAL_DESIGN.md     # 本技术架构与实现方案文档
├── package.json                # 依赖与脚本配置
├── index.html                  # 客户端渲染入口 (支持独立预览与桌面窗口加载)
├── electron/                   # Electron 主进程与本地系统桥接层 (分阶段演进)
│   ├── main.ts                 # 窗口管理、IPC 注册、obsidian:// 唤醒
│   ├── preload.ts              # 安全暴露给渲染进程的 API
│   ├── audioPreprocessor.ts    # FFprobe 时长提取与 FFmpeg 16kHz 切片
│   ├── localAsrRunner.ts       # Mac mini M2 本地 FunASR / whisper.cpp 进程调度
│   └── obsidianBridge.ts       # 本地 Vault 文件直写与同步
├── src/                        # 核心领域逻辑与前端工作台
│   ├── mockData.js             # 领域模型純函数（完整性门禁、发言人改名、二次核对、Obsidian导出）及模拟数据集
│   └── app.js                  # 双栏工作台、音字同步播放器、共识跟进看板与 10 大模块渲染引擎
└── tests/                      # 自动化测试套件
    └── demo.test.mjs           # 核心业务铁律与文档/视图完整性单元测试
```

---

## 六、 测试验证与工程交付规范（严格对标 `AGENTS.md`）

为确保高严谨度，每次代码演进均需通过以下自动化测试矩阵并生成独立 Git Commit：

1. **完整性门禁单元测试**：
   - 构造 `transcribedSeconds < durationSeconds` 的未完成会话，断言 `validateTranscriptCoverage().canGenerateMinutes === false`，确保 100% 拦截片面总结。
2. **多发言人区分与全局重命名测试**：
   - 验证初始默认名称为 `发言人1`、`发言人2`；调用 `renameSpeakerInSession` 后，验证逐字稿、纪要结论、行动清单负责人及 Obsidian `[[双链]]` 全量同步更新。
3. **二次核对与防猜测测试**：
   - 验证 `人名、公司名、日期、金额、比例、点位、结论` 7 类实体完整提取；验证低置信度条目显式包含 `听不清` 或 `待确认` 字样，且支持状态流转（`verified` / `pending` / `inaudible`）。
4. **10 大模块与三类定性标签测试**：
   - 验证输出纪要完整包含 10 个默认章节（含独立的第 10 章“听不清、无法确认或可能识别错误的内容”）；验证每个观点均带有 `[MM:SS]` 时间戳及 `[明确陈述]` / `[判断/预测]` / `[未确认推测]` 标签。
5. **Obsidian 导出格式与目标跟进测试**：
   - 验证生成的 Markdown 包含合法 YAML Frontmatter、`> [!success]` Callouts、`mermaid` 流程图代码块以及 `- [ ] / - [x]` Tasks 待办项。
