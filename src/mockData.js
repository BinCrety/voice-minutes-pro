/**
 * 核心领域逻辑与模拟数据 (Mac 录音转文字与深度会议纪要工作台 MVP Demo)
 * 包含：
 * 1. 时长完整性门禁校验 (validateTranscriptCoverage)
 * 2. 发言人全局重命名 (renameSpeakerInSession)
 * 3. 二次核对状态更新 (updateVerificationEntity)
 * 4. Obsidian 原生 Markdown 生成器 (generateObsidianMarkdown)
 * 5. 多场长会议/播客完整模拟数据集 (MOCK_SESSIONS)
 */

export function formatTimestamp(seconds) {
  const sec = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const remSecs = sec % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(remSecs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(remSecs).padStart(2, '0')}`;
}

/**
 * 铁律1：先确认录音时长，再完成整段转写；不得只根据开头或片段总结。
 * 检查转写覆盖率是否达到 100%
 */
export function validateTranscriptCoverage(session) {
  if (!session || !session.durationSeconds || session.durationSeconds <= 0) {
    return {
      isComplete: false,
      coveragePercent: 0,
      canGenerateMinutes: false,
      reason: '尚未确认录音总时长'
    };
  }
  const transcribedSeconds = Math.min(
    session.durationSeconds,
    Math.max(0, session.transcribedSeconds ?? 0)
  );
  const coveragePercent = Math.round((transcribedSeconds / session.durationSeconds) * 100);
  const isComplete = coveragePercent >= 100;

  return {
    isComplete,
    coveragePercent,
    totalDurationFormatted: formatTimestamp(session.durationSeconds),
    transcribedDurationFormatted: formatTimestamp(transcribedSeconds),
    canGenerateMinutes: isComplete,
    reason: isComplete
      ? `已完成 100% 整段转写 (${formatTimestamp(session.durationSeconds)})，完整性校验通过`
      : `当前仅转写 ${coveragePercent}% (${formatTimestamp(transcribedSeconds)} / ${formatTimestamp(session.durationSeconds)})，已拦截总结：禁止仅根据开头或片段生成纪要`
  };
}

/**
 * 获取发言人显示名称（默认使用“发言人1、发言人2”，重命名后显示真实姓名）
 */
export function getSpeakerName(session, speakerId) {
  const sp = session.speakers.find((s) => s.id === speakerId);
  return sp ? sp.name : speakerId;
}

/**
 * 全局重命名发言人（同步更新发言人列表）
 */
export function renameSpeakerInSession(session, speakerId, newName) {
  const trimmed = (newName || '').trim();
  if (!trimmed) return session;
  return {
    ...session,
    speakers: session.speakers.map((s) =>
      s.id === speakerId ? { ...s, name: trimmed, isCustomName: true } : s
    )
  };
}

/**
 * 二次核对中心：确认或修正人名、公司名、日期、金额、比例、点位、结论
 */
export function updateVerificationEntity(session, entityId, updates) {
  return {
    ...session,
    verificationEntities: session.verificationEntities.map((item) =>
      item.id === entityId ? { ...item, ...updates } : item
    )
  };
}

/**
 * 切换行动清单完成状态
 */
export function toggleActionItemStatus(session, actionId) {
  return {
    ...session,
    actionItems: session.actionItems.map((item) => {
      if (item.id !== actionId) return item;
      const nextDone = !item.done;
      return {
        ...item,
        done: nextDone,
        status: nextDone ? '已完成' : '待处理'
      };
    })
  };
}

/**
 * 生成深度适配 Obsidian 的 Markdown 文档
 * 包含：YAML Frontmatter、Callouts 共识/分歧卡片、Mermaid 后续跟进路线图、10大标准模块（或自定义结构）、Obsidian Tasks 待办
 */
export function generateObsidianMarkdown(session, options = {}) {
  const useWikiLinks = options.useWikiLinks !== false;
  const vaultFolder = options.vaultFolder || '01-Meetings';
  const wrapLink = (text) => (useWikiLinks ? `[[${text}]]` : text);

  const coverage = validateTranscriptCoverage(session);
  const speakerNames = session.speakers.map((s) => wrapLink(s.name));
  const pendingTasksCount = session.actionItems.filter((a) => !a.done).length;
  const unverifiedItems = session.verificationEntities.filter(
    (e) => e.status !== 'verified'
  );

  const tagLabelMap = {
    explicit: '🟢 [明确陈述]',
    judgment: '🔵 [判断/预测]',
    unconfirmed: '🟠 [未确认推测]'
  };

  const lines = [
    '---',
    `title: "${session.title}"`,
    `date: ${session.date}`,
    `duration: "${formatTimestamp(session.durationSeconds)}"`,
    `coverage: "${coverage.coveragePercent}%"`,
    `engine: "${session.engineMode === 'local' ? '本地 Whisper Large-v3' : '云端 Whisper API'}"`,
    `speakers: [${session.speakers.map((s) => `"${wrapLink(s.name)}"`).join(', ')}]`,
    `consensus_count: ${session.consensusList.length}`,
    `pending_tasks: ${pendingTasksCount}`,
    `unverified_count: ${unverifiedItems.length + session.unclearSegments.length}`,
    `tags: [meeting, 录音转文字, 目标跟进]`,
    '---',
    '',
    `# ${session.title}`,
    '',
    `> [!info] 📋 1. 会议基本信息`,
    `> - **录音总时长**：\`${formatTimestamp(session.durationSeconds)}\`（完整性校验：**${coverage.coveragePercent}% 整段转写完成**）`,
    `> - **会议日期**：${session.date}`,
    `> - **参会发言人**：${speakerNames.join('、')}`,
    `> - **音频来源**：\`${session.audioFileName}\``,
    '',
    `## 📄 2. 一页摘要 (Executive Summary)`,
    session.executiveSummary,
    '',
    `## 🎯 3. 核心结论`,
    ...session.coreConclusions.map(
      (c, idx) =>
        `${idx + 1}. **${c.text}** — *${wrapLink(getSpeakerName(session, c.speakerId))}* \`[${formatTimestamp(c.timeSeconds)}]\` ${tagLabelMap[c.statementType] || ''}`
    ),
    '',
    `## 🤝 6. 共识、分歧与后续跟进路线图 (Obsidian 目标管理视图)`,
    '',
    `> [!success] 🟢 本次达成核心共识 (${session.consensusList.length} 项)`,
    ...session.consensusList.map(
      (item, i) =>
        `> ${i + 1}. **${item.title}**：${item.detail} (\`${formatTimestamp(item.timeSeconds)}\` · ${tagLabelMap[item.statementType]})`
    ),
    '',
    `> [!warning] 🟠 分歧与待确认事项 (${session.disagreements.length} 项)`,
    ...session.disagreements.map(
      (d, i) =>
        `> ${i + 1}. **${d.topic}**：${d.conflictDetail} ➡️ **后续验证**：${d.followUpPlan} (\`${formatTimestamp(d.timeSeconds)}\`)`
    ),
    '',
    `### 📈 从共识到行动：后续跟进路线图`,
    '```mermaid',
    session.followUpMermaid.trim(),
    '```',
    '',
    `## ✅ 8. 行动清单 (Obsidian Tasks 格式)`,
    ...session.actionItems.map((act) => {
      const checkbox = act.done ? '[x]' : '[ ]';
      const owner = wrapLink(getSpeakerName(session, act.ownerSpeakerId));
      const priorityIcon = act.priority === 'P0' ? '⏫' : act.priority === 'P1' ? '🔼' : '🔽';
      return `- ${checkbox} ${act.task} 👤 ${owner} ${priorityIcon} 📅 ${act.dueDate} ⏱️ \`[${formatTimestamp(act.timeSeconds)}]\` *(关联共识: ${act.linkedConsensus})*`;
    }),
    '',
    `## 🗂️ 4. 分主题详细纪要 (严格区分陈述/判断/未确认推测)`,
    ...session.thematicMinutes.flatMap((topic) => [
      `### ${topic.theme} \`[${topic.timeRange}]\``,
      ...topic.points.map(
        (pt) =>
          `- ${tagLabelMap[pt.statementType]} **${wrapLink(getSpeakerName(session, pt.speakerId))}**：${pt.content} \`[${formatTimestamp(pt.timeSeconds)}]\``
      ),
      ''
    ]),
    `## 📊 5. 重要数据与时间节点 (经二次核对)`,
    '| 类别 | 识别内容/数值 | 业务含义与上下文 | 发言人 | 录音时间 | 二次核对状态 |',
    '| :--- | :--- | :--- | :--- | :--- | :--- |',
    ...session.verificationEntities.map((ent) => {
      const statusBadge =
        ent.status === 'verified'
          ? '✅ 已核对确认'
          : ent.status === 'inaudible'
          ? '❓ 听不清'
          : '⚠️ 待确认';
      return `| ${ent.category} | **${ent.value}** | ${ent.context} | ${wrapLink(getSpeakerName(session, ent.speakerId))} | \`[${formatTimestamp(ent.timeSeconds)}]\` | ${statusBadge} |`;
    }),
    '',
    `## ⚠️ 7. 风险提示`,
    ...session.risks.map(
      (r, i) =>
        `${i + 1}. **${r.title}**：${r.detail} — *${wrapLink(getSpeakerName(session, r.speakerId))}* \`[${formatTimestamp(r.timeSeconds)}]\` (${tagLabelMap[r.statementType]})`
    ),
    '',
    `## ⏱️ 9. 按时间顺序的详细记录 (Timeline)`,
    ...session.chronologicalLog.map(
      (log) =>
        `- **\`[${formatTimestamp(log.timeSeconds)}]\`** **${wrapLink(getSpeakerName(session, log.speakerId))}** (${tagLabelMap[log.statementType]})：${log.summary}`
    ),
    '',
    `> [!danger] ❓ 10. 听不清、无法确认或可能识别错误的内容（严禁猜测专章）`,
    ...session.unclearSegments.map(
      (u, idx) =>
        `> ${idx + 1}. **\`[${formatTimestamp(u.timeSeconds)}]\`** (${wrapLink(getSpeakerName(session, u.speakerId))})：**${u.label}** — 原文语境：“*${u.surroundingText}*” （原因：${u.reason}）`
    ),
    ''
  ];

  return {
    filePath: `${vaultFolder}/${session.date}-${session.title.replace(/[\\/:*?"<>|]/g, '_')}.md`,
    obsidianUri: `obsidian://open?vault=MyObsidianVault&file=${encodeURIComponent(`${vaultFolder}/${session.date}-${session.title}`)}`,
    markdown: lines.join('\n')
  };
}

