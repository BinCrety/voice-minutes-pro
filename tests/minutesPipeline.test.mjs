import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyStatementType,
  runSecondPassVerification,
  MinutesPipeline
} from '../server/minutesPipeline.js';
import { generateObsidianMarkdown } from '../src/mockData.js';

test('Milestone 4: 三类观点定性分类器（明确陈述 vs 判断预测 vs 未确认推测）', () => {
  assert.equal(classifyStatementType('Q4 华东区核心预算正式锁定为 580 万元。', 0.95), 'explicit');
  assert.equal(classifyStatementType('我预计明年 Q1 转化率有望提升到 16.5% 左右。', 0.92), 'judgment');
  assert.equal(classifyStatementType('我猜法兰克福机房延迟大概在 180ms 以内，还没跑过压测。', 0.90), 'unconfirmed');
  assert.equal(classifyStatementType('深圳那个供应商名字背景太吵', 0.42), 'unconfirmed');
});

test('Milestone 4: Pass 1 (runSecondPassVerification) 对人名、公司名、日期、金额、比例、点位、结论做第二次核对，无法确认时标“听不清/待确认”', () => {
  const sampleSegments = [
    {
      timeSeconds: 120,
      speakerId: 'spk-1',
      confidence: 0.95,
      text: '今天正式拍板 Q4 华东预算锁定 580 万元，首期 200 万元在 12 月 5 日前到位，由张明远负责落实。'
    },
    {
      timeSeconds: 850,
      speakerId: 'spk-2',
      confidence: 0.41,
      isUnclear: true,
      text: '备用麦克风如果走深圳那家供应商【听不清 14:10】产线，预计转化率 16.5% 还是 12% 存在分歧。'
    }
  ];

  const { verificationEntities, unclearSegments } = runSecondPassVerification(sampleSegments);

  const cats = new Set(verificationEntities.map((e) => e.category));
  assert.ok(cats.has('金额'));
  assert.ok(cats.has('日期'));
  assert.ok(cats.has('比例/点位'));
  assert.ok(cats.has('公司名'));
  assert.ok(cats.has('人名'));
  assert.ok(cats.has('结论'));

  // 验证低置信度下的公司名被严格标为 inaudible（听不清），人名标为 pending（待确认）
  const companyEnt = verificationEntities.find((e) => e.category === '公司名');
  assert.equal(companyEnt.status, 'inaudible');
  assert.match(companyEnt.value, /听不清/);

  const personEnt = verificationEntities.find((e) => e.category === '人名');
  assert.equal(personEnt.status, 'pending');
  assert.match(personEnt.value, /待确认/);

  assert.equal(unclearSegments.length, 1);
});

test('Milestone 4: MinutesPipeline 100% 门禁拦截 + 全量通过后生成完整 10 大模块纪要与 Mermaid 跟进路线图', async () => {
  const pipeline = new MinutesPipeline();

  const segments = [
    { timeSeconds: 60, speakerId: 'spk-1', confidence: 0.96, text: '正式拍板 Q4 华东预算锁定 580 万元，12 月 5 日前拨付。' },
    { timeSeconds: 650, speakerId: 'spk-2', confidence: 0.92, text: '我判断明年 Q1 付费转化率预计从 11% 提升到 16.5%。' },
    { timeSeconds: 1100, speakerId: 'spk-2', confidence: 0.38, isUnclear: true, text: '深圳那家声学代工厂【听不清 18:20】下月搬迁可能会慢一周。' }
  ];

  // 1. 当切片未 100% 完成时，pipeline 必须直接拒绝总结
  await assert.rejects(
    async () => {
      await pipeline.generateFullMinutes({
        durationSeconds: 1200,
        chunks: [
          { index: 0, startSeconds: 0, endSeconds: 600, status: 'COMPLETED' },
          { index: 1, startSeconds: 600, endSeconds: 1200, status: 'PENDING' }
        ],
        transcriptSegments: segments
      });
    },
    /完整性门禁拦截/
  );

  // 2. 当 100% 切片均完成时，成功生成包含 10 大模块、三类定性与 Mermaid 图的完整纪要
  const fullSession = await pipeline.generateFullMinutes({
    title: 'Pipeline 端到端生成测试会',
    durationSeconds: 1200,
    chunks: [
      { index: 0, startSeconds: 0, endSeconds: 600, status: 'COMPLETED' },
      { index: 1, startSeconds: 600, endSeconds: 1200, status: 'COMPLETED' }
    ],
    speakers: [
      { id: 'spk-1', name: '发言人1', color: '#3b82f6' },
      { id: 'spk-2', name: '发言人2', color: '#10b981' }
    ],
    transcriptSegments: segments
  });

  assert.equal(fullSession.transcribedSeconds, 1200);
  assert.ok(fullSession.consensusList.length >= 1);
  assert.ok(fullSession.disagreements.length >= 1);
  assert.ok(fullSession.unclearSegments.length >= 1);
  assert.match(fullSession.followUpMermaid, /flowchart LR/);

  // 验证生成的 session 可无缝通过 Obsidian 10大模块 Markdown 导出
  const obsidianDoc = generateObsidianMarkdown(fullSession);
  assert.match(obsidianDoc.markdown, /1\. 会议基本信息/);
  assert.match(obsidianDoc.markdown, /10\. 听不清、无法确认或可能识别错误的内容/);
});
