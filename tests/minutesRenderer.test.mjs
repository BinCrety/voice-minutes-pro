import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  parseTimeToSeconds,
  formatTime,
  inlineHtml,
  classifyEpistemic,
  renderMinutesMarkdown
} from '../src/minutesRenderer.js';

test('Step 2: parseTimeToSeconds 与 formatTime 双向往返正确', () => {
  assert.equal(parseTimeToSeconds('05:52'), 352);
  assert.equal(parseTimeToSeconds('1:03:28'), 3808);
  assert.equal(formatTime(352), '05:52');
  assert.equal(formatTime(3808), '1:03:28');
  assert.equal(formatTime(parseTimeToSeconds('08:37')), '08:37');
  assert.equal(formatTime(parseTimeToSeconds('1:49:12')), '1:49:12');
});

test('Step 2: classifyEpistemic 三类观点定性分类', () => {
  assert.equal(classifyEpistemic('估值币种和净资产口径待核对。'), 'unconfirmed');
  assert.equal(classifyEpistemic('高速模块约 25%–30% 是毛利率目标。'), 'judgment');
  assert.equal(classifyEpistemic('现金收购约 60% 股权，优先实现控股。'), 'fact');
});

test('Step 2: renderMinutesMarkdown 渲染章节、折叠状态、表格与行内时间胶囊', () => {
  const fixture = `# 测试会议纪要

## 会议基本信息

- 资料来源：\`test.wav\`，总时长 1:49:12（00:12）。

## 核心结论

- 05:52 **现金收购约 60% 股权，优先实现控股。**
- 1:03:28 **并购贷款仍在洽谈。** 该项预计仍需后续审批。

## 重要数据与时间节点

| 事项 | 口径 | 提示 | 回听 |
| --- | --- | --- | --- |
| 项目估值 | 41.25 亿 | 币种待核 | 08:37–08:53 |

## 听不清、无法确认或可能识别错误的内容

- 05:52 **股份数量。** 约 1.23 亿的单位待确认。
- 1:02:28 **每股价格。** 两次转写均辨到两块六毛附近。
`;

  const res = renderMinutesMarkdown(fixture);
  assert.equal(res.toc.length, 4);
  const unclearToc = res.toc.find((t) => t.title.includes('听不清'));
  assert.ok(unclearToc);
  assert.equal(unclearToc.collapsed, true);
  assert.equal(unclearToc.count, 2);

  assert.ok(res.seekCount >= 5, `期望 seekCount >= 5，实际 ${res.seekCount}`);
  assert.match(res.html, /data-seek="352"/);
  assert.match(res.html, /data-seek="3808"/);
  assert.match(res.html, /core-conclusion/);
  assert.match(res.html, /collapse-toggle/);
  assert.match(res.html, /data-table/);

  const inline = inlineHtml('引用 `test` 和 **结论** 08:37–08:53');
  assert.match(inline, /<code>test<\/code>/);
  assert.match(inline, /<strong>结论<\/strong>/);
  assert.match(inline, /data-seek="517"/);
  assert.match(inline, /data-seek="533"/);
});

test('Step 2: 若存在 /tmp/ref_minutes.md，校验完整 10 章纪要目录与百处以上回听胶囊', (t) => {
  if (!fs.existsSync('/tmp/ref_minutes.md')) {
    t.skip('/tmp/ref_minutes.md 不存在，跳过参考文件附加校验');
    return;
  }
  const refMd = fs.readFileSync('/tmp/ref_minutes.md', 'utf-8');
  const res = renderMinutesMarkdown(refMd);
  assert.ok(res.toc.length >= 10, `期望 toc >= 10，实际 ${res.toc.length}`);
  assert.ok(res.seekCount >= 100, `期望 seekCount >= 100，实际 ${res.seekCount}`);
});