/**
 * 模拟会议与播客数据集
 */
export const MOCK_SESSIONS = [
  {
    id: 'session-q4-strategy',
    title: '2026 Q4 华东渠道预算与产品上线评审会',
    type: '企业战略会议',
    date: '2026-11-28',
    audioFileName: '20261128_Q4_EastChina_Strategy_Review.m4a',
    durationSeconds: 3740, // 01:02:20 (62分20秒长语音)
    transcribedSeconds: 3740, // 默认 100% 完整转写
    engineMode: 'local', // 'local' | 'cloud'
    structureTemplate: 'default-10', // 'default-10' | 'custom-okr'
    speakers: [
      { id: 'spk-1', defaultLabel: '发言人1', name: '发言人1', roleHint: '疑似主持/业务负责人', color: '#3b82f6', isCustomName: false },
      { id: 'spk-2', defaultLabel: '发言人2', name: '发言人2', roleHint: '疑似研发/交付负责人', color: '#10b981', isCustomName: false },
      { id: 'spk-3', defaultLabel: '发言人3', name: '发言人3', roleHint: '疑似财务/商务代表', color: '#f59e0b', isCustomName: false }
    ],
    executiveSummary:
      '本次会议完整历时 01:02:20，围绕 Q4 华东区渠道投放预算、AI 语音硬件 V2.4 固件上线节点以及代理商返点比例展开全量评审。会上明确拍板将 Q4 华东专项预算锁定在 580 万元，并定于 12 月 15 日正式发布 V2.4 版本；针对华南二级代理商的阶梯返点比例以及 34:18 处录音背景杂音导致的供应商名称仍存在分歧与待确认项，已拆解为 4 项后续跟进任务并绑定责任人。',
    coreConclusions: [
      {
        id: 'cc-1',
        text: 'Q4 华东区核心渠道预算正式锁定为 580 万元，首期款 200 万元于 12 月 5 日前拨付。',
        speakerId: 'spk-1',
        timeSeconds: 512,
        statementType: 'explicit'
      },
      {
        id: 'cc-2',
        text: 'V2.4 离线降噪固件定于 12 月 15 日全量上线，灰度测试覆盖率不低于 25%。',
        speakerId: 'spk-2',
        timeSeconds: 1420,
        statementType: 'explicit'
      },
      {
        id: 'cc-3',
        text: '预计新固件上线后 Q1 付费转化率有望从 11.2% 提升至 16.5% 左右。',
        speakerId: 'spk-1',
        timeSeconds: 2190,
        statementType: 'judgment'
      }
    ],
    consensusList: [
      {
        id: 'con-1',
        title: '锁定华东区 Q4 渠道总预算 580 万元',
        detail: '财务与业务双方确认 Q4 华东直营与核心代理总投入封顶 580 万元，不再追加预算外开支。',
        speakerIds: ['spk-1', 'spk-3'],
        timeSeconds: 512,
        statementType: 'explicit',
        keyMetric: '580 万元'
      },
      {
        id: 'con-2',
        title: '12 月 15 日上线 V2.4 固件（灰度 ≥ 25%）',
        detail: '研发在 12 月 8 日完成冻结，经过 7 天 25% 灰度验证后于 12 月 15 日正式全量推送。',
        speakerIds: ['spk-1', 'spk-2'],
        timeSeconds: 1420,
        statementType: 'explicit',
        keyMetric: '12月15日 / 25%'
      },
      {
        id: 'con-3',
        title: '合同毛利率底线维持 38% 红线',
        detail: '所有新签渠道包销协议综合毛利率不得跌破 38%，低于该点位需走特批流程。',
        speakerIds: ['spk-3'],
        timeSeconds: 2810,
        statementType: 'explicit',
        keyMetric: '毛利率 ≥ 38%'
      }
    ],
    disagreements: [
      {
        id: 'dis-1',
        topic: '二级代理商返点比例（12% vs 15%）',
        conflictDetail: '发言人1 建议给到 15% 冲刺年底销量；发言人3 认为超过 12% 会击穿 38% 毛利红线。',
        followUpPlan: '12 月 4 日前由财务拉取近三个月阶梯返点测算表后再拍板。',
        timeSeconds: 2945,
        statementType: 'judgment'
      },
      {
        id: 'dis-2',
        topic: '海外云转写备用节点选型未决',
        conflictDetail: '发言人2 推测法兰克福节点延迟可能低于 180ms，但尚未拿到实测压测报告。',
        followUpPlan: '12 月 10 日前补齐 100 路并发压测数据。',
        timeSeconds: 3390,
        statementType: 'unconfirmed'
      }
    ],
    followUpMermaid: `flowchart LR
    C1["🤝 共识1：华东预算锁定 580万 [08:32]"] --> A1["📌 12-05前：拨付首期 200万 (发言人3)"]
    C2["🤝 共识2：12-15 上线 V2.4 [23:40]"] --> A2["📌 12-08前：开启 25% 灰度测试 (发言人2)"]
    D1["⚡ 分歧：代理返点 12% vs 15% [49:05]"] --> A3["📌 12-04前：输出毛利阶梯测算表 (发言人3)"]
    U1["❓ 待确认：34:18 听不清供应商名"] --> A4["📌 12-02前：重听原声核实法务合同 (发言人1)"]
    A1 & A2 & A3 & A4 --> M["🎯 12月15日：Q4 渠道合同签署 & V2.4 正式发版"]`,
    actionItems: [
      {
        id: 'act-1',
        task: '完成华东区首期 200 万元渠道款项拨付审批',
        ownerSpeakerId: 'spk-3',
        dueDate: '2026-12-05',
        priority: 'P0',
        status: '待处理',
        done: false,
        timeSeconds: 512,
        linkedConsensus: '锁定华东区 Q4 渠道总预算 580 万元'
      },
      {
        id: 'act-2',
        task: '输出 12% 与 15% 返点比例对 38% 毛利红线的敏感度测算表',
        ownerSpeakerId: 'spk-3',
        dueDate: '2026-12-04',
        priority: 'P0',
        status: '待处理',
        done: false,
        timeSeconds: 2945,
        linkedConsensus: '合同毛利率底线维持 38% 红线'
      },
      {
        id: 'act-3',
        task: '完成 V2.4 离线降噪固件封版并启动 25% 用户灰度推送',
        ownerSpeakerId: 'spk-2',
        dueDate: '2026-12-08',
        priority: 'P1',
        status: '进行中',
        done: false,
        timeSeconds: 1420,
        linkedConsensus: '12 月 15 日上线 V2.4 固件（灰度 ≥ 25%）'
      },
      {
        id: 'act-4',
        task: '核实录音 34:18 处因咳嗽噪音听不清的深圳声学供应商全称',
        ownerSpeakerId: 'spk-1',
        dueDate: '2026-12-02',
        priority: 'P1',
        status: '待处理',
        done: false,
        timeSeconds: 2058,
        linkedConsensus: '二次核对存疑清单闭环'
      }
    ],
    verificationEntities: [
      {
        id: 'ent-1',
        category: '金额',
        value: '580 万元（首期 200 万元）',
        rawSpoken: '五百八十万 / 首期两百万',
        context: 'Q4 华东区渠道总预算封顶金额及首期拨付款',
        speakerId: 'spk-1',
        timeSeconds: 512,
        status: 'verified', // 'verified' | 'pending' | 'inaudible'
        note: '前后文 08:32 与 52:10 两次提及数值一致，已交叉核对无误'
      },
      {
        id: 'ent-2',
        category: '日期',
        value: '2026-12-15（灰度节点 2026-12-08）',
        rawSpoken: '十二月十五号正式发、十二月八号灰度',
        context: 'V2.4 离线降噪固件灰度与全量发版时间节点',
        speakerId: 'spk-2',
        timeSeconds: 1420,
        status: 'verified',
        note: '已核对日历排期一致'
      },
      {
        id: 'ent-3',
        category: '比例/点位',
        value: '毛利率底线 38.0% / 预测转化率 16.5%',
        rawSpoken: '三十八个点毛利 / 十六点五转化',
        context: '财务毛利红线指标（明确陈述）与 Q1 转化率预测（主观判断）',
        speakerId: 'spk-3',
        timeSeconds: 2810,
        status: 'verified',
        note: '已区分既定红线点位与预测指标'
      },
      {
        id: 'ent-4',
        category: '公司名',
        value: '【听不清 / 待确认：疑似“深圳声科智联”】',
        rawSpoken: '深圳那个…（背景咳嗽声）…声科那边',
        context: '麦克风阵列贴片代工备选供应商名称',
        speakerId: 'spk-2',
        timeSeconds: 2058,
        status: 'inaudible',
        note: '34:18 处被现场开关门与咳嗽声掩盖，声学置信度 0.31，禁止猜测'
      },
      {
        id: 'ent-5',
        category: '比例/点位',
        value: '二级代理返点 12% vs 15%（待确认）',
        rawSpoken: '十二个点还是十五个点还没定死',
        context: '华南及华东二级分销阶梯返点上限',
        speakerId: 'spk-3',
        timeSeconds: 2945,
        status: 'pending',
        note: '会上存在分歧未最终拍板，标记为待确认'
      },
      {
        id: 'ent-6',
        category: '人名',
        value: '陈明远（华东大区总监）【待确认字形】',
        rawSpoken: '陈明远 / 陈鸣远',
        context: '负责跟进苏州与杭州渠道签约的对接人',
        speakerId: 'spk-1',
        timeSeconds: 890,
        status: 'pending',
        note: '同音字“明/鸣”待与花名册二次核对'
      }
    ],
    thematicMinutes: [
      {
        theme: '议题一：Q4 华东区渠道预算与拨付节奏',
        timeRange: '00:00 - 18:45',
        points: [
          {
            speakerId: 'spk-1',
            timeSeconds: 125,
            statementType: 'explicit',
            content: '复盘 Q3 华东区实际回款 1420 万元，完成率为 104%，渠道库存周转天数为 22 天。'
          },
          {
            speakerId: 'spk-1',
            timeSeconds: 512,
            statementType: 'explicit',
            content: '明确 Q4 华东渠道总预算定为 580 万元，其中 200 万元首期款在 12 月 5 日前到位，重点覆盖杭州、苏州、南京三城。'
          },
          {
            speakerId: 'spk-1',
            timeSeconds: '890',
            timeSeconds: 890,
            statementType: 'explicit',
            content: '华东线下渠道具体签约落地由陈明远（同音字待确认）统筹负责。'
          }
        ]
      },
      {
        theme: '议题二：V2.4 离线降噪固件发版计划与供应链核查',
        timeRange: '18:46 - 42:10',
        points: [
          {
            speakerId: 'spk-2',
            timeSeconds: 1420,
            statementType: 'explicit',
            content: 'V2.4 固件已解决 60 分钟以上长录音内存抖动问题，定于 12 月 8 日开启 25% 灰度，12 月 15 日全量发布。'
          },
          {
            speakerId: 'spk-2',
            timeSeconds: 2058,
            statementType: 'unconfirmed',
            content: '提及备选驻极体麦克风模组交期可能受【听不清 34:18，疑似深圳某供应商】产线搬迁影响，需会后核实。'
          },
          {
            speakerId: 'spk-1',
            timeSeconds: 2190,
            statementType: 'judgment',
            content: '个人判断 V2.4 长语音纪要功能上线后，明年 Q1 专业版付费转化率预计能从 11.2% 拉升到 16.5% 左右。'
          }
        ]
      },
      {
        theme: '议题三：财务毛利红线、返点分歧与尾段风险复盘',
        timeRange: '42:11 - 01:02:20',
        points: [
          {
            speakerId: 'spk-3',
            timeSeconds: 2810,
            statementType: 'explicit',
            content: '重申集团财务铁律：Q4 所有硬件加订阅捆绑包的综合毛利率不得低于 38.0%。'
          },
          {
            speakerId: 'spk-3',
            timeSeconds: 2945,
            statementType: 'judgment',
            content: '认为如果将二级代理返点提高到 15%，会直接吞噬 3.4 个点的净利，主张维持 12% 基准线。'
          },
          {
            speakerId: 'spk-2',
            timeSeconds: 3390,
            statementType: 'unconfirmed',
            content: '推测海外法兰克福备用转写节点平均延迟在 180ms 以内，但目前尚无压测数据支撑。'
          },
          {
            speakerId: 'spk-1',
            timeSeconds: 3690,
            statementType: 'explicit',
            content: '在会议尾声（61分30秒）汇总敲定 4 项行动清单，要求 12 月 4 日前完成返点测算闭环。'
          }
        ]
      }
    ],
    risks: [
      {
        id: 'risk-1',
        title: '供应链备选厂家交期不明风险',
        detail: '34:18 处提及的深圳声学模组供应商名称听不清且产线搬迁影响尚未评估，可能导致 Q1 首批备货延误。',
        speakerId: 'spk-2',
        timeSeconds: 2058,
        statementType: 'unconfirmed'
      },
      {
        id: 'risk-2',
        title: '高返点冲击 38% 毛利红线风险',
        detail: '若按 15% 返点执行且未做阶梯销量对赌，单台综合毛利可能下滑至 35.2%。',
        speakerId: 'spk-3',
        timeSeconds: 2945,
        statementType: 'judgment'
      }
    ],
    chronologicalLog: [
      { timeSeconds: 125, speakerId: 'spk-1', statementType: 'explicit', summary: '通报 Q3 华东回款 1420 万元（完成率 104%）。' },
      { timeSeconds: 512, speakerId: 'spk-1', statementType: 'explicit', summary: '拍板 Q4 华东渠道预算锁定 580 万元，12 月 5 日前拨付首期 200 万元。' },
      { timeSeconds: 890, speakerId: 'spk-1', statementType: 'explicit', summary: '指定陈明远（字形待确认）负责华东三城渠道签约。' },
      { timeSeconds: 1420, speakerId: 'spk-2', statementType: 'explicit', summary: '确认 V2.4 固件 12 月 8 日 25% 灰度，12 月 15 日正式全量上线。' },
      { timeSeconds: 2058, speakerId: 'spk-2', statementType: 'unconfirmed', summary: '提及深圳某声学供应商【听不清】可能存在产线搬迁交期风险。' },
      { timeSeconds: 2190, speakerId: 'spk-1', statementType: 'judgment', summary: '预测 V2.4 上线后 Q1 付费转化率可由 11.2% 升至 16.5%。' },
      { timeSeconds: 2810, speakerId: 'spk-3', statementType: 'explicit', summary: '明确 Q4 渠道合同综合毛利率底线为 38.0%。' },
      { timeSeconds: 2945, speakerId: 'spk-3', statementType: 'judgment', summary: '就二级代理返点 12% vs 15% 展开争论，约定 12 月 4 日前出测算表。' },
      { timeSeconds: 3390, speakerId: 'spk-2', statementType: 'unconfirmed', summary: '推测法兰克福节点延迟 < 180ms（尚未压测确认）。' },
      { timeSeconds: 3690, speakerId: 'spk-1', statementType: 'explicit', summary: '会议最后 1 分钟收口确认 4 项跟进待办与截止时间。' }
    ],
    unclearSegments: [
      {
        id: 'unc-1',
        timeSeconds: 2058,
        speakerId: 'spk-2',
        label: '【听不清：疑似“深圳声科智联”】',
        surroundingText: '备用麦阵列如果走深圳那个【听不清 34:18】的产线，下个月搬迁可能会慢一周。',
        reason: '现场背景出现剧烈咳嗽与关门声，信噪比过低（置信度 0.31），严禁模型猜测。'
      },
      {
        id: 'unc-2',
        timeSeconds: 890,
        speakerId: 'spk-1',
        label: '【待确认同音人名：陈明远 / 陈鸣远】',
        surroundingText: '苏州和杭州的五家核心代理协议，让【陈明远（待确认）】这周五前带队去签。',
        reason: '首次出现的人名，普通话同音字无法仅凭语音唯一确定，需与通讯录比对。'
      },
      {
        id: 'unc-3',
        timeSeconds: 3390,
        speakerId: 'spk-2',
        label: '【尚未确认的推测：法兰克福节点延迟 < 180ms】',
        surroundingText: '我估计切到法兰克福机房的话，端到端延迟大概能压在 180 毫秒以内吧，还没跑过真实压测。',
        reason: '发言人使用了“我估计、还没跑过压测”等明显不确定表述，归入未确认推测。'
      }
    ],
    transcriptSegments: [
      {
        id: 'seg-1',
        timeSeconds: 125,
        speakerId: 'spk-1',
        statementType: 'explicit',
        text: '各位好，我们先对齐一下录音时长，今天这场评审预计一个小时左右。先看 Q3 的既定数据：华东大区 Q3 实际回款是 1420 万元，预算完成率 104%，渠道库存周转天数控制在 22 天。',
        highlights: ['1420 万元', '104%', '22 天']
      },
      {
        id: 'seg-2',
        timeSeconds: 512,
        speakerId: 'spk-1',
        statementType: 'explicit',
        text: '基于 Q3 的表现，今天正式拍板第一个结论：Q4 华东区核心渠道预算锁定在 580 万元，首期款 200 万元必须在 12 月 5 日前拨付到位，重点打透杭州、苏州、南京三个城市。',
        highlights: ['580 万元', '200 万元', '12 月 5 日']
      },
      {
        id: 'seg-3',
        timeSeconds: 890,
        speakerId: 'spk-1',
        statementType: 'explicit',
        text: '具体华东线下渠道的合同落地，就由陈明远【待确认字形：明/鸣】这周五前带队跟进落实。',
        highlights: ['陈明远【待确认字形：明/鸣】'],
        isUnclear: true
      },
      {
        id: 'seg-4',
        timeSeconds: 1420,
        speakerId: 'spk-2',
        statementType: 'explicit',
        text: '研发这边同步一下明确排期：针对 60 分钟以上播客和长会议的 V2.4 离线降噪固件已经完成内测，12 月 8 日启动 25% 灰度推送，12 月 15 日正式全量上线。',
        highlights: ['12 月 8 日', '25%', '12 月 15 日']
      },
      {
        id: 'seg-5',
        timeSeconds: 2058,
        speakerId: 'spk-2',
        statementType: 'unconfirmed',
        text: '不过硬件供应链有个潜在点要提醒，备用麦阵列如果走深圳那个【听不清 34:18：背景咳嗽声，疑似“声科智联”】的产线，他们下个月厂房搬迁可能会影响一周交期，这个我还没拿到书面确认。',
        highlights: ['【听不清 34:18：背景咳嗽声，疑似“声科智联”】'],
        isUnclear: true
      },
      {
        id: 'seg-6',
        timeSeconds: 2190,
        speakerId: 'spk-1',
        statementType: 'judgment',
        text: '按照我的判断，只要 V2.4 把长语音和 Obsidian 目标看板上线，我预测明年 Q1 我们的专业版付费转化率能从现在的 11.2% 提升到 16.5% 左右。',
        highlights: ['11.2%', '16.5%']
      },
      {
        id: 'seg-7',
        timeSeconds: 2810,
        speakerId: 'spk-3',
        statementType: 'explicit',
        text: '财务这边明确重申一下底线：Q4 所有新签渠道包销协议，综合毛利率红线必须维持在 38.0% 以上，低于 38% 的单子财务一律不批。',
        highlights: ['38.0%']
      },
      {
        id: 'seg-8',
        timeSeconds: 2945,
        speakerId: 'spk-3',
        statementType: 'judgment',
        text: '另外关于二级代理商返点比例，业务提议给到 15%，但我判断 15% 会直接吞掉 3.4 个点的净利，我建议还是维持 12%。这点我们今天先记为分歧待确认，12 月 4 日前我出一版敏感度测算表再定。',
        highlights: ['15%', '12%', '12 月 4 日'],
        isUnclear: true
      },
      {
        id: 'seg-9',
        timeSeconds: 3390,
        speakerId: 'spk-2',
        statementType: 'unconfirmed',
        text: '顺带提一句海外版，我个人推测如果把云端备用节点切到法兰克福，端到端延迟大概能压到 180ms 以内，不过目前还没有跑过真实压测，属于待验证推测，12 月 10 日前我们补齐压测报告。',
        highlights: ['180ms', '12 月 10 日'],
        isUnclear: true
      },
      {
        id: 'seg-10',
        timeSeconds: 3690,
        speakerId: 'spk-1',
        statementType: 'explicit',
        text: '好，时间到 61 分半了，最后收个尾：今天达成的 3 项共识和 4 项跟进任务全部录入系统并同步到 Obsidian，特别是 34 分 18 秒没听清的供应商名字，会后马上核对。散会！',
        highlights: ['3 项共识', '4 项跟进任务', '34 分 18 秒']
      }
    ]
  },
  {
    id: 'session-podcast-ai',
    title: '播客深访 Ep.42：AI 硬件创业的成本拐点与本地大模型实测',
    type: '深度播客节目',
    date: '2026-11-26',
    audioFileName: 'Podcast_Ep42_AI_Hardware_DeepDive.mp3',
    durationSeconds: 5120, // 01:25:20 (85分钟长播客)
    transcribedSeconds: 5120,
    engineMode: 'cloud',
    structureTemplate: 'default-10',
    speakers: [
      { id: 'spk-1', defaultLabel: '发言人1', name: '发言人1', roleHint: '播客主播', color: '#8b5cf6', isCustomName: false },
      { id: 'spk-2', defaultLabel: '发言人2', name: '发言人2', roleHint: '飞行嘉宾（硬件创始人）', color: '#ec4899', isCustomName: false }
    ],
    executiveSummary:
      '本集播客全长 01:25:20，主播与硬件创始人深入拆解了端侧语音硬件的 BOM 成本结构、本地 Whisper 模型在 M 系列芯片上的能耗比，以及独立开发者的留存数据。双方一致认同“本地隐私离线模型 + 深度垂直工作流（如 Obsidian）”是摆脱单纯拼 API 价格战的核心共识。',
    coreConclusions: [
      {
        id: 'p-cc-1',
        text: '双麦阵列语音硬件的量产 BOM 成本在 10K 订单量级下已降至 118 元人民币。',
        speakerId: 'spk-2',
        timeSeconds: 940,
        statementType: 'explicit'
      },
      {
        id: 'p-cc-2',
        text: '预计 2027 年上半年端侧 3B 语音-文本联合模型将取代 70% 的纯云端 ASR 调用。',
        speakerId: 'spk-2',
        timeSeconds: 3180,
        statementType: 'judgment'
      }
    ],
    consensusList: [
      {
        id: 'p-con-1',
        title: '双引擎（本地离线 + 云端高速）是长语音工具的最佳架构',
        detail: '纯云端受限于隐私焦虑与 API 成本，纯本地受限于老旧机型算力，双引擎自由切换是当前最优解。',
        speakerIds: ['spk-1', 'spk-2'],
        timeSeconds: 1860,
        statementType: 'explicit',
        keyMetric: '双引擎架构'
      },
      {
        id: 'p-con-2',
        title: '打通 Obsidian 等本地生产力工具可使 90 天留存率翻倍',
        detail: '实测数据显示，绑定用户既有知识库的语音工具，90 天留存率从 19% 提升至 44%。',
        speakerIds: ['spk-2'],
        timeSeconds: 4120,
        statementType: 'explicit',
        keyMetric: '留存率 19% → 44%'
      }
    ],
    disagreements: [
      {
        id: 'p-dis-1',
        topic: '一次性买断制 vs 年度订阅制定价策略',
        conflictDetail: '发言人1 看好 198 元终身买断获取早期口碑；发言人2 认为持续维护云端切片与模型适配必须依赖 29 元/月订阅。',
        followUpPlan: '12 月 12 日前在 1000 名种子用户中开启 A/B 定价测试。',
        timeSeconds: 4510,
        statementType: 'judgment'
      }
    ],
    followUpMermaid: `flowchart LR
    P1["🤝 共识：打通 Obsidian 提升留存至 44% [01:08:40]"] --> PA1["📌 12-03前：整理播客 Shownotes 与金句卡 (发言人1)"]
    P2["⚡ 分歧：买断制 vs 订阅制 [01:15:10]"] --> PA2["📌 12-12前：上线 1000 人定价 A/B 测试 (发言人2)"]
    PA1 & PA2 --> PM["🎯 12月15日：发布播客专访全文 + 开源评测集"]`,
    actionItems: [
      {
        id: 'p-act-1',
        task: '导出带时间戳的 85 分钟播客 Shownotes 并发布至小宇宙与 Obsidian 专栏',
        ownerSpeakerId: 'spk-1',
        dueDate: '2026-12-03',
        priority: 'P0',
        status: '待处理',
        done: false,
        timeSeconds: 1860,
        linkedConsensus: '双引擎（本地离线 + 云端高速）是长语音工具的最佳架构'
      },
      {
        id: 'p-act-2',
        task: '配置 198 元买断与 29 元/月订阅的 A/B 落地页转化埋点',
        ownerSpeakerId: 'spk-2',
        dueDate: '2026-12-12',
        priority: 'P1',
        status: '待处理',
        done: false,
        timeSeconds: 4510,
        linkedConsensus: '打通 Obsidian 等本地生产力工具可使 90 天留存率翻倍'
      }
    ],
    verificationEntities: [
      {
        id: 'p-ent-1',
        category: '金额',
        value: '118 元人民币（10K 量产 BOM）',
        rawSpoken: '一百一十八块',
        context: '1 万台订单规模下的双麦硬件 BOM 成本',
        speakerId: 'spk-2',
        timeSeconds: 940,
        status: 'verified',
        note: '已核对无误'
      },
      {
        id: 'p-ent-2',
        category: '比例/点位',
        value: '90 天留存率 19% → 44%',
        rawSpoken: '百分之十九涨到百分之四十四',
        context: '接入 Obsidian 自动同步前后的用户 90 天留存对比',
        speakerId: 'spk-2',
        timeSeconds: 4120,
        status: 'verified',
        note: '明确陈述的运营实测数据'
      },
      {
        id: 'p-ent-3',
        category: '公司名',
        value: '【听不清 56:15：疑似某海外开源语音团队名】',
        rawSpoken: '苏黎世那边那个【听不清 56:15】实验室',
        context: '讨论低功耗端侧唤醒词模型来源时提及的欧洲团队',
        speakerId: 'spk-2',
        timeSeconds: 3375,
        status: 'inaudible',
        note: '英文缩写连读加电流声，标记为听不清待嘉宾确认'
      }
    ],
    thematicMinutes: [
      {
        theme: '第一部分：AI 语音硬件 BOM 成本与双引擎架构',
        timeRange: '00:00 - 45:00',
        points: [
          {
            speakerId: 'spk-2',
            timeSeconds: 940,
            statementType: 'explicit',
            content: '披露当前 1 万台量产规模下，双麦降噪硬件 BOM 成本已经控制在 118 元。'
          },
          {
            speakerId: 'spk-1',
            timeSeconds: 1860,
            statementType: 'explicit',
            content: '总结听众反馈：长会议用户最看重“本地离线防泄密 + 云端超长音频秒转”的双引擎能力。'
          }
        ]
      },
      {
        theme: '第二部分：端侧模型预测与 Obsidian 工作流留存实测',
        timeRange: '45:01 - 01:25:20',
        points: [
          {
            speakerId: 'spk-2',
            timeSeconds: 3180,
            statementType: 'judgment',
            content: '预测 2027 年上半年 3B 规模的端侧语音模型将替代 70% 的常规云端转写请求。'
          },
          {
            speakerId: 'spk-2',
            timeSeconds: 4120,
            statementType: 'explicit',
            content: '公布产品实测数据：支持一键导出 Obsidian Callouts 与 Tasks 后，90 天留存率由 19% 跃升至 44%。'
          }
        ]
      }
    ],
    risks: [
      {
        id: 'p-risk-1',
        title: '纯买断制无法覆盖后续云端 API 成本风险',
        detail: '若高频长播客用户大量使用云端通道，买断制定价可能在 6 个月后出现毛利倒挂。',
        speakerId: 'spk-2',
        timeSeconds: 4510,
        statementType: 'judgment'
      }
    ],
    chronologicalLog: [
      { timeSeconds: 940, speakerId: 'spk-2', statementType: 'explicit', summary: '拆解 10K 量级硬件 BOM 成本降至 118 元。' },
      { timeSeconds: 1860, speakerId: 'spk-1', statementType: 'explicit', summary: '确立本地+云端双引擎为长语音工具共识。' },
      { timeSeconds: 3180, speakerId: 'spk-2', statementType: 'judgment', summary: '预测 2027 年端侧模型替代 70% 云端 ASR。' },
      { timeSeconds: 3375, speakerId: 'spk-2', statementType: 'unconfirmed', summary: '提及欧洲某语音实验室【听不清 56:15】。' },
      { timeSeconds: 4120, speakerId: 'spk-2', statementType: 'explicit', summary: '实测接入 Obsidian 后 90 天留存率从 19% 提升到 44%。' },
      { timeSeconds: 4510, speakerId: 'spk-1', statementType: 'judgment', summary: '探讨 198 元买断 vs 29 元月度订阅，定于 12 月 12 日前做 A/B 测试。' }
    ],
    unclearSegments: [
      {
        id: 'p-unc-1',
        timeSeconds: 3375,
        speakerId: 'spk-2',
        label: '【听不清 56:15：欧洲某语音实验室英文简称】',
        surroundingText: '当时我们对比了苏黎世那边【听不清 56:15】开源的量化方案。',
        reason: '中英夹杂连读且伴随麦克风喷麦杂音，未做猜测，待向嘉宾核实。'
      }
    ],
    transcriptSegments: [
      {
        id: 'p-seg-1',
        timeSeconds: 940,
        speakerId: 'spk-2',
        statementType: 'explicit',
        text: '我们可以看真实账单：在 10K 也就是一万台订单量级下，现在双麦克风阵列加本地存储芯片的量产 BOM 成本已经降到了 118 元人民币。',
        highlights: ['10K', '118 元']
      },
      {
        id: 'p-seg-2',
        timeSeconds: 1860,
        speakerId: 'spk-1',
        statementType: 'explicit',
        text: '所以我们的第一个核心共识很清楚：做会议和播客长语音，必须是“本地离线模型 + 云端高速 API”双引擎都可以用。',
        highlights: ['本地离线模型 + 云端高速 API']
      },
      {
        id: 'p-seg-3',
        timeSeconds: 3180,
        speakerId: 'spk-2',
        statementType: 'judgment',
        text: '我个人做一个判断和预测：到 2027 年上半年，端侧 3B 级别的语音模型会吃掉现在 70% 的纯云端 ASR 份额。',
        highlights: ['2027 年上半年', '70%']
      },
      {
        id: 'p-seg-4',
        timeSeconds: 3375,
        speakerId: 'spk-2',
        statementType: 'unconfirmed',
        text: '当时我们还测试了苏黎世那边【听不清 56:15：英文连读喷麦，待确认实验室名】放出来的低比特量化权重。',
        highlights: ['【听不清 56:15：英文连读喷麦，待确认实验室名】'],
        isUnclear: true
      },
      {
        id: 'p-seg-5',
        timeSeconds: 4120,
        speakerId: 'spk-2',
        statementType: 'explicit',
        text: '最让我们惊喜的实测数据是：当我们把会议共识、Mermaid 跟进图和待办清单直接打通本地 Obsidian Vault 之后，用户的 90 天留存率直接从 19% 飙升到了 44%！',
        highlights: ['Obsidian Vault', '19%', '44%']
      },
      {
        id: 'p-seg-6',
        timeSeconds: 4510,
        speakerId: 'spk-1',
        statementType: 'judgment',
        text: '关于定价我们俩还有分歧：我倾向于 198 元买断交个朋友，你倾向于 29 元包月。那我们就定在 12 月 12 日前拿 1000 个种子用户跑一轮 A/B 测试再看数据。',
        highlights: ['198 元', '29 元', '12 月 12 日']
      }
    ]
  }
];
