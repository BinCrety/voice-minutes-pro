import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { resolveBinaryPath } from '../server/localStore.js';
import { ObsidianVaultBridge } from '../server/obsidianBridge.js';
import { AudioPreprocessor } from '../server/audioPreprocessor.js';
import { DualEngineTranscriber } from '../server/transcriber.js';
import { MOCK_SESSIONS } from '../src/mockData.js';

test('Windows Support 1: resolveBinaryPath 与 ObsidianVaultBridge 跨平台兼容', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-win-compat-'));
  const prevBundled = process.env.BUNDLED_BIN_DIR;
  try {
    const fakeBin = path.join(tmpDir, 'bin');
    fs.mkdirSync(fakeBin, { recursive: true });
    const ffmpegName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
    fs.writeFileSync(path.join(fakeBin, ffmpegName), 'dummy', 'utf-8');

    process.env.BUNDLED_BIN_DIR = fakeBin;
    assert.equal(resolveBinaryPath('ffmpeg'), path.join(fakeBin, ffmpegName));

    const vaultDir = path.join(tmpDir, 'vault');
    const bridge = new ObsidianVaultBridge({
      obsidianVaultPath: vaultDir,
      obsidianFolder: '01-Meetings'
    });
    const res = bridge.writeSessionToVault({
      ...JSON.parse(JSON.stringify(MOCK_SESSIONS[0])),
      id: 'win-test-1',
      title: 'Windows 跨平台测试会议',
      date: '2026-12-05'
    });
    assert.equal(fs.existsSync(res.absoluteFilePath), true);
    assert.match(res.obsidianUri, /^obsidian:\/\/open\?vault=/);
    assert.match(res.obsidianUri, /&file=/);

    const invalidOpen = await bridge.openInObsidianApp('https://example.com');
    assert.equal(invalidOpen.launched, false);
  } finally {
    if (prevBundled === undefined) delete process.env.BUNDLED_BIN_DIR;
    else process.env.BUNDLED_BIN_DIR = prevBundled;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Windows Support 2: Windows 原生 WebView2 壳、多尺寸 ICO 图标、安装脚本与前端桥接完整', () => {
  const requiredFiles = [
    'windows/AppIcon.ico',
    'windows/VoiceMinutesPro.csproj',
    'windows/Program.cs',
    'windows/fetch_runtime.ps1',
    'windows/installer.iss',
    '.github/workflows/build-windows.yml'
  ];
  for (const rel of requiredFiles) {
    assert.equal(fs.existsSync(path.resolve(rel)), true, `缺少 Windows 构建文件: ${rel}`);
  }

  const icoBuf = fs.readFileSync(path.resolve('windows/AppIcon.ico'));
  assert.equal(icoBuf.readUInt16LE(0), 0);
  assert.equal(icoBuf.readUInt16LE(2), 1);
  assert.ok(icoBuf.readUInt16LE(4) >= 3, 'AppIcon.ico 应包含多尺寸图标');

  const issBuf = fs.readFileSync(path.resolve('windows/installer.iss'));
  assert.equal(issBuf[0] === 0xef && issBuf[1] === 0xbb && issBuf[2] === 0xbf, true, 'installer.iss 必须带 UTF-8 BOM 以正确显示中文');
  assert.match(issBuf.toString('utf-8'), /CloseApplications=force/);

  const html = fs.readFileSync(path.resolve('index.html'), 'utf-8');
  assert.match(html, /window\.chrome\?\.webview\?\.postMessage/);
  assert.match(html, /action:\s*'nativePickAudioFile'/);
  assert.match(html, /action:\s*'nativePickFolder'/);

  const cs = fs.readFileSync(path.resolve('windows/Program.cs'), 'utf-8');
  assert.match(cs, /webview2-profile/);
  assert.match(cs, /CoreWebView2PermissionKind\.Microphone/);
  assert.match(cs, /__onNativeAudioFilePicked/);
  assert.match(cs, /__onNativeFolderPicked/);
  assert.match(cs, /NewWindowRequested/);
  assert.match(cs, /FindFreeLoopbackPort/);
});

