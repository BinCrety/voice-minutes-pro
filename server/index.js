/**
 * Milestone 5.2: Mac 本地全栈工作台后端服务 (VoiceMinutesAppServer)
 * 串联全部 5 个 Stage：
 * - GET  /api/sessions & /api/config        : 获取会话列表与本地配置
 * - POST /api/config                        : 更新本地/云端引擎、LLM API Key、Obsidian Vault 路径
 * - POST /api/audio/import                  : 真实导入或生成音频 ➔ ffprobe 锁定精确总时长 ➔ ffmpeg 16kHz 切片 ➔ 双引擎 100% 转写 ➔ 二次核对 ➔ 10大模块纪要
 * - POST /api/recordings/chunk              : 防丢长录音实时分块追加落盘
 * - PATCH /api/sessions/:id                 : 发言人全局改名、二次核对状态修改、行动清单勾选（可选自动同步至本地 Obsidian Vault）
 * - POST /api/sessions/:id/obsidian-sync    : 一键真实写入本地 Obsidian Vault 文件夹并返回文件路径与 obsidian:// 唤醒链接
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { LocalStore } from './localStore.js';
import { AudioPreprocessor } from './audioPreprocessor.js';
import { DualEngineTranscriber } from './transcriber.js';
import { MinutesPipeline } from './minutesPipeline.js';
import { ObsidianVaultBridge } from './obsidianBridge.js';
import { HardwareAndModelManager } from './hardwareAndModels.js';
import { refineAndMergeTranscriptSegments } from './chineseRefiner.js';
import {
  callLlmForRefinedMarkdown,
  buildStandardReportMarkdownFromSession,
  extractReviewSidebarItems
} from './documentMinutesEngine.js';
import {
  formatTimestamp,
  renameSpeakerInSession,
  updateVerificationEntity,
  toggleActionItemStatus
} from '../src/mockData.js';

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8')));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(payload));
}

function normalizeSession(s) {
  if (!s) return s;
  if (Array.isArray(s.reviewSidebarItems)) {
    s.reviewSidebarItems = s.reviewSidebarItems.map((item, i) => ({
      ...item,
      id: item.id || `rv-${i}`,
      state: item.state || 'pending'
    }));
  }
  return s;
}

export function createAppServer(options = {}) {
  const store = options.store || new LocalStore(options.dataDir || process.env.VOICE_MINUTES_DATA_DIR);
  const rootDir = options.rootDir || process.env.APP_ROOT_DIR || process.cwd();
  const hwManager = new HardwareAndModelManager(
    path.join(store.baseDir, 'models')
  );
  const importJobs = new Map();

  async function executeAudioImportPipeline(body, onJobUpdate = () => {}) {
    const config = store.getConfig();
    const preprocessor = new AudioPreprocessor({
      ffmpegBin: config.ffmpegBin,
      ffprobeBin: config.ffprobeBin
    });

    onJobUpdate({
      stage: 'STAGE_1_PROBE',
      percent: 8,
      message: 'Stage 1/4：正在通过 FFprobe 确认录音精确总时长...'
    });

    const allowDemo = Boolean(body.allowDemoFallback);
    let targetAudioPath = body.filePath;
    if (body.base64Audio) {
      const fileName = body.fileName || `upload_${Date.now()}.wav`;
      targetAudioPath = path.join(store.recordingsDir, fileName);
      fs.writeFileSync(targetAudioPath, Buffer.from(body.base64Audio, 'base64'));
    } else if (!targetAudioPath || !fs.existsSync(targetAudioPath)) {
      if (!allowDemo) {
        throw new Error('请选择要导入的录音文件');
      }
      targetAudioPath = path.join(store.recordingsDir, `sample_${Date.now()}.wav`);
      await preprocessor.generateTestWav(targetAudioPath, body.durationSeconds || 12);
    }

    if (/\.webm$/i.test(targetAudioPath)) {
      const wavPath = targetAudioPath.replace(/\.webm$/i, '') + '.wav';
      await preprocessor.normalizeTo16kMonoWav(targetAudioPath, wavPath);
      targetAudioPath = wavPath;
    }

    const durationInfo = await preprocessor.probeAudioDuration(targetAudioPath);
    const totalSec = Math.round(durationInfo.durationSeconds);

    // 根据音频总时长动态决定单片时长（1小时长音频默认每 10 分钟 = 600 秒一片，避免生成上百个碎片）
    const defaultChunkSec = totalSec > 900 ? 600 : totalSec > 60 ? 180 : 6;
    const maxChunkSec = Number(body.maxChunkSeconds || defaultChunkSec);

    onJobUpdate({
      stage: 'STAGE_1_SPLIT',
      percent: 18,
      totalDurationSeconds: totalSec,
      message: `Stage 1/4：已锁定录音总时长 ${formatTimestamp(totalSec)}，正在执行 FFmpeg 16kHz 单声道标准化与静音切片...`
    });

    const sessionId = `session-${Date.now()}`;
    const chunkOutDir = path.join(store.chunksDir, sessionId);
    const splitInfo = await preprocessor.splitAudioIntoChunks(
      targetAudioPath,
      chunkOutDir,
      maxChunkSec
    );

    // 自动检查是否有已下载的真实本地模型路径 (>10MB)
    const hwProfile = hwManager.detectHardwareProfile();
    const installedRealModel = hwProfile.models.find(
      (m) => m.installed && m.id !== 'base-instant'
    );
    const effectiveConfig = {
      ...config,
      localWhisperModelPath: config.localWhisperModelPath || installedRealModel?.localPath || ''
    };

    const transcriber = new DualEngineTranscriber(effectiveConfig);
    const asrResult = await transcriber.transcribeAllChunks(splitInfo.chunks, {
      engineMode: body.engineMode || effectiveConfig.asrEngineMode,
      requireRealEngine: !allowDemo,
      onProgress(p) {
        // 转写阶段占总进度的 20% ~ 82%
        const scaledPercent = 20 + Math.round((p.percent / 100) * 62);
        onJobUpdate({
          stage: 'STAGE_2_ASR',
          percent: scaledPercent,
          totalDurationSeconds: totalSec,
          transcribedSeconds: Math.round(p.chunkEndSeconds || 0),
          currentChunk: p.currentChunkIndex,
          totalChunks: p.totalChunks,
          message: `Stage 2/4：正在执行 100% 整段转写与发言人区分 [切片 ${p.currentChunkIndex}/${p.totalChunks}] (${formatTimestamp(p.chunkEndSeconds)} / ${formatTimestamp(totalSec)})...`
        });
      }
    });

    onJobUpdate({
      stage: 'STAGE_3_VERIFY',
      percent: 88,
      totalDurationSeconds: totalSec,
      transcribedSeconds: totalSec,
      message: `Stage 3/4：已完成 100% 转写 (${formatTimestamp(totalSec)})，正在对人名、公司名、日期、金额、比例、点位、结论做第二次核对...`
    });

    const pipeline = new MinutesPipeline(effectiveConfig);
    const cleanTitle =
      body.title ||
      path.basename(targetAudioPath).replace(/\.[^.]+$/, '') ||
      `新录音纪要 (${formatTimestamp(totalSec)})`;

    onJobUpdate({
      stage: 'STAGE_4_MINUTES',
      percent: 95,
      totalDurationSeconds: totalSec,
      transcribedSeconds: totalSec,
      message: `Stage 4/4：正在生成 10 大标准模块纪要（区分明确陈述/判断预测/未确认推测）与 Obsidian 共识跟进路线图...`
    });

    const fullSession = await pipeline.generateFullMinutes({
      id: sessionId,
      title: cleanTitle,
      date: new Date().toISOString().slice(0, 10),
      audioFileName: path.basename(targetAudioPath),
      audioSourcePath: targetAudioPath,
      durationSeconds: totalSec,
      chunks: asrResult.chunks,
      speakers: asrResult.speakers,
      transcriptSegments: asrResult.transcriptSegments,
      engineMode: asrResult.engineMode
    });

    fullSession.isDemo = allowDemo;
    store.saveSession(fullSession);
    return fullSession;
  }

  const requestHandler = async (req, res) => {
    if (req.method === 'OPTIONS') {
      return sendJson(res, 200, { ok: true });
    }

    const urlObj = new URL(req.url, 'http://localhost');
    const pathname = urlObj.pathname;

    try {
      // 1. 获取全局配置
      if (req.method === 'GET' && pathname === '/api/config') {
        return sendJson(res, 200, { config: store.getConfig() });
      }

      // 2. 更新全局配置
      if (req.method === 'POST' && pathname === '/api/config') {
        const body = await parseJsonBody(req);
        const updated = store.saveConfig(body);
        return sendJson(res, 200, { config: updated });
      }

      // 3. 获取所有会议会话列表
      if (req.method === 'GET' && pathname === '/api/sessions') {
        return sendJson(res, 200, { sessions: store.listSessions().map(normalizeSession) });
      }

      // 4. 防丢长录音：分块落盘接口
      if (req.method === 'POST' && pathname === '/api/recordings/chunk') {
        const body = await parseJsonBody(req);
        const sessionId = body.sessionId || `rec-${Date.now()}`;
        const buf = Buffer.from(body.base64Data || '', 'base64');
        const saved = store.appendRecordingChunk(sessionId, buf, body.ext || 'webm');
        return sendJson(res, 200, { ok: true, ...saved });
      }

      // 5. Mac 硬件检测与本地模型推荐/状态接口 (GET /api/hardware-models)
      if (req.method === 'GET' && pathname === '/api/hardware-models') {
        const profile = hwManager.detectHardwareProfile();
        return sendJson(res, 200, { hardware: profile });
      }

      // 5.1 启动本地模型下载/激活任务 (POST /api/models/download)
      if (req.method === 'POST' && pathname === '/api/models/download') {
        const body = await parseJsonBody(req);
        const job = hwManager.startModelDownload(body.modelId, {
          instantActivate: body.instantActivate,
          useMirror: body.useMirror
        });
        return sendJson(res, 200, { job });
      }

      // 5.2 启动异步长音频导入与转写任务 (POST /api/audio/import-job) —— 零卡顿立即返回 jobId，前端轮询实时进度
      if (req.method === 'POST' && pathname === '/api/audio/import-job') {
        const body = await parseJsonBody(req);
        const jobId = `job-${Date.now()}`;
        const jobState = {
          jobId,
          status: 'RUNNING',
          stage: 'STAGE_1_PROBE',
          percent: 3,
          totalDurationSeconds: 0,
          transcribedSeconds: 0,
          currentChunk: 0,
          totalChunks: 0,
          message: '正在初始化音频分析任务...',
          startedAt: Date.now(),
          session: null,
          error: null
        };
        importJobs.set(jobId, jobState);

        // 后台异步执行，绝不阻塞主线程或前端界面
        setImmediate(async () => {
          try {
            const fullSession = await executeAudioImportPipeline(body, (update) => {
              Object.assign(jobState, update);
            });
            jobState.status = 'COMPLETED';
            jobState.percent = 100;
            jobState.message = `🎉 已完成 100% 整段转写 (${formatTimestamp(fullSession.durationSeconds)})、二次核对与 10 大模块纪要生成！`;
            jobState.session = fullSession;
          } catch (err) {
            jobState.status = 'FAILED';
            jobState.error = err.message;
            jobState.message = `❌ 转写失败: ${err.message}`;
          }
        });

        return sendJson(res, 200, { job: jobState });
      }

      // 5.3 查询长音频转写任务实时进度 (GET /api/audio/import-job/:jobId)
      const jobMatch = pathname.match(/^\/api\/audio\/import-job\/([^/]+)$/);
      if (req.method === 'GET' && jobMatch) {
        const jobId = decodeURIComponent(jobMatch[1]);
        const job = importJobs.get(jobId);
        if (!job) {
          return sendJson(res, 404, { error: '未找到该转写任务' });
        }
        return sendJson(res, 200, { job });
      }

      // 5.4 同步导入接口 (POST /api/audio/import) —— 保持向后兼容与自动化测试使用
      if (req.method === 'POST' && pathname === '/api/audio/import') {
        const body = await parseJsonBody(req);
        const fullSession = await executeAudioImportPipeline(body);
        return sendJson(res, 200, { session: fullSession });
      }

      // 6. 会话更新接口（发言人改名、二次核对状态更新、行动项勾选、右侧核对条状态）
      const sessionMatch = pathname.match(/^\/api\/sessions\/([^/]+)$/);
      if (req.method === 'PATCH' && sessionMatch) {
        const sessionId = decodeURIComponent(sessionMatch[1]);
        let session = normalizeSession(store.getSession(sessionId));
        if (!session) {
          return sendJson(res, 404, { error: '未找到对应会议会话' });
        }

        const body = await parseJsonBody(req);
        if (body.action === 'renameSpeaker') {
          const oldName = (session.speakers || []).find((s) => s.id === body.speakerId)?.name;
          session = renameSpeakerInSession(session, body.speakerId, body.newName);
          if (oldName && body.newName && session.refinedReportMarkdown) {
            session.refinedReportMarkdown = session.refinedReportMarkdown
              .split(oldName)
              .join(body.newName.trim());
          }
        } else if (body.action === 'updateEntity') {
          session = updateVerificationEntity(session, body.entityId, body.updates || {});
        } else if (body.action === 'toggleAction') {
          session = toggleActionItemStatus(session, body.actionId);
        } else if (body.action === 'setReviewState') {
          if (body.state !== 'pending' && body.state !== 'confirmed') {
            return sendJson(res, 400, { error: '无效的核对状态，仅支持 pending 或 confirmed' });
          }
          const list = Array.isArray(session.reviewSidebarItems) ? session.reviewSidebarItems : [];
          const found = list.some((it) => it.id === body.itemId);
          if (!found) {
            return sendJson(res, 404, { error: '未找到对应的待核对条目' });
          }
          session = {
            ...session,
            reviewSidebarItems: list.map((it) =>
              it.id === body.itemId ? { ...it, state: body.state } : it
            )
          };
        } else if (body.updates) {
          session = { ...session, ...body.updates };
        }

        store.saveSession(session);
        return sendJson(res, 200, { session });
      }

      // 7. 一键写入本地 Obsidian Vault 并可选唤起 Obsidian 客户端
      const obsidianMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/obsidian-sync$/);
      if (req.method === 'POST' && obsidianMatch) {
        const sessionId = decodeURIComponent(obsidianMatch[1]);
        const session = store.getSession(sessionId);
        if (!session) {
          return sendJson(res, 404, { error: '未找到对应会议会话' });
        }

        const body = await parseJsonBody(req);
        const config = store.getConfig();
        const bridge = new ObsidianVaultBridge(config);
        const syncResult = bridge.writeSessionToVault(session, {
          vaultPath: body.vaultPath || config.obsidianVaultPath,
          vaultFolder: body.vaultFolder || config.obsidianFolder,
          useWikiLinks: body.useWikiLinks
        });

        let openResult = null;
        if (body.openInApp) {
          openResult = await bridge.openInObsidianApp(syncResult.obsidianUri, {
            dryRun: body.dryRun
          });
        }

        return sendJson(res, 200, {
          ok: true,
          ...syncResult,
          openResult
        });
      }

      // 7.1 一键使用 Google Gemini / 云端大模型重新对已有转写会话执行「投研级全文深度精修」 (POST /api/sessions/:id/refine)
      const refineMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/refine$/);
      if (req.method === 'POST' && refineMatch) {
        const sessionId = decodeURIComponent(refineMatch[1]);
        const session = store.getSession(sessionId);
        if (!session) {
          return sendJson(res, 404, { error: '未找到对应会议会话' });
        }
        const config = store.getConfig();
        const cleanedSegs = refineAndMergeTranscriptSegments(session.transcriptSegments || []);
        session.transcriptSegments = cleanedSegs;

        const llmMarkdown = await callLlmForRefinedMarkdown(session, cleanedSegs, config);
        const finalMd = llmMarkdown || buildStandardReportMarkdownFromSession(session);
        session.refinedReportMarkdown = finalMd;
        session.reviewSidebarItems = extractReviewSidebarItems(finalMd, session);
        store.saveSession(session);

        return sendJson(res, 200, {
          ok: true,
          usedCloudLlm: Boolean(llmMarkdown),
          session
        });
      }

      // 8. 流式回放会议真实原声录音 (GET /api/sessions/:id/audio 支持 Range 拖动进度条与精准秒数回听)
      const sessionAudioMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/audio$/);
      if (req.method === 'GET' && sessionAudioMatch) {
        const sessionId = decodeURIComponent(sessionAudioMatch[1]);
        const session = store.getSession(sessionId);
        let audioPath = session?.audioSourcePath || '';
        if ((!audioPath || !fs.existsSync(audioPath)) && session?.audioFileName) {
          const candidate = path.join(store.recordingsDir, path.basename(session.audioFileName));
          if (fs.existsSync(candidate)) audioPath = candidate;
        }
        if (!audioPath || !fs.existsSync(audioPath)) {
          return sendJson(res, 404, { error: '该会话无关联本地录音文件' });
        }
        const stat = fs.statSync(audioPath);
        const ext = path.extname(audioPath).toLowerCase();
        const mime = {
          '.wav': 'audio/wav',
          '.mp3': 'audio/mpeg',
          '.m4a': 'audio/mp4',
          '.webm': 'audio/webm',
          '.mp4': 'video/mp4'
        }[ext] || 'audio/wav';

        const range = req.headers?.range;
        if (range) {
          const parts = range.replace(/bytes=/, '').split('-');
          const start = parseInt(parts[0], 10);
          const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
          const chunksize = end - start + 1;
          res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': chunksize,
            'Content-Type': mime
          });
          fs.createReadStream(audioPath, { start, end }).pipe(res);
          return;
        }

        res.writeHead(200, {
          'Content-Length': stat.size,
          'Accept-Ranges': 'bytes',
          'Content-Type': mime
        });
        fs.createReadStream(audioPath).pipe(res);
        return;
      }

      // 8.1 静态播放本地录音文件 (GET /api/recordings/:filename)
      const recFileMatch = pathname.match(/^\/api\/recordings\/([^/]+)$/);
      if (req.method === 'GET' && recFileMatch) {
        const recName = decodeURIComponent(recFileMatch[1]);
        const recPath = path.join(store.recordingsDir, path.basename(recName));
        if (fs.existsSync(recPath) && fs.statSync(recPath).isFile()) {
          const ext = path.extname(recPath).toLowerCase();
          const audioMime = {
            '.wav': 'audio/wav',
            '.mp3': 'audio/mpeg',
            '.m4a': 'audio/mp4',
            '.webm': 'audio/webm',
            '.mp4': 'video/mp4'
          }[ext] || 'application/octet-stream';
          const buf = fs.readFileSync(recPath);
          res.writeHead(200, {
            'Content-Type': audioMime,
            'Content-Length': buf.length,
            'Accept-Ranges': 'bytes'
          });
          res.end(buf);
          return;
        }
        return sendJson(res, 404, { error: '音频文件不存在' });
      }

      // 9. 安全删除会话接口 (DELETE /api/sessions/:id)
      if (req.method === 'DELETE' && sessionMatch) {
        const sessionId = decodeURIComponent(sessionMatch[1]);
        const sessionFile = path.join(store.sessionsDir, `${sessionId}.json`);
        const existing = fs.existsSync(sessionFile) ? store.getSession(sessionId) : null;
        const basePrefix = path.resolve(store.baseDir) + path.sep;
        const removeIfManaged = (targetPath) => {
          if (!targetPath) return;
          const resolved = path.resolve(targetPath);
          if (resolved.startsWith(basePrefix) && fs.existsSync(resolved)) {
            fs.rmSync(resolved, { recursive: true, force: true });
          }
        };

        removeIfManaged(path.join(store.chunksDir, sessionId));
        if (existing?.audioSourcePath) {
          removeIfManaged(existing.audioSourcePath);
          if (/\.wav$/i.test(existing.audioSourcePath)) {
            removeIfManaged(existing.audioSourcePath.replace(/\.wav$/i, '.webm'));
          }
        }

        const deleted = store.deleteSession(sessionId);
        return sendJson(res, 200, { ok: deleted, sessions: store.listSessions().map(normalizeSession) });
      }

      // 10. 静态资源服务 (index.html, src/*)
      let filePath = path.join(rootDir, pathname === '/' ? 'index.html' : pathname);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const ext = path.extname(filePath);
        const mimeMap = {
          '.html': 'text/html; charset=utf-8',
          '.js': 'application/javascript; charset=utf-8',
          '.css': 'text/css; charset=utf-8',
          '.json': 'application/json; charset=utf-8'
        };
        res.writeHead(200, { 'Content-Type': mimeMap[ext] || 'text/plain; charset=utf-8' });
        res.end(fs.readFileSync(filePath));
        return;
      }

      return sendJson(res, 404, { error: `Not Found: ${pathname}` });
    } catch (err) {
      return sendJson(res, 500, {
        error: err.message,
        code: err.code || 'INTERNAL_ERROR'
      });
    }
  };

  const server = http.createServer(requestHandler);

  /**
   * 进程内零网络开销请求调用器（供 Electron IPC 进程内直调与自动化测试使用）
   */
  async function invoke(method, urlPath, bodyObj = undefined) {
    return new Promise((resolve, reject) => {
      const listeners = {};
      const fakeReq = {
        method,
        url: urlPath,
        on(event, cb) {
          listeners[event] = cb;
        }
      };

      let statusCode = 200;
      const chunks = [];
      const fakeRes = {
        writeHead(code) {
          statusCode = code;
        },
        end(payload) {
          if (payload) chunks.push(Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload)));
          const raw = Buffer.concat(chunks).toString('utf-8');
          let json = null;
          try {
            json = JSON.parse(raw);
          } catch {}
          resolve({ status: statusCode, json, text: raw });
        }
      };

      requestHandler(fakeReq, fakeRes).catch(reject);
      queueMicrotask(() => {
        if (bodyObj !== undefined && listeners.data) {
          listeners.data(Buffer.from(JSON.stringify(bodyObj), 'utf-8'));
        }
        if (listeners.end) {
          listeners.end();
        }
      });
    });
  }

  return { server, store, invoke };
}

// 当直接通过 `node server/index.js` 启动时，监听本地端口
const isMainModule =
  process.argv[1] &&
  import.meta.url.endsWith(encodeURI(process.argv[1].replace(/\\/g, '/')).replace(/^file:\/\//, '')) ||
  (process.argv[1] && process.argv[1].endsWith('server/index.js'));

if (isMainModule) {
  const port = Number(process.env.PORT || 8765);
  const { server } = createAppServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`🎙️ 智声纪要 Pro (Mac mini M2 本地工作台服务) 已启动: http://127.0.0.1:${port}`);
  });
}
