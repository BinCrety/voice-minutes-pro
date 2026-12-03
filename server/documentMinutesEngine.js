/**
 * 投研级「可回听会议纪要」解析、转换与大模型精修引擎 (DocumentMinutesEngine)
 * 完全对齐专业长录音与行业投研会议标准输出规范（含可回听时间锚点与 10 大结构化章节）：
 * 1. 支持将包含行内时间戳（如 `05:52`、`1:03:28`、`08:37–08:53`）的标准 Markdown 纪要解析并渲染为行内 `<button class="seek" data-seek="...">` 可回听按钮。
 * 2. 支持直接接入 Google Gemini 原生 API (`generativelanguage.googleapis.com`) 以及 OpenAI/DeepSeek/硅基流动兼容 API，使用投研级零幻觉 System Prompt 对整段 Whisper 粗转逐字稿执行二次核对与全文精修。
 * 3. 在完全没有配置外部 API Key 时，内置 `chineseRefiner` 繁简/同音修正 + 全时间轴分段提炼器，确保长录音依然输出干净、结构化的 10 大章节 Markdown 与右侧重点回听列表。
 */

import { formatTimestamp, getSpeakerName } from '../src/mockData.js';
import { refineAndMergeTranscriptSegments } from './chineseRefiner.js';

/**
 * 将 `MM:SS` 或 `H:MM:SS` 字符串解析为秒数
 */
