import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  toSimplifiedChinese,
  loadCustomCorrections,
  applyDomainCorrections,
  refineAndMergeTranscriptSegments
} from '../server/chineseRefiner.js';
import {
  parseTimeTokenToSeconds,
  extractReviewSidebarItems,
  buildRefinementPrompt,
  buildStandardReportMarkdownFromSession
} from '../server/documentMinutesEngine.js';

test('Milestone 6.1: 繁体转简体与通用同音错词自动纠偏（如“重大自然守衛主”->“重大资产重组”）', () => {
  const raw = '歡迎參加《重大自然守衛主》與四百機八百機項目現場交流透明會，混群以后進入盡末期';
  const corrected = applyDomainCorrections(raw, []);
  assert.match(corrected.text, /重大资产重组/);
  assert.match(corrected.text, /400G\/800G 光模块/);
  assert.match(corrected.text, /现场交流说明会/);
  assert.match(corrected.text, /问询以后/);
  assert.match(corrected.text, /进入静默期/);
  assert.equal(toSimplifiedChinese('中國科技產業發展'), '中国科技产业发展');
});

test('Milestone 6.2: Whisper 尾部死循环复读幻觉自动剔除与 3 秒碎片智能合并', () => {
  const noisySegments = [
    { startSeconds: 0, endSeconds: 3, speakerId: 'spk-1', text: '各位朋友們大家大午好' },
    { startSeconds: 3, endSeconds: 6, speakerId: 'spk-1', text: '100G的運勢是哪一年?' },
    { startSeconds: 6, endSeconds: 9, speakerId: 'spk-1', text: '100G的運勢是哪一年?' },
    { startSeconds: 9, endSeconds: 12, speakerId: 'spk-1', text: '100G的運勢是哪一年?' },
    { startSeconds: 12, endSeconds: 15, speakerId: 'spk-1', text: '100G的運勢是哪一年?' }
  ];

  const cleaned = refineAndMergeTranscriptSegments(noisySegments);
  // 连续 4 条完全一致的复读幻觉必须被压缩为仅保留 1 条
  assert.equal(cleaned.length, 2);
  assert.match(cleaned[0].text, /各位朋友们大家下午好/);
});

test('Milestone 6.3: 可回听会议纪要时间胶囊解析与右侧 300px 重点回听窄栏提取', () => {
  assert.equal(parseTimeTokenToSeconds('05:52'), 352);
  assert.equal(parseTimeTokenToSeconds('1:03:28'), 3808);

  const sampleMd = `# 测试纪要
## 核心结论
- 05:52 **现金收购约 60% 股权。** 优先实现控股。

## 听不清、无法确认或可能识别错误的内容
- 05:52 **股份数量及第二份协议。** 约 1.23 亿的单位疑似为股，需核对。
- 1:02:28 **每股价格与币种。** 两次转写均辨到两块六毛附近。
`;

  const reviewItems = extractReviewSidebarItems(sampleMd);
  assert.equal(reviewItems.length, 2);
  assert.equal(reviewItems[0].id, 'rv-0');
  assert.equal(reviewItems[0].state, 'pending');
  assert.equal(reviewItems[0].timeSeconds, 352);
  assert.equal(reviewItems[0].title, '股份数量及第二份协议');
  assert.equal(reviewItems[1].id, 'rv-1');
  assert.equal(reviewItems[1].state, 'pending');
  assert.equal(reviewItems[1].timeSeconds, 3748);
  assert.equal(reviewItems[1].title, '每股价格与币种');

  const prompt = buildRefinementPrompt(
    { durationSeconds: 6552, audioFileName: 'test.wav' },
    [{ timeSeconds: 10, text: '测试发言内容' }]
  );
  assert.match(prompt, /## 核心结论/);
  assert.match(prompt, /## 听不清、无法确认或可能识别错误的内容/);

  const builtMd = buildStandardReportMarkdownFromSession({
    title: '标准结构生成校验',
    durationSeconds: 600,
    speakers: [{ id: 'spk-1', name: '发言人1' }],
    coreConclusions: [{ timeSeconds: 30, text: '拍板结论一', statementType: 'explicit' }],
    transcriptSegments: [{ timeSeconds: 30, speakerId: 'spk-1', text: '拍板结论一' }]
  });
  assert.match(builtMd, /# 标准结构生成校验/);
  assert.match(builtMd, /## 重要数据与时间节点/);
});

test('Milestone 6.4: 私有同音纠偏词库加载（缺失返回空数组，自定义规则生效）', () => {
  const missingRules = loadCustomCorrections(
    path.join(os.tmpdir(), `nonexistent-corrections-${Date.now()}.json`)
  );
  assert.deepEqual(missingRules, []);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-custom-corr-'));
  const dictPath = path.join(tmpDir, 'custom-corrections.json');
  try {
    fs.writeFileSync(
      dictPath,
      JSON.stringify([
        { from: '星云课记', to: '星云科技', category: '公司名', note: '示例自定义规则' },
        { from: '[unclosed', to: 'ignore-invalid-regex' }
      ]),
      'utf8'
    );
    const rules = loadCustomCorrections(dictPath);
    assert.equal(rules.length, 1);
    const corrected = applyDomainCorrections('歡迎調研星云课记的業務', rules);
    assert.match(corrected.text, /星云科技/);
    assert.equal(corrected.appliedNotes[0].category, '公司名');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
