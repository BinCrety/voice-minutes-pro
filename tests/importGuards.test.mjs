import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAppServer } from '../server/index.js';
import { AudioPreprocessor } from '../server/audioPreprocessor.js';

test('Step 1 门禁: 未提供文件且未开启演示模式时拒绝静默造假数据', async () => {
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-guard-empty-'));
  const { invoke } = createAppServer({ dataDir: tmpDataDir });
  try {
    const resp = await invoke('POST', '/api/audio/import', {});
    assert.equal(resp.status, 500);
    assert.match(resp.json.error, /请选择/);
  } finally {
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }
});

test('Step 1 门禁: 本地模式无真实 Whisper 模型时，真实音频导入必须报错拦截而非静默返回模拟逐字稿', async () => {
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-guard-nomodel-'));
  const tmpWav = path.join(tmpDataDir, 'real_2s.wav');
  const { invoke } = createAppServer({ dataDir: tmpDataDir });
  try {
    await new AudioPreprocessor().generateTestWav(tmpWav, 2);
    const resp = await invoke('POST', '/api/audio/import', {
      filePath: tmpWav,
      engineMode: 'local'
    });
    assert.equal(resp.status, 500);
    assert.match(resp.json.error, /模型/);
    assert.equal(fs.existsSync(tmpWav), true, '用户原始外部音频文件绝不能被修改或删除');
  } finally {
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }
});
