import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { LocalStore } from '../server/localStore.js';

test('DMG Bundle 1: LocalStore 在设置 BUNDLED_BIN_DIR 时自动指向内置工具并修复旧版 Homebrew 路径', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-bundled-cfg-'));
  const fakeBinDir = path.join(tmpRoot, 'bin');
  const dataDir = path.join(tmpRoot, 'data');
  fs.mkdirSync(fakeBinDir, { recursive: true });
  const exeSuffix = process.platform === 'win32' ? '.exe' : '';
  for (const name of ['ffmpeg', 'ffprobe', 'whisper-cli']) {
    fs.writeFileSync(path.join(fakeBinDir, `${name}${exeSuffix}`), '#!/bin/sh\nexit 0\n', 'utf-8');
  }

  const prevBundled = process.env.BUNDLED_BIN_DIR;
  try {
    process.env.BUNDLED_BIN_DIR = fakeBinDir;
    const store = new LocalStore(dataDir);
    store.saveConfig({
      ffmpegBin: '/opt/homebrew/bin/ffmpeg',
      ffprobeBin: '/opt/homebrew/bin/ffprobe',
      localWhisperBin: '/opt/homebrew/bin/whisper-cli'
    });

    const healed = store.getConfig();
    assert.equal(healed.ffmpegBin, path.join(fakeBinDir, `ffmpeg${exeSuffix}`));
    assert.equal(healed.ffprobeBin, path.join(fakeBinDir, `ffprobe${exeSuffix}`));
    assert.equal(healed.localWhisperBin, path.join(fakeBinDir, `whisper-cli${exeSuffix}`));
  } finally {
    if (prevBundled === undefined) delete process.env.BUNDLED_BIN_DIR;
    else process.env.BUNDLED_BIN_DIR = prevBundled;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('DMG Bundle 2: 独立版 App 内嵌完整前后端与免环境 arm64 运行时且零外部 Homebrew 依赖', (t) => {
  if (process.platform !== 'darwin') {
    t.skip('仅在 macOS 构建环境校验 .app 与 .dmg');
    return;
  }
  const appRoot = path.resolve('智声纪要 Pro.app/Contents/Resources/app');
  const runtimeBin = path.resolve('智声纪要 Pro.app/Contents/Resources/runtime/bin');

  assert.equal(fs.existsSync(path.join(appRoot, 'index.html')), true);
  assert.equal(fs.existsSync(path.join(appRoot, 'server/index.js')), true);

  const tools = ['node', 'ffmpeg', 'ffprobe', 'whisper-cli'];
  for (const tool of tools) {
    assert.equal(fs.existsSync(path.join(runtimeBin, tool)), true, `缺少内置二进制: ${tool}`);
  }

  // 在剥离 Homebrew 的极简 PATH 下直接运行内置二进制，验证零外部动态库依赖
  const cleanEnv = { PATH: '/usr/bin:/bin' };
  const nodeVer = execFileSync(path.join(runtimeBin, 'node'), ['-v'], { env: cleanEnv, encoding: 'utf-8' });
  assert.match(nodeVer.trim(), /^v\d+\./);

  const ffmpegVer = execFileSync(path.join(runtimeBin, 'ffmpeg'), ['-version'], { env: cleanEnv, encoding: 'utf-8' });
  assert.match(ffmpegVer, /ffmpeg version/);

  const ffprobeVer = execFileSync(path.join(runtimeBin, 'ffprobe'), ['-version'], { env: cleanEnv, encoding: 'utf-8' });
  assert.match(ffprobeVer, /ffprobe version/);

  const whisperRes = spawnSync(path.join(runtimeBin, 'whisper-cli'), ['--help'], { env: cleanEnv, encoding: 'utf-8' });
  assert.equal(whisperRes.status, 0);
  assert.match(`${whisperRes.stdout || ''}\n${whisperRes.stderr || ''}`, /usage:/i);

  // 检查 otool -L 无 /opt/homebrew 或 /usr/local 残留引用
  for (const binName of ['ffmpeg', 'ffprobe', 'whisper-cli']) {
    const otoolOut = execFileSync('/usr/bin/otool', ['-L', path.join(runtimeBin, binName)], { encoding: 'utf-8' });
    assert.doesNotMatch(otoolOut, /\/opt\/homebrew|\/usr\/local/, `${binName} 不应依赖外部 Homebrew 动态库`);
  }

  // 用内置 node 冒烟启动内嵌后端服务并请求首页与配置接口
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-standalone-smoke-'));
  try {
    const smokeOut = execFileSync(
      path.join(runtimeBin, 'node'),
      [
        '--input-type=module',
        '-e',
        `import { createAppServer } from ${JSON.stringify(path.join(appRoot, 'server/index.js'))};
         const { invoke } = createAppServer({ dataDir: ${JSON.stringify(tmpData)}, rootDir: ${JSON.stringify(appRoot)} });
         const cfg = await invoke('GET', '/api/config');
         const home = await invoke('GET', '/');
         console.log(JSON.stringify({ cfgStatus: cfg.status, homeStatus: home.status, hasHero: home.text.includes('homeHeroCard'), ffmpegBin: cfg.json.config.ffmpegBin }));`
      ],
      { env: { ...cleanEnv, BUNDLED_BIN_DIR: runtimeBin }, encoding: 'utf-8' }
    );
    const parsed = JSON.parse(smokeOut.trim());
    assert.equal(parsed.cfgStatus, 200);
    assert.equal(parsed.homeStatus, 200);
    assert.equal(parsed.hasHero, true);
    assert.equal(parsed.ffmpegBin, path.join(runtimeBin, 'ffmpeg'));
  } finally {
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
});

test('DMG Bundle 3: dist 目录下已生成有效体积的 DMG 安装镜像', (t) => {
  if (process.platform !== 'darwin') {
    t.skip('仅在 macOS 构建环境校验 .app 与 .dmg');
    return;
  }
  const dmgPath = path.resolve('dist/智声纪要 Pro-1.1.0-arm64.dmg');
  assert.equal(fs.existsSync(dmgPath), true, '应生成 dist/智声纪要 Pro-1.1.0-arm64.dmg');
  const sizeMB = fs.statSync(dmgPath).size / (1024 * 1024);
  assert.ok(sizeMB > 30, `DMG 体积应大于 30MB（当前 ${sizeMB.toFixed(1)} MB）`);
});

test('DMG Bundle 4: libggml 已隔离宿主机 Homebrew 插件路径，且内置 whisper-cli 可用旗舰模型 Large-v3-Turbo 跑通真实转写流水线', (t) => {
  if (process.platform !== 'darwin') {
    t.skip('仅在 macOS 构建环境校验 .app 与 .dmg');
    return;
  }
  const appRoot = path.resolve('智声纪要 Pro.app/Contents/Resources/app');
  const runtimeBin = path.resolve('智声纪要 Pro.app/Contents/Resources/runtime/bin');
  const runtimeLib = path.resolve('智声纪要 Pro.app/Contents/Resources/runtime/lib');

  const ggmlLibs = fs.readdirSync(runtimeLib).filter((f) => f.startsWith('libggml') && f.endsWith('.dylib'));
  assert.ok(ggmlLibs.length >= 2, '应包含 libggml 与 libggml-base 动态库');
  for (const f of ggmlLibs) {
    const buf = fs.readFileSync(path.join(runtimeLib, f));
    assert.equal(buf.includes(Buffer.from('/Cellar/ggml/')), false, `${f} 不应保留宿主机 Homebrew Cellar 路径`);
  }

  const flagshipModel = path.resolve('data/models/ggml-large-v3-turbo.bin');
  if (!fs.existsSync(flagshipModel)) return;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-flagship-dmg-'));
  const cleanEnv = { PATH: '/usr/bin:/bin', HOME: os.homedir() || process.env.HOME || '/tmp' };
  try {
    const wavPath = path.join(tmpDir, 'sample.wav');
    const outPrefix = path.join(tmpDir, 'out');
    execFileSync(
      path.join(runtimeBin, 'ffmpeg'),
      ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wavPath],
      { env: cleanEnv }
    );

    const wRes = spawnSync(
      path.join(runtimeBin, 'whisper-cli'),
      ['-ng', '-m', flagshipModel, '-f', wavPath, '-l', 'zh', '-oj', '-of', outPrefix],
      { env: cleanEnv, encoding: 'utf-8' }
    );
    assert.equal(wRes.status, 0, `内置 whisper-cli 推理失败: ${wRes.stderr}`);
    assert.equal(fs.existsSync(`${outPrefix}.json`), true, '应生成 whisper JSON 输出');
    assert.match(wRes.stderr, /loaded MTL backend from .*智声纪要 Pro\.app\/Contents\/Resources\/runtime\/bin\/libggml-metal\.so/);
    assert.match(wRes.stderr, /loaded CPU backend from .*智声纪要 Pro\.app\/Contents\/Resources\/runtime\/bin\/libggml-cpu/);
    assert.doesNotMatch(wRes.stderr, /\/opt\/homebrew\/Cellar\/ggml/);

    // 端到端通过内嵌 Node 后端跑完整音频导入流水线 (requireRealEngine: true)
    const dataDir = path.join(tmpDir, 'data');
    const smokeOut = execFileSync(
      path.join(runtimeBin, 'node'),
      [
        '--input-type=module',
        '-e',
        `import { createAppServer } from ${JSON.stringify(path.join(appRoot, 'server/index.js'))};
         const { invoke, store } = createAppServer({ dataDir: ${JSON.stringify(dataDir)}, rootDir: ${JSON.stringify(appRoot)} });
         store.saveConfig({ asrEngineMode: 'local', localWhisperModelPath: ${JSON.stringify(flagshipModel)} });
         const res = await invoke('POST', '/api/audio/import', {
           filePath: ${JSON.stringify(wavPath)},
           title: 'Large-v3-Turbo 旗舰验证',
           allowDemoFallback: false
         });
         console.log(JSON.stringify({ status: res.status, isDemo: res.json?.session?.isDemo, duration: res.json?.session?.durationSeconds, transcribed: res.json?.session?.transcribedSeconds }));`
      ],
      { env: { ...cleanEnv, BUNDLED_BIN_DIR: runtimeBin, VOICE_MINUTES_DATA_DIR: dataDir }, encoding: 'utf-8' }
    );
    const parsed = JSON.parse(smokeOut.trim());
    assert.equal(parsed.status, 200);
    assert.equal(parsed.isDemo, false);
    assert.equal(parsed.duration, 2);
    assert.equal(parsed.transcribed, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
