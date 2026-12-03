import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore, DEFAULT_CONFIG } from '../server/localStore.js';

test('Milestone 1: LocalStore 配置读写与默认值合并', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-store-test-'));
  try {
    const store = new LocalStore(tmpDir);
    const initial = store.getConfig();
    assert.equal(initial.asrEngineMode, 'local');
    assert.equal(initial.ffmpegBin, DEFAULT_CONFIG.ffmpegBin);

    const updated = store.saveConfig({
      asrEngineMode: 'cloud',
      obsidianVaultPath: '/tmp/demo-obsidian-vault'
    });
    assert.equal(updated.asrEngineMode, 'cloud');
    assert.equal(updated.obsidianVaultPath, '/tmp/demo-obsidian-vault');

    const reloaded = store.getConfig();
    assert.equal(reloaded.obsidianVaultPath, '/tmp/demo-obsidian-vault');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Milestone 1: LocalStore 会话列表持久化、修改与删除', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-session-test-'));
  try {
    const store = new LocalStore(tmpDir);
    const seeded = store.listSessions();
    assert.ok(seeded.length >= 2, '首次初始化应自动写入默认示例会议会话');
    assert.ok(seeded.every((s) => s.isDemo === true), '默认预置示例会话应显式标注 isDemo: true');

    const customSession = {
      ...seeded[0],
      id: 'session-custom-test',
      title: 'M2 本地持久化专项测试会议'
    };
    store.saveSession(customSession);

    const loaded = store.getSession('session-custom-test');
    assert.equal(loaded.title, 'M2 本地持久化专项测试会议');

    const deleted = store.deleteSession('session-custom-test');
    assert.equal(deleted, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Milestone 1: 防丢长录音分块实时追加落盘 (appendRecordingChunk)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-rec-test-'));
  try {
    const store = new LocalStore(tmpDir);
    const chunk1 = Buffer.from('audio-header-chunk-1-');
    const chunk2 = Buffer.from('audio-body-chunk-2');

    const r1 = store.appendRecordingChunk('rec-001', chunk1, 'wav');
    assert.equal(r1.totalBytes, chunk1.length);

    const r2 = store.appendRecordingChunk('rec-001', chunk2, 'wav');
    assert.equal(r2.totalBytes, chunk1.length + chunk2.length);

    const diskContent = fs.readFileSync(r2.filePath, 'utf-8');
    assert.equal(diskContent, 'audio-header-chunk-1-audio-body-chunk-2');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
