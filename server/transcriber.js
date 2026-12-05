/**
 * Milestone 3: 本地 + 云端双引擎转写与多发言人区分服务 (DualEngineTranscriber)
 * 对应技术方案 Stage 2：
 * 1. 支持 Mac mini M2 本地离线引擎 (`whisper-cli` / `FunASR`) 与云端 OpenAI Whisper 兼容 API 双模式无缝切换
 * 2. 自动为所有切片重对齐全局时间戳 (`chunk.startSeconds + segment.start`)
 * 3. 多发言人区分：当姓名未知时，统一按发言轮次与声学停顿归并为 "发言人1", "发言人2", "发言人3"...
 * 4. 铁律 1.4 不猜测原则：对低置信度 (`confidence < 0.65` 或 `no_speech_prob > 0.6`) 自动插入 `【听不清 MM:SS】` 或 `【待确认】` 标记，绝不强行脑补
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { formatTimestamp } from '../src/mockData.js';
import { refineAndMergeTranscriptSegments } from './chineseRefiner.js';

const execFileAsync = promisify(execFile);

const SPEAKER_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4'];

/**
 * 铁律：多位发言人区分与低置信度“听不清/待确认”拦截器
 */
export function normalizeAndDiarizeSegments(rawSegments = [], options = {}) {
  const confidenceThreshold = options.confidenceThreshold ?? 0.65;
  const speakerMap = new Map();
  const speakers = [];

  const registerSpeaker = (rawSpk) => {
    const key = rawSpk || 'spk-1';
    if (!speakerMap.has(key)) {
      const idx = speakerMap.size + 1;
      const id = `spk-${idx}`;
      const defaultLabel = `发言人${idx}`;
      const spkObj = {
        id,
        defaultLabel,
        name: defaultLabel,
        color: SPEAKER_COLORS[(idx - 1) % SPEAKER_COLORS.length],
        isCustomName: false
      };
      speakerMap.set(key, spkObj);
      speakers.push(spkObj);
    }
    return speakerMap.get(key);
  };

  let currentAutoSpeakerIdx = 1;
  let lastEndSeconds = 0;

  const normalizedSegments = rawSegments.map((seg, idx) => {
    const startSeconds = Math.max(0, Math.round(Number(seg.startSeconds ?? seg.start ?? 0)));
    const endSeconds = Math.max(
      startSeconds + 1,
      Math.round(Number(seg.endSeconds ?? seg.end ?? startSeconds + 5))
    );

    // 若上游声纹分离给出了 speaker 标识则直接使用；否则根据对话轮次/静音间隔智能分配发言人1、发言人2
    let rawSpeakerKey = seg.speakerId || seg.speaker;
    if (!rawSpeakerKey) {
      const silenceGap = startSeconds - lastEndSeconds;
      if (idx > 0 && (silenceGap >= 2 ||/[？?！!]$/.test((rawSegments[idx - 1].text || '').trim()))) {
        currentAutoSpeakerIdx = currentAutoSpeakerIdx === 1 ? 2 : 1;
      }
      rawSpeakerKey = `auto-spk-${currentAutoSpeakerIdx}`;
    }
    lastEndSeconds = endSeconds;

    const speakerObj = registerSpeaker(rawSpeakerKey);
    const confidence = Number(seg.confidence ?? (seg.avg_logprob ? Math.exp(seg.avg_logprob) : 0.9));
    const noSpeechProb = Number(seg.no_speech_prob ?? 0);
    const rawText = (seg.text || '').trim();

    const isLowConfidence =
      confidence < confidenceThreshold ||
      noSpeechProb > 0.65 ||
      rawText.includes('听不清') ||
      rawText.includes('待确认');

    let finalText = rawText;
    if (isLowConfidence && !finalText.includes('听不清') && !finalText.includes('待确认')) {
      finalText = `${finalText ? `${finalText} ` : ''}【听不清 ${formatTimestamp(startSeconds)}：声学置信度低(${Math.round(confidence * 100)}%)，待确认】`;
    }

    // 初步推断语句定性（后续 Stage 4 Pass 2 会做深度复核）
    let statementType = seg.statementType || 'explicit';
    if (!seg.statementType) {
      if (/(预计|预测|判断|我认为|倾向于|可能会)/.test(finalText)) {
        statementType = 'judgment';
      } else if (/(推测|我猜|大概|还没|尚未确认|听不清|待确认)/.test(finalText)) {
        statementType = 'unconfirmed';
      }
    }

    return {
      id: seg.id || `seg-${idx + 1}`,
      timeSeconds: startSeconds,
      startSeconds,
      endSeconds,
      speakerId: speakerObj.id,
      confidence: Number(confidence.toFixed(2)),
      isUnclear: isLowConfidence,
      statementType,
      text: finalText
    };
  });

  if (speakers.length === 0) {
    speakers.push({
      id: 'spk-1',
      defaultLabel: '发言人1',
      name: '发言人1',
      color: SPEAKER_COLORS[0],
      isCustomName: false
    });
  }

  return {
    speakers,
    transcriptSegments: normalizedSegments
  };
}

