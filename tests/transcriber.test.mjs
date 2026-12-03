import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeAndDiarizeSegments,
  DualEngineTranscriber
} from '../server/transcriber.js';
import { verifyChunksFullCoverage } from '../server/audioPreprocessor.js';

test('Milestone 3: 多发言人区分（默认“发言人1、发言人2”）与低置信度自动标记“听不清”绝不瞎猜', () => {
  const raw = [
    { startSeconds: 10, endSeconds: 25, text: '今天我们正式确定 Q4 华东预算为 580 万元？', confidence: 0.96 },
    { startSeconds: 28, endSeconds: 45, text: '对，但我预测明年 Q1 转化率能到 16.5% 左右。', confidence: 0.91 },
    { startSeconds: 50, endSeconds: 65, text: '深圳那家供应商名字背景太吵', confidence: 0.35 }
  ];

  const { speakers, transcriptSegments } = normalizeAndDiarizeSegments(raw, {
    confidenceThreshold: 0.65
  });

  // 1. 验证默认生成 发言人1、发言人2
  assert.equal(speakers.length, 2);
  assert.equal(speakers[0].name, '发言人1');
  assert.equal(speakers[1].name, '发言人2');

  // 2. 验证观点初步定性（明确陈述 vs 判断预测 vs 未确认推测）
  assert.equal(transcriptSegments[0].statementType, 'explicit');
  assert.equal(transcriptSegments[1].statementType, 'judgment');

  // 3. 验证低置信度 (0.35 < 0.65) 自动标记“听不清”与 isUnclear=true
  assert.equal(transcriptSegments[2].isUnclear, true);
  assert.match(transcriptSegments[2].text, /【听不清 00:50/);
});

test('Milestone 3: DualEngineTranscriber 本地与云端双引擎切片时间戳对齐与 100% 覆盖闭环', async () => {
  const transcriber = new DualEngineTranscriber({ asrEngineMode: 'local' });
  const inputChunks = [
    { index: 0, startSeconds: 0, endSeconds: 600, durationSeconds: 600, status: 'PENDING' },
    { index: 1, startSeconds: 600, endSeconds: 1200, durationSeconds: 600, status: 'PENDING' }
  ];

  const res = await transcriber.transcribeAllChunks(inputChunks, { engineMode: 'cloud' });
  assert.equal(res.engineMode, 'cloud');
  assert.equal(res.chunks.length, 2);
  assert.ok(res.speakers.some((s) => s.name === '发言人1'));
  assert.ok(res.speakers.some((s) => s.name === '发言人2'));

  // 验证第二片的全局时间戳已加上 600s 偏移量
  const secondChunkSegs = res.transcriptSegments.filter((s) => s.timeSeconds >= 600);
  assert.ok(secondChunkSegs.length >= 1);

  // 验证转写完成后可以通过 CoverageGatekeeper 100% 校验
  const coverage = verifyChunksFullCoverage(1200, res.chunks);
  assert.equal(coverage.isComplete, true);
  assert.equal(coverage.coveragePercent, 100);
});
