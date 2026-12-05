import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('UI Style 1: index.html 包含极简苹果风设计变量、集成红绿灯适配与首页焦点大卡片', () => {
  const html = fs.readFileSync(path.resolve('index.html'), 'utf-8');

  // 极简浅灰侧边栏 + 纯白画布 + 黑底胶囊变量
  assert.match(html, /--bg-sidebar:\s*#F7F7F8;/);
  assert.match(html, /--bg-canvas:\s*#FFFFFF;/);
  assert.match(html, /--capsule-bg:\s*#1C1C1E;/);

  // macOS 原生窗口顶栏红绿灯留白类与拖拽桥接
  assert.match(html, /html\.is-mac-app\s+\.sidebar/);
  assert.match(html, /nativeDragWindow/);

  // 统一顶栏状态胶囊、首页大卡片与四格工具条
  assert.match(html, /id="workspaceTopbar"/);
  assert.match(html, /id="workspaceStatusPill"/);
  assert.match(html, /id="homeHeroCard"/);
  assert.match(html, /class="hero-actions"/);
  assert.match(html, /data-hero-action="import"/);
  assert.match(html, /data-hero-action="record"/);
  assert.match(html, /data-hero-action="verify-queue"/);
  assert.match(html, /data-hero-action="speakers"/);

  // 确保原有全部核心功能 ID 完整保留
  const requiredIds = [
    'screen-meetings',
    'screen-detail',
    'screen-settings',
    'screen-verify-queue',
    'screen-speakers',
    'btnOpenSearch',
    'btnListImport',
    'btnExportObsidian',
    'btn-gemini-refine',
    'audio'
  ];
  for (const id of requiredIds) {
    assert.ok(html.includes(`id="${id}"`), `index.html 必须保留核心元素 #${id}`);
  }
});

test('UI Style 2: macOS 原生窗口启用透明集成标题栏并注入 is-mac-app 标识', () => {
  const swift = fs.readFileSync(path.resolve('macos/MacApp.swift'), 'utf-8');

  assert.match(swift, /\.fullSizeContentView/);
  assert.match(swift, /titlebarAppearsTransparent\s*=\s*true/);
  assert.match(swift, /titleVisibility\s*=\s*\.hidden/);
  assert.match(swift, /document\.documentElement\.classList\.add\('is-mac-app'\)/);
  assert.match(swift, /"nativeDragWindow"/);
  assert.match(swift, /window\.performDrag\(with:\s*event\)/);
});