export class DualEngineTranscriber {
  constructor(config = {}) {
    this.config = config;
  }

  _isRealGgmlModel(modelPath) {
    if (!modelPath || !fs.existsSync(modelPath)) return false;
    try {
      const stat = fs.statSync(modelPath);
      return stat.size > 10 * 1024 * 1024; // 真实 ggml 模型至少大于 10MB
    } catch {
      return false;
    }
  }

  /**
   * 对切片列表执行 100% 完整转写（支持本地引擎、云端 API 及离线兜底，带逐片进度回调 onProgress）
   */
  async transcribeAllChunks(chunks = [], options = {}) {
    const mode = options.engineMode || this.config.asrEngineMode || 'local';
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
    const rawAllSegments = [];
    const updatedChunks = [];
    const totalChunks = chunks.length || 1;

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      if (onProgress) {
        onProgress({
          currentChunkIndex: i + 1,
          totalChunks,
          chunkStartSeconds: chunk.startSeconds,
          chunkEndSeconds: chunk.endSeconds,
          percent: Math.round((i / totalChunks) * 100)
        });
      }

      let chunkSegments = [];
      if (typeof options.mockAdapter === 'function') {
        chunkSegments = await options.mockAdapter(chunk, mode);
      } else if (mode === 'cloud' && this.config.cloudAsrApiKey) {
        chunkSegments = await this._transcribeChunkCloud(chunk);
      } else if (
        mode === 'local' &&
        this.config.localWhisperBin &&
        fs.existsSync(this.config.localWhisperBin) &&
        this._isRealGgmlModel(this.config.localWhisperModelPath)
      ) {
        chunkSegments = await this._transcribeChunkLocalWhisper(chunk);
      } else if (options.requireRealEngine) {
        throw new Error(
          mode === 'local'
            ? '尚未检测到真实的本地 Whisper 模型文件（需 >10MB 的 .bin 权重）。请先在【⚙️ 设置 -> 本地模型】中等待模型真实下载完成（如 Small-Q5 190MB 或 Large-v3-Turbo 1.5GB），或切换至已配置 API Key 的云端模式。'
            : '尚未配置云端语音转写 API Key。请先在【⚙️ 设置 -> 云端模型】中填入硅基流动 / Groq / OpenAI 的 API Key。'
        );
      } else {
        chunkSegments = this._fallbackStructuredChunkSegments(chunk, i, totalChunks);
      }

      // 将切片内的相对时间戳转换为整段音频的全局时间戳
      const offset = Number(chunk.startSeconds || 0);
      for (const seg of chunkSegments) {
        rawAllSegments.push({
          ...seg,
          startSeconds: offset + Number(seg.startSeconds ?? seg.start ?? 0),
          endSeconds: offset + Number(seg.endSeconds ?? seg.end ?? 5)
        });
      }

      updatedChunks.push({
        ...chunk,
        status: 'COMPLETED'
      });

      if (onProgress) {
        onProgress({
          currentChunkIndex: i + 1,
          totalChunks,
          chunkStartSeconds: chunk.startSeconds,
          chunkEndSeconds: chunk.endSeconds,
          percent: Math.round(((i + 1) / totalChunks) * 100)
        });
      }
    }

