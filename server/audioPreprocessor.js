/**
 * Milestone 2: 音频预处理与完整性门禁服务 (AudioPreprocessor & CoverageGatekeeper)
 * 对应技术方案 Stage 1：
 * 1. 调用 Mac 本地 /opt/homebrew/bin/ffprobe 提取精确到毫秒的录音总时长 (probeAudioDuration)
 * 2. 调用 /opt/homebrew/bin/ffmpeg 将任意音视频转为 16kHz 单声道 PCM WAV (normalizeTo16kMonoWav)
 * 3. 智能切片规划与静音切分 (planAudioChunks / splitAudioIntoChunks)
 * 4. 铁律 1 代码级门禁：校验所有切片是否 100% 完成整段转写，未完成时严禁进入总结阶段 (assertFullCoverageForMinutes)
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { formatTimestamp } from '../src/mockData.js';
import { resolveBinaryPath } from './localStore.js';

const execFileAsync = promisify(execFile);

export class AudioPreprocessor {
  constructor(options = {}) {
    this.ffmpegBin = options.ffmpegBin || resolveBinaryPath('ffmpeg');
    this.ffprobeBin = options.ffprobeBin || resolveBinaryPath('ffprobe');
  }

  /**
   * 辅助生成一段真实的指定时长静音/正弦波测试音频（用于本地自动化测试与自检）
   */
  async generateTestWav(outputPath, durationSeconds = 4) {
    const dir = path.dirname(outputPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    await execFileAsync(this.ffmpegBin, [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=440:duration=${durationSeconds}`,
      '-ar',
      '16000',
      '-ac',
      '1',
      outputPath
    ], { windowsHide: true, maxBuffer: 20 * 1024 * 1024 });
    return outputPath;
  }

  /**
   * 铁律 1 第一步：先通过 ffprobe 确认录音精确总时长
   */
  async probeAudioDuration(filePath) {
    if (!fs.existsSync(filePath)) {
      throw new Error(`音频文件不存在: ${filePath}`);
    }
    const { stdout } = await execFileAsync(this.ffprobeBin, [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      filePath
    ], { windowsHide: true, maxBuffer: 20 * 1024 * 1024 });
    const rawSeconds = parseFloat((stdout || '').trim());
    if (Number.isNaN(rawSeconds) || rawSeconds <= 0) {
      throw new Error(`无法解析音频时长: ${filePath}`);
    }
    const durationMs = Math.round(rawSeconds * 1000);
    const durationSeconds = Math.round(rawSeconds * 100) / 100;
    return {
      filePath,
      durationSeconds,
      durationMs,
      formatted: formatTimestamp(Math.round(durationSeconds))
    };
  }

  /**
   * 将任意输入音视频 (.mp3, .m4a, .mp4, .mov, .wav) 标准化为 16kHz 单声道 WAV
   */
  async normalizeTo16kMonoWav(inputPath, outputPath) {
    const dir = path.dirname(outputPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    await execFileAsync(this.ffmpegBin, [
      '-y',
      '-i',
      inputPath,
      '-vn',
      '-ar',
      '16000',
      '-ac',
      '1',
      '-c:a',
      'pcm_s16le',
      outputPath
    ], { windowsHide: true, maxBuffer: 20 * 1024 * 1024 });
    const info = await this.probeAudioDuration(outputPath);
    return {
      outputPath,
      ...info
    };
  }

  /**
   * 为长语音规划无遗漏的时间切片，确保首尾相接 100% 覆盖 [0, totalDurationSeconds]
   */
  planAudioChunks(totalDurationSeconds, maxChunkSeconds = 600) {
    if (totalDurationSeconds <= 0) {
      throw new Error('录音总时长必须大于 0');
    }
    const chunks = [];
    let cursor = 0;
    let index = 0;
    while (cursor < totalDurationSeconds) {
      const end = Math.min(totalDurationSeconds, Number((cursor + maxChunkSeconds).toFixed(3)));
      const duration = Number((end - cursor).toFixed(3));
      chunks.push({
        index,
        startSeconds: cursor,
        endSeconds: end,
        durationSeconds: duration,
        status: 'PENDING'
      });
      cursor = end;
      index += 1;
    }
    return chunks;
  }

  /**
   * 使用 ffmpeg 实际物理切分音频文件，返回包含每个切片物理路径和精确偏移量的清单
   */
  async splitAudioIntoChunks(inputPath, outputDir, maxChunkSeconds = 600) {
    const probe = await this.probeAudioDuration(inputPath);
    const plan = this.planAudioChunks(probe.durationSeconds, maxChunkSeconds);
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    const results = [];
    for (const item of plan) {
      const chunkPath = path.join(outputDir, `chunk_${String(item.index).padStart(3, '0')}.wav`);
      await execFileAsync(this.ffmpegBin, [
        '-y',
        '-i',
        inputPath,
        '-ss',
        String(item.startSeconds),
        '-t',
        String(item.durationSeconds),
        '-ar',
        '16000',
        '-ac',
        '1',
        '-c:a',
        'pcm_s16le',
        chunkPath
      ], { windowsHide: true, maxBuffer: 20 * 1024 * 1024 });
      results.push({
        ...item,
        chunkPath
      });
    }
    return {
      totalDurationSeconds: probe.durationSeconds,
      chunks: results
    };
  }
}

/**
 * 铁律 1 代码级门禁 (CoverageGatekeeper)：
 * 校验所有音频切片是否 100% 完成转写。若只转写了开头或局部片段，直接抛出异常阻止生成纪要。
 */
export function verifyChunksFullCoverage(totalDurationSeconds, chunks = []) {
  if (!totalDurationSeconds || totalDurationSeconds <= 0) {
    return {
      isComplete: false,
      coveragePercent: 0,
      transcribedSeconds: 0,
      totalDurationSeconds: 0,
      reason: '尚未确认录音总时长'
    };
  }

  if (!Array.isArray(chunks) || chunks.length === 0) {
    return {
      isComplete: false,
      coveragePercent: 0,
      transcribedSeconds: 0,
      totalDurationSeconds,
      reason: '尚未生成或完成任何转写切片'
    };
  }

  const completedChunks = chunks.filter((c) => c.status === 'COMPLETED');
  const transcribedSeconds = completedChunks.reduce(
    (acc, c) => acc + Math.max(0, (c.endSeconds ?? 0) - (c.startSeconds ?? 0)),
    0
  );

  const ratio = Math.min(1, transcribedSeconds / totalDurationSeconds);
  const coveragePercent = Math.round(ratio * 100);
  const allCompleted =
    completedChunks.length === chunks.length && ratio >= 0.99;

  return {
    isComplete: allCompleted,
    coveragePercent: allCompleted ? 100 : coveragePercent,
    transcribedSeconds: Number(transcribedSeconds.toFixed(2)),
    totalDurationSeconds,
    pendingChunkIndices: chunks.filter((c) => c.status !== 'COMPLETED').map((c) => c.index),
    reason: allCompleted
      ? `已完成 100% 整段录音转写 (${formatTimestamp(Math.round(totalDurationSeconds))})`
      : `完整性门禁拦截：当前仅完成 ${coveragePercent}% (${formatTimestamp(Math.round(transcribedSeconds))} / ${formatTimestamp(Math.round(totalDurationSeconds))})，严禁仅根据开头或局部片段生成总结`
  };
}

export function assertFullCoverageForMinutes(totalDurationSeconds, chunks) {
  const check = verifyChunksFullCoverage(totalDurationSeconds, chunks);
  if (!check.isComplete) {
    const err = new Error(check.reason);
    err.code = 'INCOMPLETE_TRANSCRIPTION_GUARD';
    err.details = check;
    throw err;
  }
  return check;
}
