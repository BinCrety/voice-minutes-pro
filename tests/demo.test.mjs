import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  formatTimestamp,
  validateTranscriptCoverage,
  getSpeakerName,
  renameSpeakerInSession,
  updateVerificationEntity,
  toggleActionItemStatus,
  generateObsidianMarkdown,
  MOCK_SESSIONS
} from '../src/mockData.js';

test('1. 完整理解录音：先确认录音时长，100% 完成整段转写才允许生成纪要（拦截片面总结）', () => {
  const fullSession = MOCK_SESSIONS[0];
  const fullCheck = validateTranscriptCoverage(fullSession);
  assert.equal(fullCheck.isComplete, true);
  assert.equal(fullCheck.coveragePercent, 100);
  assert.equal(fullCheck.canGenerateMinutes, true);
  assert.equal(fullCheck.totalDurationFormatted, '01:02:20');

  // 模拟只转写了开头 35% 的片段
  const partialSession = {
    ...fullSession,
    transcribedSeconds: Math.floor(fullSession.durationSeconds * 0.35)
  };
  const partialCheck = validateTranscriptCoverage(partialSession);
  assert.equal(partialCheck.isComplete, false);
  assert.equal(partialCheck.canGenerateMinutes, false);
  assert.match(partialCheck.reason, /禁止仅根据开头或片段生成纪要/);
});

test('2. 多位发言人区分与改名：默认使用“发言人1、发言人2”，重命名后全局同步', () => {
  const session = MOCK_SESSIONS[0];
  assert.equal(getSpeakerName(session, 'spk-1'), '发言人1');
  assert.equal(getSpeakerName(session, 'spk-2'), '发言人2');
  assert.equal(getSpeakerName(session, 'spk-3'), '发言人3');

  const renamed = renameSpeakerInSession(session, 'spk-1', '张总（业务VP）');
  assert.equal(getSpeakerName(renamed, 'spk-1'), '张总（业务VP）');

  const md = generateObsidianMarkdown(renamed);
  assert.match(md.markdown, /\[\[张总（业务VP）\]\]/);
});

test('3. 第二次核对与不猜测原则：包含人名、公司名、日期、金额、比例、点位并明确标注“听不清”或“待确认”', () => {
  const session = MOCK_SESSIONS[0];
  const categories = new Set(session.verificationEntities.map((e) => e.category));
  assert.ok(categories.has('金额'));
  assert.ok(categories.has('日期'));
  assert.ok(categories.has('比例/点位'));
  assert.ok(categories.has('公司名'));
  assert.ok(categories.has('人名'));

  // 确认存在无法确认时标注“听不清”与“待确认”的条目
  const hasInaudible = session.verificationEntities.some(
    (e) => e.status === 'inaudible' && e.value.includes('听不清')
  );
  const hasPending = session.verificationEntities.some(
    (e) => e.status === 'pending' && e.value.includes('待确认')
  );
  assert.equal(hasInaudible, true);
  assert.equal(hasPending, true);

  // 测试二次核对状态更新
  const updated = updateVerificationEntity(session, 'ent-4', {
    value: '深圳声科智联科技有限公司（已回听确认）',
    status: 'verified'
  });
  const target = updated.verificationEntities.find((e) => e.id === 'ent-4');
  assert.equal(target.status, 'verified');
  assert.equal(target.value, '深圳声科智联科技有限公司（已回听确认）');
});

test('4. 会议纪要10大模块、观点三类定性（明确陈述/判断预测/未确认推测）与 Obsidian 导出', () => {
  const session = MOCK_SESSIONS[0];
  const exported = generateObsidianMarkdown(session);

  // 验证 10 大必修模块均存在
  const requiredSections = [
    '1. 会议基本信息',
    '2. 一页摘要',
    '3. 核心结论',
    '4. 分主题详细纪要',
    '5. 重要数据与时间节点',
    '6. 共识、分歧与后续跟进路线图',
    '7. 风险提示',
    '8. 行动清单',
    '9. 按时间顺序的详细记录',
    '10. 听不清、无法确认或可能识别错误的内容'
  ];
  for (const sec of requiredSections) {
    assert.ok(
      exported.markdown.includes(sec),
      `导出的纪要应包含模块: ${sec}`
    );
  }

  // 验证三类定性标签与录音时间戳
  assert.match(exported.markdown, /\[明确陈述\]/);
  assert.match(exported.markdown, /\[判断\/预测\]/);
  assert.match(exported.markdown, /\[未确认推测\]/);
  assert.match(exported.markdown, /\[08:32\]/);

  // 验证 Obsidian Mermaid 跟进路线图与 Tasks 待办勾选同步
  assert.match(exported.markdown, /```mermaid/);
  assert.match(exported.markdown, /- \[ \] 完成华东区首期 200 万元渠道款项拨付审批/);

  const toggledSession = toggleActionItemStatus(session, 'act-1');
  const exportedAfterToggle = generateObsidianMarkdown(toggledSession);
  assert.match(exportedAfterToggle.markdown, /- \[x\] 完成华东区首期 200 万元渠道款项拨付审批/);
});

test('5. 重构工作台页面入口文件与技术方案文档 (docs/TECHNICAL_DESIGN.md) 完整性检查', () => {
  const indexHtmlPath = path.resolve('index.html');
  assert.equal(fs.existsSync(indexHtmlPath), true);
  const html = fs.readFileSync(indexHtmlPath, 'utf-8');
  assert.match(html, /id="screen-meetings"/);
  assert.match(html, /id="screen-detail"/);
  assert.match(html, /id="screen-settings"/);
  assert.match(html, /__onNativeAudioFilePicked/);
  assert.match(html, /__onNativeFolderPicked/);
  assert.match(html, /renderMinutesMarkdown/);
  assert.match(html, /setReviewState/);
  assert.doesNotMatch(html, /REAL_MINUTES_HTML/);

  const techDocPath = path.resolve('docs/TECHNICAL_DESIGN.md');
  assert.equal(fs.existsSync(techDocPath), true);
  const techDoc = fs.readFileSync(techDocPath, 'utf-8');
  assert.match(techDoc, /Mac mini M2/);
  assert.match(techDoc, /Electron/);
  assert.match(techDoc, /FunASR/);
  assert.match(techDoc, /Obsidian/);

  const researchDocPath = path.resolve('docs/UI_REDESIGN_RESEARCH.md');
  assert.equal(fs.existsSync(researchDocPath), true);
  const researchDoc = fs.readFileSync(researchDocPath, 'utf-8');
  assert.match(researchDoc, /方案 A/);
  assert.match(researchDoc, /【一手】/);
});

test('6. 开源仓库必备文件 (README.md / LICENSE / .gitignore / publish_public.sh) 完整性检查', () => {
  assert.equal(fs.existsSync(path.resolve('README.md')), true);
  assert.equal(fs.existsSync(path.resolve('LICENSE')), true);
  assert.equal(fs.existsSync(path.resolve('scripts/publish_public.sh')), true);

  const gitignore = fs.readFileSync(path.resolve('.gitignore'), 'utf-8');
  assert.match(gitignore, /^data\/$/m, '.gitignore 必须整目录忽略 data/');

  const licenseText = fs.readFileSync(path.resolve('LICENSE'), 'utf-8');
  assert.match(licenseText, /MIT License/);
  assert.match(licenseText, /BinCrety/);
});