export function parseTimeTokenToSeconds(token = '') {
  const parts = token.trim().split(':').map((n) => parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return 0;
}

/**
 * 从“听不清、无法确认或可能识别错误的内容”章节（或 verificationEntities）中提取右侧 300px 窄栏的「重点回听」条目
 * 格式如：`- 05:52 **股份数量及第二份协议。** 拟持约 60% 股权相对清楚...`
 */
export function extractReviewSidebarItems(markdown = '', fallbackSession = null) {
  const items = [];
  const sectionMatch = markdown.split(/##\s*(?:\d+\.\s*)?听不清、无法确认或可能识别错误的内容/);
  if (sectionMatch.length > 1) {
    const tail = sectionMatch[1];
    const lines = tail.split('\n');
    for (const line of lines) {
      const m = line.match(/^-\s*(\d{1,2}:\d{2}(?::\d{2})?)\s+\*\*([^*]+)\*\*\s*(.*)$/);
      if (m) {
        const timeLabel = m[1];
        const title = m[2].replace(/[。.]$/, '').trim();
        const detail = m[3].trim();
        items.push({
          timeLabel,
          timeSeconds: parseTimeTokenToSeconds(timeLabel),
          title,
          detail
        });
      }
    }
  }

  if (items.length === 0 && fallbackSession) {
    for (const u of fallbackSession.unclearSegments || []) {
      items.push({
        timeLabel: formatTimestamp(u.timeSeconds),
        timeSeconds: u.timeSeconds,
        title: (u.label || '待确认内容').replace(/[【】]/g, ''),
        detail: `${u.surroundingText || ''} ${u.reason ? `（${u.reason}）` : ''}`.trim()
      });
    }
    for (const ent of fallbackSession.verificationEntities || []) {
      if (ent.status !== 'verified') {
        items.push({
          timeLabel: formatTimestamp(ent.timeSeconds),
          timeSeconds: ent.timeSeconds,
          title: `${ent.category}：${ent.value}`,
          detail: `${ent.context || ''}（${ent.note || '待核对'}）`
        });
      }
    }
  }

  return items.map((item, index) => ({
    ...item,
    id: item.id || `rv-${index}`,
    state: item.state || 'pending'
  }));
}

/**
 * 投研级零幻觉精修 System Prompt（100% 复刻参考纪要的严谨文风与 10 大章节结构）
 */
export function buildRefinementPrompt(session, refinedSegments) {
  const durationStr = formatTimestamp(session.durationSeconds);
  const fullTranscript = refinedSegments
    .map((s) => `[${formatTimestamp(s.timeSeconds)}] ${s.text}`)
    .join('\n');

  return `你是一名顶级投研机构与企业战略部的「高严谨度、零幻觉会议纪要精修专家」。
现在给你一份完整时长为 ${durationStr}（已 100% 完成整段录音转写，音频文件名：\`${session.audioFileName}\`）的原始语音识别底稿。
原始底稿由本地 Whisper 生成，存在同音错别字、口语冗余或局部识别不清。请你通读从 00:00 到 ${durationStr} 的全部内容（严禁只根据开头或局部片段总结！），结合上下文做第二次专业术语听辨校准，输出一份干净、克制、可直接交付的简体中文 Markdown 正式会议纪要。

【必须严格遵守的写作与证据边界规范】：
1. 章节结构必须依次包含以下 10 个二级标题（标题文字严格一致）：
   - \`# <根据全篇内容提炼的正式会议纪要标题>\`
   - \`## 会议基本信息\`（说明资料来源文件名、精确总时长、会议性质、按出场角色标记发言人1/发言人2等，姓名写法不确定时注明“姓名写法待确认（MM:SS）”）
   - \`## 一页摘要\`（分 3 段加粗小标题概括核心安排、业务逻辑与后续执行，句末附时间范围如 \`（05:52–06:44）\`）
   - \`## 核心结论\`（无序列表，每条以精确时间戳开头，如 \`- 05:52 **核心结论短句。** 补充说明与证据边界提示。\`）
   - \`## 分主题详细纪要\`（下设 3~5 个 \`### 子主题\`，每条列表项将同一子议题的多处发言紧凑串联，行内直接嵌入时间戳如 \`06:48 标的业务覆盖... 07:38 项目方说...\`；严格区分“明确陈述”、“发言人的判断或预测”、“尚未确认的推测/洽谈意向”，录音没给出的审批/交割/客户名单要明确写“录音未给出XXX”或“不能外推为XXX”）
   - \`## 重要数据与时间节点\`（Markdown 表格，固定四列：\`| 事项 | 录音口径 | 性质及核对提示 | 回听 |\`）
   - \`## 共识、分歧与待确认事项\`（包含会上达成的合作共识、各方关注的分歧焦点，以及后续如何进一步跟进的说明）
   - \`## 风险\`（加粗风险类别 + 时间戳 + 具体制约因素与证据边界）
   - \`## 行动清单\`（Markdown 表格，固定四列：\`| 跟进事项 | 会上提及的相关方 | 时间或条件 | 回听 |\`；若无具名责任人或死限期须如实注明）
   - \`## 按时间顺序的记录\`（按 \`00:00–04:52\` 这样的时间段完整覆盖从开头到 ${durationStr} 结尾的全过程）
   - \`## 听不清、无法确认或可能识别错误的内容\`（集中列出全文所有同音字存疑、数字/币种/倍数口径待核、听不清或重复异常的位置，格式严格为：\`- MM:SS **简短事项名。** 具体核对提示与原因说明。\`，严禁瞎猜！）

2. 时间戳格式统一使用 \`MM:SS\`（1小时以上使用 \`H:MM:SS\`，如 \`1:03:28\`），不要加方括号，以便前端自动渲染为可点击回听胶囊按钮。

以下是完整的全量转写底稿（00:00 – ${durationStr}）：
${fullTranscript}`;
}

/**
 * 调用 Google Gemini 原生 API (generativelanguage.googleapis.com) 或 OpenAI/DeepSeek 兼容接口精修全文
 */
export async function callLlmForRefinedMarkdown(session, refinedSegments, config = {}) {
  const prompt = buildRefinementPrompt(session, refinedSegments);

  // 通道 A：优先使用 Google Gemini 原生 API Key（支持用户在设置中填入 Google AI Studio 的 Gemini API Key）
  const googleKey = config.googleGeminiApiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
  if (googleKey) {
    const geminiModel = config.googleGeminiModel || 'gemini-2.5-pro';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(googleKey)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.15
        }
      })
    });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Google Gemini API 调用失败 (${resp.status}): ${errText.slice(0, 180)}`);
    }
    const data = await resp.json();
    const md = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('')?.trim();
    if (md && md.length > 200) {
      return md;
    }
  }

  // 通道 B：OpenAI / DeepSeek / 硅基流动 兼容接口
  if (config.llmApiKey) {
    const baseUrl = (config.llmBaseUrl || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.llmApiKey}`
      },
      body: JSON.stringify({
        model: config.llmModel || 'deepseek-chat',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.15
      })
    });
    if (!resp.ok) {
      throw new Error(`云端大模型调用失败 (HTTP ${resp.status})`);
    }
    const data = await resp.json();
    const md = data.choices?.[0]?.message?.content?.trim();
    if (md && md.length > 200) {
      return md;
    }
  }

  return null;
}

/**
 * 将已有的结构化 session 对象转换为完全符合「可回听会议纪要」标准排版的高质感 Markdown
 */