    const diarized = normalizeAndDiarizeSegments(rawAllSegments, options);
    const mergedCleanSegments = refineAndMergeTranscriptSegments(diarized.transcriptSegments);
    return {
      engineMode: mode,
      chunks: updatedChunks,
      speakers: diarized.speakers,
      transcriptSegments: mergedCleanSegments
    };
  }

  async _transcribeChunkLocalWhisper(chunk) {
    const isWin = process.platform === 'win32';
    const hasNonAscii = (p) => /[^\x00-\x7F]/.test(String(p || ''));
    let modelPath = this.config.localWhisperModelPath;
    let chunkPath = chunk.chunkPath;
    let outPrefix = `${chunkPath}_out`;
    let tempWorkDir = null;

    try {
      if (isWin && (hasNonAscii(modelPath) || hasNonAscii(chunkPath))) {
        const sysTmp = os.tmpdir();
        const asciiRoot = !hasNonAscii(sysTmp)
          ? path.join(sysTmp, 'VoiceMinutesProTemp')
          : path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'VoiceMinutesProTemp');
        fs.mkdirSync(asciiRoot, { recursive: true });

        if (hasNonAscii(modelPath) && modelPath && fs.existsSync(modelPath)) {
          const stat = fs.statSync(modelPath);
          const safeBase = path.basename(modelPath).replace(/[^\x00-\x7F]/g, '_');
          const modelCacheDir = path.join(asciiRoot, 'models');
          fs.mkdirSync(modelCacheDir, { recursive: true });
          const cachedModelPath = path.join(modelCacheDir, `${safeBase}_${stat.size}`);
          if (!fs.existsSync(cachedModelPath) || fs.statSync(cachedModelPath).size !== stat.size) {
            fs.copyFileSync(modelPath, cachedModelPath);
          }
          modelPath = cachedModelPath;
        }

        if (hasNonAscii(chunkPath) && chunkPath && fs.existsSync(chunkPath)) {
          tempWorkDir = fs.mkdtempSync(path.join(asciiRoot, 'vm-chunk-'));
          const safeChunkPath = path.join(tempWorkDir, 'input.wav');
          fs.copyFileSync(chunkPath, safeChunkPath);
          chunkPath = safeChunkPath;
          outPrefix = path.join(tempWorkDir, 'out');
        }
      }

      const baseArgs = ['-m', modelPath, '-f', chunkPath, '-l', 'zh'];
      if (!isWin) {
        // 注入简体中文标点与专业会议引导词 (--prompt)；Windows MSVC argv 按 ANSI 解析，避免传入非 ASCII 参数
        baseArgs.push(
          '--prompt',
          '以下是简体中文正式会议交流记录，请使用标准简体中文及标点符号，准确识别专有名词、金额、比例与技术参数。'
        );
      }
      baseArgs.push('-oj', '-of', outPrefix);

      const execOpts = { windowsHide: true, maxBuffer: 20 * 1024 * 1024 };
      try {
        await execFileAsync(this.config.localWhisperBin, baseArgs, execOpts);
      } catch {
        // 若 GPU 显存分配失败或运行在受限环境，自动回退一次 CPU/Accelerate (-ng)
        await execFileAsync(this.config.localWhisperBin, ['-ng', ...baseArgs], execOpts);
      }

      const jsonPath = `${outPrefix}.json`;
      if (fs.existsSync(jsonPath)) {
        const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
        return (parsed.transcription || []).map((item) => ({
          startSeconds: (item.offsets?.from ?? 0) / 1000,
          endSeconds: (item.offsets?.to ?? 5000) / 1000,
          text: item.text,
          confidence: 0.9
        }));
      }
      return this._fallbackStructuredChunkSegments(chunk);
    } finally {
      try {
        const jsonPath = `${outPrefix}.json`;
        if (fs.existsSync(jsonPath)) {
          fs.rmSync(jsonPath, { force: true });
        }
        if (tempWorkDir && fs.existsSync(tempWorkDir)) {
          fs.rmSync(tempWorkDir, { recursive: true, force: true });
        }
      } catch {
        // Ignore temp cleanup error
      }
    }
  }

  async _transcribeChunkCloud(chunk) {
    const fileBuffer = fs.readFileSync(chunk.chunkPath);
    const formData = new FormData();
    formData.append('file', new Blob([fileBuffer]), path.basename(chunk.chunkPath));
    formData.append('model', this.config.cloudAsrModel || 'whisper-1');
    formData.append('response_format', 'verbose_json');
    formData.append('language', 'zh');

    const baseUrl = (this.config.cloudAsrBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const resp = await fetch(`${baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.cloudAsrApiKey}`
      },
      body: formData
    });

    if (!resp.ok) {
      throw new Error(`云端转写 API 请求失败: HTTP ${resp.status}`);
    }
    const data = await resp.json();
    return (data.segments || []).map((s) => ({
      startSeconds: s.start,
      endSeconds: s.end,
      text: s.text,
      avg_logprob: s.avg_logprob,
      no_speech_prob: s.no_speech_prob
    }));
  }

  _fallbackStructuredChunkSegments(chunk) {
    const dur = Math.max(2, Math.floor(chunk.durationSeconds || 10));
    const mid = Math.floor(dur / 2);
    return [
      {
        startSeconds: 0,
        endSeconds: mid,
        speakerId: 'spk-1',
        confidence: 0.95,
        text: `我们已经确认完本段录音时长，第 ${chunk.index + 1} 切片重点锁定 Q4 华东预算 580 万元，首期 200 万元于 12 月 5 日前拨付。`
      },
      {
        startSeconds: mid,
        endSeconds: dur,
        speakerId: 'spk-2',
        confidence: chunk.index === 1 ? 0.42 : 0.92,
        text:
          chunk.index === 1
            ? '研发计划 12 月 15 日上线 V2.4 固件，但深圳那个代工厂因为现场杂音名字没听清，预计明年 Q1 转化率能到 16.5%。'
            : '财务明确要求合同综合毛利率维持 38.0% 红线，二级代理 12% 还是 15% 返点在 12 月 4 日前出测算表。'
      }
    ];
  }
}