test('Windows Support 3: 在 Windows 真机 CI 环境验证内置 x64 运行时全部可用', (t) => {
  if (process.platform !== 'win32' || !process.env.BUNDLED_BIN_DIR) {
    t.skip('仅在 Windows 构建流水线中校验 win-x64 二进制');
    return;
  }

  const binDir = process.env.BUNDLED_BIN_DIR;
  for (const exe of ['node.exe', 'ffmpeg.exe', 'ffprobe.exe', 'whisper-cli.exe']) {
    assert.equal(fs.existsSync(path.join(binDir, exe)), true, `缺少内置 ${exe}`);
  }

  const nodeVer = execFileSync(path.join(binDir, 'node.exe'), ['-v'], { encoding: 'utf-8' });
  assert.match(nodeVer.trim(), /^v\d+\./);

  const ffVer = execFileSync(path.join(binDir, 'ffmpeg.exe'), ['-version'], { encoding: 'utf-8' });
  assert.match(ffVer, /ffmpeg version/);

  const fpVer = execFileSync(path.join(binDir, 'ffprobe.exe'), ['-version'], { encoding: 'utf-8' });
  assert.match(fpVer, /ffprobe version/);

  const whRes = spawnSync(path.join(binDir, 'whisper-cli.exe'), ['--help'], { encoding: 'utf-8' });
  assert.equal(whRes.status, 0);
  assert.match(`${whRes.stdout || ''}\n${whRes.stderr || ''}`, /usage:/i);
});

test('Windows Support 4: Windows 真机中文路径音频切片与内置 whisper-cli 真实模型转写闭环', async (t) => {
  if (process.platform !== 'win32' || !process.env.BUNDLED_BIN_DIR) {
    t.skip('仅在 Windows 构建流水线中验证中文路径 + 真实 GGML 转写全链路');
    return;
  }

  const binDir = process.env.BUNDLED_BIN_DIR;
  const testDir = path.join(os.tmpdir(), `vm-win-e2e-中文路径-${Date.now()}`);
  const asciiDownloadPath = path.join(os.tmpdir(), `vm-tiny-${Date.now()}.bin`);
  const modelPath = path.join(testDir, 'ggml-tiny-q5_1.bin');
  const sampleWav = path.join(testDir, '会议测试录音.wav');
  const chunksDir = path.join(testDir, '切片目录');

  try {
    fs.mkdirSync(testDir, { recursive: true });
    execFileSync(
      'curl.exe',
      [
        '-L',
        '--fail',
        '-sS',
        '-o',
        asciiDownloadPath,
        'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny-q5_1.bin'
      ],
      { windowsHide: true }
    );
    fs.copyFileSync(asciiDownloadPath, modelPath);
    fs.rmSync(asciiDownloadPath, { force: true });
    assert.ok(fs.statSync(modelPath).size > 10 * 1024 * 1024, '下载的 ggml-tiny-q5_1.bin 体积异常');

    const preprocessor = new AudioPreprocessor({
      ffmpegBin: path.join(binDir, 'ffmpeg.exe'),
      ffprobeBin: path.join(binDir, 'ffprobe.exe')
    });
    await preprocessor.generateTestWav(sampleWav, 2);
    const split = await preprocessor.splitAudioIntoChunks(sampleWav, chunksDir, 10);
    assert.ok(split.totalDurationSeconds >= 1.9);
    assert.ok(split.chunks.length >= 1);

    const transcriber = new DualEngineTranscriber({
      asrEngineMode: 'local',
      localWhisperBin: path.join(binDir, 'whisper-cli.exe'),
      localWhisperModelPath: modelPath
    });
    const res = await transcriber.transcribeAllChunks(split.chunks, {
      engineMode: 'local',
      requireRealEngine: true
    });
    assert.ok(res.chunks.length >= 1);
    assert.equal(res.chunks.every((c) => c.status === 'COMPLETED'), true);
  } finally {
    fs.rmSync(asciiDownloadPath, { force: true });
    fs.rmSync(testDir, { recursive: true, force: true });
  }
});