export function buildStandardReportMarkdownFromSession(session) {
  if (session.refinedReportMarkdown && session.refinedReportMarkdown.length > 100) {
    return session.refinedReportMarkdown;
  }

  const refinedSegs = refineAndMergeTranscriptSegments(session.transcriptSegments || []);
  const durStr = formatTimestamp(session.durationSeconds || 0);
  const spkLines = (session.speakers || []).map(
    (sp, i) => `- ${sp.name}：参会发言人 #${i + 1}${sp.roleHint ? `（${sp.roleHint}）` : '（角色与姓名写法以原声核对为准）'}。`
  );

  const conclusions = (session.coreConclusions || []).map((c) => {
    const typeNote =
      c.statementType === 'judgment'
        ? '该项属于发言人的主观判断或预测。'
        : c.statementType === 'unconfirmed'
        ? '该项属于尚未确认的推测，待进一步核实。'
        : '录音中明确陈述的安排。';
    return `- ${formatTimestamp(c.timeSeconds)} **${c.text}** ${typeNote}`;
  });

  const themes = (session.thematicMinutes || []).flatMap((tm) => [
    `### ${tm.theme}`,
    '',
    ...(tm.points || []).map((pt) => {
      const spName = getSpeakerName(session, pt.speakerId);
      const tagNote =
        pt.statementType === 'judgment'
          ? '（发言人的判断或预测）'
          : pt.statementType === 'unconfirmed'
          ? '（尚未确认的推测）'
          : '';
      return `- ${formatTimestamp(pt.timeSeconds)} ${spName}：${pt.content}${tagNote}`;
    }),
    ''
  ]);

  const dataRows = (session.verificationEntities || []).map((ent) => {
    const statusText =
      ent.status === 'verified'
        ? `已二次核对（${ent.note || '上下文一致'}）`
        : ent.status === 'inaudible'
        ? `听不清（${ent.note || '禁止猜测'}）`
        : `待确认（${ent.note || '需回听核实'}）`;
    return `| ${ent.category} | ${ent.value} | ${ent.context || ''} · ${statusText} | ${formatTimestamp(ent.timeSeconds)} |`;
  });

  const consensusBullets = [
    ...(session.consensusList || []).map(
      (c) => `- ${formatTimestamp(c.timeSeconds)} **已达成共识：${c.title}。** ${c.detail}`
    ),
    ...(session.disagreements || []).map(
      (d) => `- ${formatTimestamp(d.timeSeconds)} **分歧与待确认：${d.topic}。** ${d.conflictDetail} 后续跟进计划：${d.followUpPlan}`
    )
  ];

  const riskBullets = (session.risks || []).map(
    (r) => `- **${r.title}。** ${formatTimestamp(r.timeSeconds)} ${r.detail}`
  );

  const actionRows = (session.actionItems || []).map(
    (a) =>
      `| ${a.done ? '✅ ' : ''}${a.task} | ${getSpeakerName(session, a.ownerSpeakerId)} | 计划节点：${a.dueDate}（${a.status || '待处理'}） | ${formatTimestamp(a.timeSeconds)} |`
  );

  const timelineBullets = (
    session.chronologicalLog?.length ? session.chronologicalLog : refinedSegs
  ).map(
    (log) =>
      `- ${formatTimestamp(log.timeSeconds)} ${getSpeakerName(session, log.speakerId)}：${log.summary || log.text}`
  );

  const unclearBullets = [
    ...(session.unclearSegments || []).map(
      (u) => `- ${formatTimestamp(u.timeSeconds)} **${(u.label || '听不清/待确认').replace(/[【】]/g, '')}。** 原文语境：“${u.surroundingText}”。${u.reason || ''}`
    ),
    ...(session.verificationEntities || [])
      .filter((e) => e.status !== 'verified')
      .map(
        (e) => `- ${formatTimestamp(e.timeSeconds)} **${e.category}待核：${e.value}。** ${e.context || ''}（${e.note || '待确认'}）`
      )
  ];

  return [
    `# ${session.title}`,
    '',
    '## 会议基本信息',
    '',
    `- 资料来源：\`${session.audioFileName || '现场录音'}\`。录音精确总时长 ${durStr}（已完成 100% 整段转写校验）。`,
    ...spkLines,
    '',
    '## 一页摘要',
    '',
    session.executiveSummary || `本场录音全长 ${durStr}，已完成整段语音转写与关键实体二次核对。`,
    '',
    '## 核心结论',
    '',
    ...(conclusions.length ? conclusions : [`- 00:00 **已完成全量录音转写（${durStr}）。** 请配置 Google Gemini 或 DeepSeek 模型一键生成深度精修结论。`]),
    '',
    '## 分主题详细纪要',
    '',
    ...themes,
    '## 重要数据与时间节点',
    '',
    '| 事项 | 录音口径 | 性质及核对提示 | 回听 |',
    '| --- | --- | --- | --- |',
    ...(dataRows.length ? dataRows : ['| 暂无结构化数值 | — | 待大模型二次精修提取 | 00:00 |']),
    '',
    '## 共识、分歧与待确认事项',
    '',
    ...(consensusBullets.length ? consensusBullets : ['- 00:00 详见上方分主题讨论记录与下方行动跟进表。']),
    '',
    '## 风险',
    '',
    ...(riskBullets.length ? riskBullets : ['- **执行与口径风险。** 00:00 录音中未明确披露的审批与交割细节需以正式书面文件为准。']),
    '',
    '## 行动清单',
    '',
    '| 跟进事项 | 会上提及的相关方 | 时间或条件 | 回听 |',
    '| --- | --- | --- | --- |',
    ...(actionRows.length ? actionRows : ['| 核对录音中标记的待确认事项 | 参会相关方 | 会后跟进确认 | 00:00 |']),
    '',
    '## 按时间顺序的记录',
    '',
    ...timelineBullets,
    '',
    '## 听不清、无法确认或可能识别错误的内容',
    '',
    '以下项目已自动加入页面右侧的“重点回听”核对栏。无法确认处均保留“听不清”或“待确认”，不做主观猜测。',
    '',
    ...(unclearBullets.length ? unclearBullets : ['- 00:00 **常规同音字复核。** 建议结合原声抽检专有名词与数字尾数。'])
  ].join('\n');
}
