import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AudioPreprocessor,
  verifyChunksFullCoverage,
  assertFullCoverageForMinutes
} from '../server/audioPreprocessor.js';

test('Milestone 2: 使用 Mac 本地 ffprobe 真实提取音频精确时长 & ffmpeg 16kHz 物理切片', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-audio-test-'));
  try {
    const preprocessor = new AudioPreprocessor();
    const rawWav = path.join(tmpDir, 'source_6s.wav');

    // 1. 生成一段真实的 6 秒音频
    await preprocessor.generateTestWav(rawWav, 6);
    assert.equal(fs.existsSync(rawWav), true);

    // 2. 使用 ffprobe 精确读取时长
    const probe = await preprocessor.probeAudioDuration(rawWav);
    assert.ok(Math.abs(probe.durationSeconds - 6) < 0.15, `期望时长约 6s，实际: ${probe.durationSeconds}`);
    assert.equal(probe.formatted, '00:06');

    // 3. 将 6 秒音频按每片 2.5 秒切分为 3 个物理切片 (2.5s + 2.5s + 1.0s)
    const chunksDir = path.join(tmpDir, 'chunks');
    const splitRes = await preprocessor.splitAudioIntoChunks(rawWav, chunksDir, 2.5);
    assert.equal(splitRes.chunks.length, 3);
    assert.equal(splitRes.chunks[0].startSeconds, 0);
    assert.equal(splitRes.chunks[0].endSeconds, 2.5);
    assert.equal(splitRes.chunks[1].startSeconds, 2.5);
    assert.equal(splitRes.chunks[1].endSeconds, 5);
    assert.equal(fs.existsSync(splitRes.chunks[0].chunkPath), true);
    assert.equal(fs.existsSync(splitRes.chunks[2].chunkPath), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Milestone 2: CoverageGatekeeper 100% 时长完整性门禁（拦截只转写开头片段的请求）', () => {
  const preprocessor = new AudioPreprocessor();
  const plan = preprocessor.planAudioChunks(3600, 1200); // 1小时音频切 3 片
  assert.equal(plan.length, 3);

  // 仅第一片（开头 20 分钟）完成转写
  plan[0].status = 'COMPLETED';
  const partialCheck = verifyChunksFullCoverage(3600, plan);
  assert.equal(partialCheck.isComplete, false);
  assert.equal(partialCheck.coveragePercent, 33);
  assert.throws(
    () => assertFullCoverageForMinutes(3600, plan),
    /完整性门禁拦截/
  );

  // 全部 3 片 100% 完成转写后放行
  plan[1].status = 'COMPLETED';
  plan[2].status = 'COMPLETED';
  const fullCheck = assertFullCoverageForMinutes(3600, plan);
  assert.equal(fullCheck.isComplete, true);
  assert.equal(fullCheck.coveragePercent, 100);
});
