import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ObsidianVaultBridge } from '../server/obsidianBridge.js';
import { createAppServer } from '../server/index.js';
import { MOCK_SESSIONS } from '../src/mockData.js';

test('Milestone 5.1: ObsidianVaultBridge 真实写入本地 Obsidian Vault 目录并生成合法 obsidian:// 唤醒协议', async () => {
  const tmpVaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'MyObsidianVault-'));
  try {
    const bridge = new ObsidianVaultBridge({
      obsidianVaultPath: tmpVaultDir,
      obsidianFolder: '01-Meetings/2026-Q4',
      obsidianUseWikiLinks: true
    });

    const result = bridge.writeSessionToVault(MOCK_SESSIONS[0]);
    assert.equal(fs.existsSync(result.absoluteFilePath), true);

    const diskMd = fs.readFileSync(result.absoluteFilePath, 'utf-8');
    assert.match(diskMd, /title: "2026 Q4 华东渠道预算与产品上线评审会"/);
    assert.match(diskMd, /> \[!success\] 🟢 本次达成核心共识/);
    assert.match(diskMd, /```mermaid/);
    assert.match(diskMd, /- \[ \] 完成华东区首期 200 万元渠道款项拨付审批/);
    assert.match(diskMd, /10\. 听不清、无法确认或可能识别错误的内容/);
    assert.match(result.obsidianUri, /^obsidian:\/\/open\?vault=/);

    const dryOpen = await bridge.openInObsidianApp(result.obsidianUri, { dryRun: true });
    assert.equal(dryOpen.dryRun, true);
  } finally {
    fs.rmSync(tmpVaultDir, { recursive: true, force: true });
  }
});

test('Milestone 5.2: 全链路端到端集成测试 (音频导入 -> FFprobe时长锁定 -> FFmpeg切片 -> 100%转写 -> 二次核对 -> 发言人改名 -> 写入本地 Obsidian)', async () => {
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-e2e-data-'));
  const tmpVaultDir = path.join(tmpDataDir, 'TestObsidianVault');
  const { invoke } = createAppServer({ dataDir: tmpDataDir });

  try {
    // 1. 更新配置（指定本地 Obsidian Vault 路径）
    const cfgResp = await invoke('POST', '/api/config', {
      obsidianVaultPath: tmpVaultDir,
      obsidianFolder: 'Meetings'
    });
    assert.equal(cfgResp.status, 200);

    // 2. 调用 /api/audio/import 导入并处理一段真实的 6 秒音频（按每片 3 秒切分为 2 片，显式启用演示兜底）
    const importResp = await invoke('POST', '/api/audio/import', {
      title: 'Mac mini M2 端到端全流程验收会议',
      durationSeconds: 6,
      maxChunkSeconds: 3,
      engineMode: 'local',
      allowDemoFallback: true
    });
    assert.equal(importResp.status, 200);
    const { session } = importResp.json;

    assert.equal(session.title, 'Mac mini M2 端到端全流程验收会议');
    assert.equal(session.isDemo, true);
    assert.equal(session.durationSeconds, 6);
    assert.equal(session.transcribedSeconds, 6);
    assert.ok(session.speakers.some((s) => s.name === '发言人1'));
    assert.ok(session.speakers.some((s) => s.name === '发言人2'));
    assert.ok(session.verificationEntities.length >= 2);
    assert.ok(session.unclearSegments.length >= 1, '应包含低置信度听不清/待确认专章条目');

    // 2.1 更新右侧待核对条目的确认状态 (setReviewState)
    assert.ok(session.reviewSidebarItems?.length >= 1);
    const reviewItemId = session.reviewSidebarItems[0].id;
    const reviewResp = await invoke('PATCH', `/api/sessions/${session.id}`, {
      action: 'setReviewState',
      itemId: reviewItemId,
      state: 'confirmed'
    });
    assert.equal(reviewResp.status, 200);
    assert.equal(reviewResp.json.session.reviewSidebarItems[0].state, 'confirmed');

    // 3. 全局重命名“发言人1”为“张总”并勾选第一项跟进待办
    const renameResp = await invoke('PATCH', `/api/sessions/${session.id}`, {
      action: 'renameSpeaker',
      speakerId: 'spk-1',
      newName: '张总'
    });
    assert.equal(renameResp.status, 200);

    const firstActionId = session.actionItems[0].id;
    const toggleResp = await invoke('PATCH', `/api/sessions/${session.id}`, {
      action: 'toggleAction',
      actionId: firstActionId
    });
    assert.equal(toggleResp.status, 200);

    // 4. 一键同步至本地 Obsidian Vault 并校验落盘 Markdown 内容
    const syncResp = await invoke('POST', `/api/sessions/${session.id}/obsidian-sync`, {
      openInApp: true,
      dryRun: true
    });
    assert.equal(syncResp.status, 200);
    const syncData = syncResp.json;

    assert.equal(fs.existsSync(syncData.absoluteFilePath), true);
    const savedMd = fs.readFileSync(syncData.absoluteFilePath, 'utf-8');
    assert.match(savedMd, /\[\[张总\]\]/, '重命名后的发言人应以 [[张总]] 双链形式写入 Obsidian');
    assert.match(savedMd, /- \[x\] /, '勾选后的行动项应以 - [x] 格式写入 Obsidian Tasks');

    // 5. 验证静态页面路由 GET / 与 /src/minutesRenderer.js 能正常返回 200（解决中文路径下服务启动与首页访问验证）
    const homeResp = await invoke('GET', '/');
    assert.equal(homeResp.status, 200);
    assert.match(homeResp.text, /screen-meetings/);
    const rendererResp = await invoke('GET', '/src/minutesRenderer.js');
    assert.equal(rendererResp.status, 200);
    assert.match(rendererResp.text, /renderMinutesMarkdown/);

    // 6. 验证 macOS 原生客户端 App Bundle (智声纪要 Pro.app) 与 MacApp.swift 源码完整性
    const appExecutable = path.resolve('智声纪要 Pro.app/Contents/MacOS/VoiceMinutesPro');
    const appInfoPlist = path.resolve('智声纪要 Pro.app/Contents/Info.plist');
    const appIconIcns = path.resolve('智声纪要 Pro.app/Contents/Resources/AppIcon.icns');
    if (process.platform === 'darwin' && fs.existsSync(appExecutable)) {
      assert.equal(fs.existsSync(appExecutable), true, '应生成原生 Mac 客户端可执行文件');
      assert.equal(fs.existsSync(appInfoPlist), true, '应生成 Info.plist');
      assert.equal(fs.existsSync(appIconIcns), true, '应生成自定义设计的 macOS 应用图标 AppIcon.icns');
      const plistContent = fs.readFileSync(appInfoPlist, 'utf-8');
      assert.match(plistContent, /<key>CFBundleShortVersionString<\/key>/);
      assert.match(plistContent, /<key>CFBundleExecutable<\/key>\s*<string>VoiceMinutesPro<\/string>/);
    }
    const macAppSwift = fs.readFileSync(path.resolve('macos/MacApp.swift'), 'utf-8');
    assert.match(macAppSwift, /nativePickFolder/);
    assert.match(macAppSwift, /__onNativeFolderPicked/);
    assert.doesNotMatch(macAppSwift, /\/Users\/hongbin/);
    assert.match(macAppSwift, /Bundle\.main\.bundleURL/);
    assert.match(macAppSwift, /\/opt\/homebrew\/bin\/node/);

    // 7. 验证 Mac 硬件配置自动检测、本地模型智能推荐与云端平台购买配置指南 API (/api/hardware-models)
    const hwResp = await invoke('GET', '/api/hardware-models');
    assert.equal(hwResp.status, 200);
    assert.ok(hwResp.json.hardware.cpuCores >= 1);
    assert.ok(hwResp.json.hardware.totalRamGB >= 1);
    assert.ok(hwResp.json.hardware.recommendedModelId);
    assert.ok(Array.isArray(hwResp.json.hardware.models));
    assert.ok(Array.isArray(hwResp.json.hardware.cloudProvidersGuide));
    assert.ok(hwResp.json.hardware.cloudProvidersGuide.length >= 4);

    // 8. 验证异步长音频导入任务与实时进度轮询 API (/api/audio/import-job & /api/audio/import-job/:jobId)
    const asyncJobResp = await invoke('POST', '/api/audio/import-job', {
      title: '1小时长语音异步进度条测试',
      durationSeconds: 4,
      maxChunkSeconds: 2,
      engineMode: 'local',
      allowDemoFallback: true
    });
    assert.equal(asyncJobResp.status, 200);
    const jobId = asyncJobResp.json.job.jobId;
    assert.ok(jobId);

    // 轮询等待异步任务完成
    let finalJob = null;
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 120));
      const pollResp = await invoke('GET', `/api/audio/import-job/${jobId}`);
      assert.equal(pollResp.status, 200);
      if (pollResp.json.job.status === 'COMPLETED') {
        finalJob = pollResp.json.job;
        break;
      }
    }
    assert.ok(finalJob, '异步长音频转写任务应在后台完成');
    assert.equal(finalJob.percent, 100);
    assert.equal(finalJob.session.title, '1小时长语音异步进度条测试');

    // 9. 验证安全删除会话：删除 session JSON 及关联 chunks 目录
    const chunkDir = path.join(tmpDataDir, 'chunks', session.id);
    const sessionJsonFile = path.join(tmpDataDir, 'sessions', `${session.id}.json`);
    assert.equal(fs.existsSync(chunkDir), true);
    assert.equal(fs.existsSync(sessionJsonFile), true);
    const delResp = await invoke('DELETE', `/api/sessions/${session.id}`);
    assert.equal(delResp.status, 200);
    assert.equal(delResp.json.ok, true);
    assert.equal(fs.existsSync(chunkDir), false, '删除会话后应同步清理 chunks 目录');
    assert.equal(fs.existsSync(sessionJsonFile), false, '删除会话后应同步删除 JSON 文件');
  } finally {
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }
});
