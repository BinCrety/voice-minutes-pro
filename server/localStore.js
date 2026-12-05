/**
 * Milestone 1: 本地持久化存储与配置管理 (LocalStore)
 * 负责管理：
 * 1. 全局配置（本地/云端 ASR 引擎、LLM API Key & BaseURL、本地 Obsidian Vault 路径与子目录）
 * 2. 会议会话列表的增删改查与 JSON 落盘持久化
 * 3. 防丢长录音的分块实时追加落盘 (appendRecordingChunk)
 */

import fs from 'node:fs';
import path from 'node:path';
import { MOCK_SESSIONS } from '../src/mockData.js';

const DEMO_IDS = new Set(MOCK_SESSIONS.map((s) => s.id));

export function resolveBinaryPath(baseName) {
  const exeName = process.platform === 'win32' && !baseName.endsWith('.exe')
    ? `${baseName}.exe`
    : baseName;

  const bundledDir = process.env.BUNDLED_BIN_DIR;
  if (bundledDir) {
    const candidate = path.join(bundledDir, exeName);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  if (process.platform === 'darwin') {
    for (const dir of ['/opt/homebrew/bin', '/usr/local/bin']) {
      const candidate = path.join(dir, baseName);
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
    return `/opt/homebrew/bin/${baseName}`;
  }

  if (process.platform === 'win32') {
    const sys32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', exeName);
    if (fs.existsSync(sys32)) {
      return sys32;
    }
    return exeName;
  }

  return baseName;
}

export const DEFAULT_CONFIG = {
  asrEngineMode: 'local', // 'local' (Mac mini M2 whisper-cli / FunASR) | 'cloud' (OpenAI Whisper 兼容)
  localWhisperBin: resolveBinaryPath('whisper-cli'),
  localWhisperModelPath: '',
  ffmpegBin: resolveBinaryPath('ffmpeg'),
  ffprobeBin: resolveBinaryPath('ffprobe'),
  cloudAsrBaseUrl: 'https://api.openai.com/v1',
  cloudAsrApiKey: '',
  cloudAsrModel: 'whisper-1',
  llmBaseUrl: 'https://api.deepseek.com/v1',
  llmApiKey: '',
  llmModel: 'deepseek-chat',
  googleGeminiApiKey: '',
  googleGeminiModel: 'gemini-2.5-pro',
  obsidianVaultPath: '',
  obsidianFolder: '01-Meetings',
  obsidianUseWikiLinks: true
};

function healBundledBinaries(config) {
  const bundledDir = process.env.BUNDLED_BIN_DIR;
  if (!bundledDir) return config;

  const next = { ...config };
  const mappings = [
    { key: 'ffmpegBin', bin: 'ffmpeg', legacy: '/opt/homebrew/bin/ffmpeg' },
    { key: 'ffprobeBin', bin: 'ffprobe', legacy: '/opt/homebrew/bin/ffprobe' },
    { key: 'localWhisperBin', bin: 'whisper-cli', legacy: '/opt/homebrew/bin/whisper-cli' }
  ];
  for (const { key, bin, legacy } of mappings) {
    const exeName = process.platform === 'win32' ? `${bin}.exe` : bin;
    const bundledPath = path.join(bundledDir, exeName);
    if (fs.existsSync(bundledPath)) {
      if (!next[key] || !fs.existsSync(next[key]) || next[key] === legacy || next[key] === exeName) {
        next[key] = bundledPath;
      }
    }
  }
  return next;
}

export class LocalStore {
  constructor(baseDir) {
    this.baseDir = baseDir || path.resolve(process.cwd(), 'data');
    this.configPath = path.join(this.baseDir, 'config.json');
    this.sessionsDir = path.join(this.baseDir, 'sessions');
    this.recordingsDir = path.join(this.baseDir, 'recordings');
    this.chunksDir = path.join(this.baseDir, 'chunks');
    this._ensureDirs();
  }

  _ensureDirs() {
    for (const dir of [this.baseDir, this.sessionsDir, this.recordingsDir, this.chunksDir]) {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }
  }

  getConfig() {
    const runtimeDefaults = healBundledBinaries(DEFAULT_CONFIG);
    if (!fs.existsSync(this.configPath)) {
      this.saveConfig(runtimeDefaults);
      return { ...runtimeDefaults };
    }
    try {
      const raw = fs.readFileSync(this.configPath, 'utf-8');
      return healBundledBinaries({ ...runtimeDefaults, ...JSON.parse(raw) });
    } catch {
      return { ...runtimeDefaults };
    }
  }

  saveConfig(partialConfig) {
    const current = fs.existsSync(this.configPath)
      ? (() => {
          try {
            return JSON.parse(fs.readFileSync(this.configPath, 'utf-8'));
          } catch {
            return {};
          }
        })()
      : {};
    const merged = healBundledBinaries({ ...DEFAULT_CONFIG, ...current, ...partialConfig });
    fs.writeFileSync(this.configPath, JSON.stringify(merged, null, 2), 'utf-8');
    return merged;
  }

  listSessions() {
    this._ensureDirs();
    const files = fs.readdirSync(this.sessionsDir).filter((f) => f.endsWith('.json'));
    if (files.length === 0) {
      // 首次启动自动种子化预置示例会议，并显式标为 isDemo: true
      const seeded = [];
      for (const demo of MOCK_SESSIONS) {
        const marked = { ...JSON.parse(JSON.stringify(demo)), isDemo: true };
        this.saveSession(marked);
        seeded.push(marked);
      }
      return seeded;
    }

    const sessions = [];
    for (const file of files) {
      try {
        const raw = fs.readFileSync(path.join(this.sessionsDir, file), 'utf-8');
        const parsed = JSON.parse(raw);
        sessions.push({
          ...parsed,
          isDemo: parsed.isDemo ?? DEMO_IDS.has(parsed.id)
        });
      } catch {
        // ignore corrupted file
      }
    }
    return sessions.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }

  getSession(sessionId) {
    const filePath = path.join(this.sessionsDir, `${sessionId}.json`);
    if (!fs.existsSync(filePath)) {
      const all = this.listSessions();
      return all.find((s) => s.id === sessionId) || null;
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return {
      ...parsed,
      isDemo: parsed.isDemo ?? DEMO_IDS.has(parsed.id)
    };
  }

  saveSession(session) {
    if (!session || !session.id) {
      throw new Error('Session must have an id');
    }
    const filePath = path.join(this.sessionsDir, `${session.id}.json`);
    fs.writeFileSync(filePath, JSON.stringify(session, null, 2), 'utf-8');
    return session;
  }

  deleteSession(sessionId) {
    const filePath = path.join(this.sessionsDir, `${sessionId}.json`);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      return true;
    }
    return false;
  }

  /**
   * 防丢长录音：将麦克风实时录制的音频分块追加落盘，哪怕软件意外退出也不丢录音
   */
  appendRecordingChunk(sessionId, bufferChunk, ext = 'webm') {
    const safeId = sessionId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const filePath = path.join(this.recordingsDir, `${safeId}.${ext}`);
    fs.appendFileSync(filePath, bufferChunk);
    const stats = fs.statSync(filePath);
    return {
      filePath,
      totalBytes: stats.size
    };
  }
}
