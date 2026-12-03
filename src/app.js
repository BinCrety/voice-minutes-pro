import {
  formatTimestamp,
  validateTranscriptCoverage,
  getSpeakerName,
  renameSpeakerInSession,
  updateVerificationEntity,
  toggleActionItemStatus,
  generateObsidianMarkdown,
  MOCK_SESSIONS
} from './mockData.js';

// 深拷贝初始化状态
const state = {
  sessions: JSON.parse(JSON.stringify(MOCK_SESSIONS)),
  activeSessionId: MOCK_SESSIONS[0].id,
  activeRightTab: 'consensus', // 'consensus' | 'minutes' | 'verify' | 'obsidian'
  currentTimeSeconds: 512,
  isPlaying: false,
  playbackRate: 1.0,
  searchQuery: '',
  filterStatementType: 'all', // 'all' | 'explicit' | 'judgment' | 'unconfirmed'
  obsidianConfig: {
    vaultName: 'My-Knowledge-Vault',
    vaultPath: '',
    folder: '01-Meetings',
    useWikiLinks: true,
    lastSyncedAt: null
  },
  isSimulatingPipeline: false,
  pipelineStepText: '',
  toastMessage: null
};

let playbackTimer = null;

function getActiveSession() {
  return state.sessions.find((s) => s.id === state.activeSessionId) || state.sessions[0];
}

function updateActiveSession(updater) {
  state.sessions = state.sessions.map((s) =>
    s.id === state.activeSessionId ? updater(s) : s
  );
  renderApp();
}

function showToast(msg) {
  state.toastMessage = msg;
  renderToast();
  setTimeout(() => {
    if (state.toastMessage === msg) {
      state.toastMessage = null;
      renderToast();
    }
  }, 3400);
}

const STATEMENT_BADGE = {
  explicit: {
    label: '明确陈述',
    cls: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30',
    dot: 'bg-emerald-400'
  },
  judgment: {
    label: '判断/预测',
    cls: 'bg-sky-500/15 text-sky-300 border border-sky-500/30',
    dot: 'bg-sky-400'
  },
  unconfirmed: {
    label: '未确认推测',
    cls: 'bg-amber-500/15 text-amber-300 border border-amber-500/30',
    dot: 'bg-amber-400'
  }
};

function renderStatementBadge(type) {
  const cfg = STATEMENT_BADGE[type] || STATEMENT_BADGE.explicit;
  return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${cfg.cls}">
    <span class="w-1.5 h-1.5 rounded-full ${cfg.dot}"></span>${cfg.label}
  </span>`;
}

/**
 * 渲染自定义 SVG 后续跟进路线图（无需外部网络依赖，且支持点击时间戳联动）
 */
function renderVisualRoadmap(session) {
  const c1 = session.consensusList[0];
  const c2 = session.consensusList[1] || c1;
  const d1 = session.disagreements[0];
  const u1 = session.unclearSegments[0];

  return `
    <div class="relative bg-slate-950/80 border border-slate-800 rounded-xl p-4 overflow-x-auto">
      <div class="min-w-[680px] grid grid-cols-12 gap-3 items-center">
        <!-- 左列：会议输入源（共识/分歧/待核对） -->
        <div class="col-span-4 space-y-2.5">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">1. 会中识别源头 (点击听原声)</div>
          ${
            c1
              ? `<div data-seek="${c1.timeSeconds}" class="cursor-pointer group p-2.5 rounded-lg bg-emerald-950/50 border border-emerald-500/40 hover:border-emerald-400 transition">
                  <div class="flex items-center justify-between text-[11px] text-emerald-300 font-semibold">
                    <span>🤝 核心共识 #1</span>
                    <span class="font-mono bg-emerald-500/20 px-1.5 py-0.2 rounded">▶ ${formatTimestamp(c1.timeSeconds)}</span>
                  </div>
                  <div class="text-xs text-slate-100 font-medium mt-1">${c1.title}</div>
                </div>`
              : ''
          }
          ${
            c2 && c2.id !== c1?.id
              ? `<div data-seek="${c2.timeSeconds}" class="cursor-pointer group p-2.5 rounded-lg bg-emerald-950/50 border border-emerald-500/40 hover:border-emerald-400 transition">
                  <div class="flex items-center justify-between text-[11px] text-emerald-300 font-semibold">
                    <span>🤝 核心共识 #2</span>
                    <span class="font-mono bg-emerald-500/20 px-1.5 py-0.2 rounded">▶ ${formatTimestamp(c2.timeSeconds)}</span>
                  </div>
                  <div class="text-xs text-slate-100 font-medium mt-1">${c2.title}</div>
                </div>`
              : ''
          }
          ${
            d1
              ? `<div data-seek="${d1.timeSeconds}" class="cursor-pointer group p-2.5 rounded-lg bg-amber-950/50 border border-amber-500/40 hover:border-amber-400 transition">
                  <div class="flex items-center justify-between text-[11px] text-amber-300 font-semibold">
                    <span>⚡ 待收敛分歧</span>
                    <span class="font-mono bg-amber-500/20 px-1.5 py-0.2 rounded">▶ ${formatTimestamp(d1.timeSeconds)}</span>
                  </div>
                  <div class="text-xs text-slate-100 font-medium mt-1">${d1.topic}</div>
                </div>`
              : ''
          }
          ${
            u1
              ? `<div data-seek="${u1.timeSeconds}" class="cursor-pointer group p-2.5 rounded-lg bg-rose-950/50 border border-rose-500/40 hover:border-rose-400 transition">
                  <div class="flex items-center justify-between text-[11px] text-rose-300 font-semibold">
                    <span>❓ 听不清/待确认</span>
                    <span class="font-mono bg-rose-500/20 px-1.5 py-0.2 rounded">▶ ${formatTimestamp(u1.timeSeconds)}</span>
                  </div>
                  <div class="text-xs text-slate-100 font-medium mt-1">${u1.label}</div>
                </div>`
              : ''
          }
        </div>

        <!-- 中间连接流向箭头 -->
        <div class="col-span-1 flex flex-col items-center justify-center text-slate-500 space-y-6 py-4">
          <span class="text-lg">➔</span>
          <span class="text-lg">➔</span>
          <span class="text-lg">➔</span>
        </div>

        <!-- 中右列：拆解出的行动项与责任人 -->
        <div class="col-span-4 space-y-2.5">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">2. 拆解跟进动作 (责任人 & 期限)</div>
          ${session.actionItems
            .map(
              (act) => `
              <div class="p-2.5 rounded-lg ${
                act.done
                  ? 'bg-slate-900/60 border border-slate-800 opacity-70'
                  : 'bg-indigo-950/40 border border-indigo-500/30'
              }">
                <div class="flex items-center justify-between text-[11px]">
                  <span class="font-semibold text-indigo-300">👤 ${getSpeakerName(session, act.ownerSpeakerId)}</span>
                  <span class="font-mono text-amber-300">📅 ${act.dueDate}</span>
                </div>
                <div class="text-xs text-slate-100 mt-1 ${act.done ? 'line-through text-slate-400' : ''}">${act.task}</div>
              </div>
            `
            )
            .join('')}
        </div>

        <!-- 右侧箭头 -->
        <div class="col-span-1 flex items-center justify-center text-indigo-400">
          <span class="text-xl">⟹</span>
        </div>

        <!-- 终列：目标里程碑闭环 -->
        <div class="col-span-2">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">3. 目标里程碑</div>
          <div class="p-3.5 rounded-xl bg-gradient-to-br from-indigo-600/30 via-purple-600/20 to-slate-900 border border-indigo-400/40 shadow-lg">
            <div class="text-xs font-bold text-indigo-200">🎯 阶段目标达成</div>
            <div class="text-[11px] text-slate-300 mt-1.5 leading-relaxed">
              所有共识落地执行，存疑项二次核对清零，任务同步至 <strong class="text-purple-300">Obsidian</strong> 持续追踪。
            </div>
            <div class="mt-3 pt-2 border-t border-indigo-500/20 flex items-center justify-between text-[11px]">
              <span class="text-slate-400">完成进度</span>
              <span class="font-mono font-bold text-emerald-300">${session.actionItems.filter((a) => a.done).length}/${session.actionItems.length}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- 原生 Mermaid 源码折叠区（供复制到 Obsidian） -->
      <details class="mt-3 pt-2 border-t border-slate-800/80 text-xs">
        <summary class="cursor-pointer text-slate-400 hover:text-slate-200 select-none">
          查看自动生成的 Obsidian 原生 Mermaid 流程图代码
        </summary>
        <pre class="mt-2 p-2.5 rounded bg-slate-900 text-emerald-300 font-mono text-[11px] overflow-x-auto">${session.followUpMermaid}</pre>
      </details>
    </div>
  `;
}

/**
 * 右侧 Tab 1：🎯 共识与目标跟进图文看板
 */
function renderConsensusBoardTab(session, coverage) {
  if (!coverage.canGenerateMinutes) {
    return renderIncompleteGuardBanner(session, coverage);
  }

  const completedTasks = session.actionItems.filter((a) => a.done).length;
  const unverifiedCount = session.verificationEntities.filter((e) => e.status !== 'verified').length;

  return `
    <div class="space-y-5">
      <!-- 顶部指标摘要卡 -->
      <div class="grid grid-cols-4 gap-3">
        <div class="p-3.5 rounded-xl bg-emerald-950/30 border border-emerald-500/30">
          <div class="text-xs text-emerald-300/90 font-medium">🤝 已达成核心共识</div>
          <div class="text-2xl font-bold text-emerald-300 mt-1">${session.consensusList.length} <span class="text-xs font-normal text-slate-400">项明确拍板</span></div>
        </div>
        <div class="p-3.5 rounded-xl bg-amber-950/30 border border-amber-500/30">
          <div class="text-xs text-amber-300/90 font-medium">⚡ 分歧与待确认事项</div>
          <div class="text-2xl font-bold text-amber-300 mt-1">${session.disagreements.length} <span class="text-xs font-normal text-slate-400">项需跟进验证</span></div>
        </div>
        <div class="p-3.5 rounded-xl bg-indigo-950/30 border border-indigo-500/30">
          <div class="text-xs text-indigo-300/90 font-medium">✅ 目标行动项进度</div>
          <div class="text-2xl font-bold text-indigo-300 mt-1">${completedTasks} / ${session.actionItems.length} <span class="text-xs font-normal text-slate-400">已完成</span></div>
        </div>
        <div data-tab-jump="verify" class="cursor-pointer p-3.5 rounded-xl bg-rose-950/30 border border-rose-500/30 hover:border-rose-400 transition">
          <div class="text-xs text-rose-300/90 font-medium">🔍 待二次核对 / 听不清</div>
          <div class="text-2xl font-bold text-rose-300 mt-1">${unverifiedCount} <span class="text-xs font-normal text-rose-200/80 underline">点击去核对 ➔</span></div>
        </div>
      </div>

      <!-- 图文板块 1：本次达成了什么共识 vs 分歧对照卡片 -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <!-- 左卡：已达成共识 -->
        <div class="rounded-xl bg-slate-900/90 border border-emerald-500/30 p-4">
          <div class="flex items-center justify-between mb-3">
            <h3 class="text-sm font-bold text-emerald-300 flex items-center gap-1.5">
              <span>🟢 本次达成核心共识 (Consensus)</span>
            </h3>
            <span class="text-[11px] text-slate-400">点击时间戳直达录音原声</span>
          </div>
          <div class="space-y-3">
            ${session.consensusList
              .map(
                (item, idx) => `
              <div class="p-3 rounded-lg bg-slate-950/70 border border-slate-800 hover:border-emerald-500/40 transition">
                <div class="flex items-start justify-between gap-2">
                  <div class="text-xs font-bold text-slate-100">${idx + 1}. ${item.title}</div>
                  <span class="shrink-0 px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[11px] font-semibold">${item.keyMetric}</span>
                </div>
                <p class="text-xs text-slate-300 mt-1.5 leading-relaxed">${item.detail}</p>
                <div class="mt-2.5 flex items-center justify-between">
                  <div class="flex items-center gap-1.5">
                    ${renderStatementBadge(item.statementType)}
                    <span class="text-[11px] text-slate-400">确认人: ${item.speakerIds.map((id) => getSpeakerName(session, id)).join('、')}</span>
                  </div>
                  <button data-seek="${item.timeSeconds}" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-emerald-600/30 text-emerald-300 font-mono text-[11px] transition">
                    ▶ 听原声 [${formatTimestamp(item.timeSeconds)}]
                  </button>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        </div>

        <!-- 右卡：分歧与待确认事项 -->
        <div class="rounded-xl bg-slate-900/90 border border-amber-500/30 p-4">
          <div class="flex items-center justify-between mb-3">
            <h3 class="text-sm font-bold text-amber-300 flex items-center gap-1.5">
              <span>🟠 分歧与尚未确认事项 (Disagreements & Open Issues)</span>
            </h3>
            <span class="text-[11px] text-slate-400">严格区分判断与未确认推测</span>
          </div>
          <div class="space-y-3">
            ${session.disagreements
              .map(
                (d, idx) => `
              <div class="p-3 rounded-lg bg-slate-950/70 border border-slate-800 hover:border-amber-500/40 transition">
                <div class="flex items-center justify-between gap-2">
                  <div class="text-xs font-bold text-amber-200">${idx + 1}. ${d.topic}</div>
                  ${renderStatementBadge(d.statementType)}
                </div>
                <p class="text-xs text-slate-300 mt-1.5 leading-relaxed"><strong class="text-slate-400">各方立场：</strong>${d.conflictDetail}</p>
                <div class="mt-2 p-2 rounded bg-amber-500/10 border border-amber-500/20 text-xs text-amber-200">
                  <strong>➔ 后续收敛计划：</strong>${d.followUpPlan}
                </div>
                <div class="mt-2 flex justify-end">
                  <button data-seek="${d.timeSeconds}" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-amber-600/30 text-amber-300 font-mono text-[11px] transition">
                    ▶ 听原声 [${formatTimestamp(d.timeSeconds)}]
                  </button>
                </div>
              </div>
            `
              )
              .join('')}

            <!-- 单独高亮：听不清或待二次核对预警 -->
            <div class="p-3 rounded-lg bg-rose-950/40 border border-rose-500/30">
              <div class="flex items-center justify-between">
                <span class="text-xs font-bold text-rose-300">❓ 录音听不清 / 存疑需核对 (${session.unclearSegments.length} 处)</span>
                <button data-tab-jump="verify" class="text-[11px] text-rose-300 underline hover:text-rose-200">打开二次核对中心 ➔</button>
              </div>
              <ul class="mt-1.5 space-y-1 text-xs text-rose-200/90">
                ${session.unclearSegments
                  .map(
                    (u) => `
                  <li class="flex items-center justify-between gap-2">
                    <span class="truncate">• ${u.label}</span>
                    <button data-seek="${u.timeSeconds}" class="shrink-0 font-mono text-[11px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-200 hover:bg-rose-500/40">
                      ▶ [${formatTimestamp(u.timeSeconds)}]
                    </button>
                  </li>
                `
                  )
                  .join('')}
              </ul>
            </div>
          </div>
        </div>
      </div>

      <!-- 图文板块 2：后面如何进一步跟进（可视化跟进路线图） -->
      <div class="rounded-xl bg-slate-900/90 border border-slate-800 p-4">
        <div class="flex items-center justify-between mb-3">
          <div>
            <h3 class="text-sm font-bold text-slate-100">📈 从共识到行动：可视化后续跟进路线图 (Follow-up Roadmap)</h3>
            <p class="text-xs text-slate-400 mt-0.5">自动将「会中共识 / 分歧 / 待核对项」映射为「具体责任人行动项」与「里程碑节点」，同步写入 Obsidian Mermaid 图表</p>
          </div>
          <button data-tab-jump="obsidian" class="px-3 py-1.5 rounded-lg bg-purple-600/20 border border-purple-500/40 text-purple-200 text-xs font-medium hover:bg-purple-600/30 transition">
            🟣 预览 Obsidian 导出效果
          </button>
        </div>
        ${renderVisualRoadmap(session)}
      </div>

      <!-- 图文板块 3：交互式行动清单与 Obsidian Tasks 联动 -->
      <div class="rounded-xl bg-slate-900/90 border border-slate-800 p-4">
        <div class="flex items-center justify-between mb-3">
          <div>
            <h3 class="text-sm font-bold text-slate-100">✅ 行动清单与目标跟进表 (Obsidian Tasks 实时同步)</h3>
            <p class="text-xs text-slate-400 mt-0.5">勾选状态或重命名发言人后，导出的 Obsidian 笔记自动更新为 <code class="text-purple-300">- [x] 任务 👤 [[责任人]] 📅 日期</code></p>
          </div>
          <button id="btn-quick-sync-obsidian" class="px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold shadow transition flex items-center gap-1.5">
            <span>🟣 一键写入本地 Obsidian Vault</span>
          </button>
        </div>

        <div class="space-y-2">
          ${session.actionItems
            .map(
              (act) => `
            <div class="flex items-center justify-between gap-3 p-3 rounded-lg bg-slate-950/70 border ${
              act.done ? 'border-slate-800/70 opacity-65' : 'border-slate-800 hover:border-indigo-500/40'
            } transition">
              <div class="flex items-start gap-3">
                <input
                  type="checkbox"
                  data-toggle-action="${act.id}"
                  ${act.done ? 'checked' : ''}
                  class="mt-0.5 w-4 h-4 rounded border-slate-600 text-indigo-500 focus:ring-indigo-500 cursor-pointer"
                />
                <div>
                  <div class="text-xs font-medium ${act.done ? 'line-through text-slate-400' : 'text-slate-100'}">
                    ${act.task}
                  </div>
                  <div class="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-slate-400">
                    <span class="px-1.5 py-0.5 rounded bg-slate-800 text-indigo-300 font-medium">👤 负责人: [[${getSpeakerName(session, act.ownerSpeakerId)}]]</span>
                    <span class="px-1.5 py-0.5 rounded bg-slate-800 text-amber-300 font-mono">📅 截止: ${act.dueDate}</span>
                    <span class="px-1.5 py-0.5 rounded ${
                      act.priority === 'P0' ? 'bg-rose-500/20 text-rose-300' : 'bg-sky-500/20 text-sky-300'
                    } font-semibold">${act.priority}</span>
                    <span>关联共识: ${act.linkedConsensus}</span>
                  </div>
                </div>
              </div>
              <button data-seek="${act.timeSeconds}" class="shrink-0 px-2.5 py-1 rounded bg-slate-800 hover:bg-indigo-600/30 text-indigo-300 font-mono text-[11px] transition">
                ▶ [${formatTimestamp(act.timeSeconds)}]
              </button>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    </div>
  `;
}

/**
 * 当录音未完成 100% 转写时，严格拦截纪要生成（展示铁律 1 门禁效果）
 */
function renderIncompleteGuardBanner(session, coverage) {
  return `
    <div class="p-6 rounded-2xl bg-rose-950/40 border-2 border-rose-500/50 text-center space-y-4 my-6">
      <div class="inline-flex items-center justify-center w-12 h-12 rounded-full bg-rose-500/20 text-rose-300 text-2xl">
        🛡️
      </div>
      <h3 class="text-base font-bold text-rose-200">完整性门禁已触发：禁止根据开头或局部片段生成纪要</h3>
      <p class="text-xs text-rose-200/80 max-w-xl mx-auto leading-relaxed">
        根据系统第一铁律（<strong>“先确认录音时长，再完成整段转写；不得只根据开头或片段总结”</strong>），当前音频总时长为
        <code class="font-mono font-bold text-white">${coverage.totalDurationFormatted}</code>，目前仅完成
        <code class="font-mono font-bold text-amber-300">${coverage.transcribedDurationFormatted} (${coverage.coveragePercent}%)</code>。
      </p>
      <div class="pt-2">
        <button id="btn-complete-full-transcription" class="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg transition">
          ⚡ 立即完成 100% 整段转写并解锁纪要 (${coverage.totalDurationFormatted})
        </button>
      </div>
    </div>
  `;
}

/**
 * 右侧 Tab 2：📑 10 大标准模块深度会议纪要（或自定义结构）
 */
function renderStructuredMinutesTab(session, coverage) {
  if (!coverage.canGenerateMinutes) {
    return renderIncompleteGuardBanner(session, coverage);
  }

  return `
    <div class="space-y-4">
      <!-- 顶部结构切换与观点定性过滤器 -->
      <div class="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-900/90 border border-slate-800">
        <div class="flex items-center gap-2">
          <span class="text-xs text-slate-400">纪要输出结构：</span>
          <select id="select-structure-template" class="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-200">
            <option value="default-10" ${session.structureTemplate === 'default-10' ? 'selected' : ''}>默认标准结构（完整 10 大必修模块）</option>
            <option value="custom-okr" ${session.structureTemplate === 'custom-okr' ? 'selected' : ''}>用户自定义结构（OKR 决策与风险精简版）</option>
          </select>
        </div>
        <div class="flex items-center gap-1.5 text-xs">
          <span class="text-slate-400">观点定性筛选：</span>
          ${[
            { id: 'all', label: '全部观点' },
            { id: 'explicit', label: '🟢 明确陈述' },
            { id: 'judgment', label: '🔵 判断/预测' },
            { id: 'unconfirmed', label: '🟠 未确认推测' }
          ]
            .map(
              (f) => `
            <button data-filter-statement="${f.id}" class="px-2 py-1 rounded-md text-[11px] font-medium transition ${
                state.filterStatementType === f.id
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }">${f.label}</button>
          `
            )
            .join('')}
        </div>
      </div>

      <!-- 模块 1：会议基本信息 -->
      <section class="p-4 rounded-xl bg-slate-900/80 border border-slate-800">
        <h3 class="text-xs font-bold uppercase tracking-wider text-indigo-300 mb-2">1. 会议基本信息</h3>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div class="p-2.5 rounded bg-slate-950/60 border border-slate-800/80">
            <div class="text-slate-400">录音精确总时长</div>
            <div class="font-mono font-bold text-emerald-300 mt-0.5">${formatTimestamp(session.durationSeconds)} (100% 全量转写)</div>
          </div>
          <div class="p-2.5 rounded bg-slate-950/60 border border-slate-800/80">
            <div class="text-slate-400">参会发言人 (${session.speakers.length}人)</div>
            <div class="font-medium text-slate-100 mt-0.5">${session.speakers.map((s) => s.name).join('、')}</div>
          </div>
          <div class="p-2.5 rounded bg-slate-950/60 border border-slate-800/80">
            <div class="text-slate-400">转写引擎通道</div>
            <div class="font-medium text-slate-100 mt-0.5">${session.engineMode === 'local' ? '本地离线 Whisper Large-v3' : '云端高速 Whisper API'}</div>
          </div>
          <div class="p-2.5 rounded bg-slate-950/60 border border-slate-800/80">
            <div class="text-slate-400">音频文件名</div>
            <div class="font-mono text-slate-300 truncate mt-0.5" title="${session.audioFileName}">${session.audioFileName}</div>
          </div>
        </div>
      </section>

      <!-- 模块 2 & 3：一页摘要 + 核心结论 -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section class="p-4 rounded-xl bg-slate-900/80 border border-slate-800">
          <h3 class="text-xs font-bold uppercase tracking-wider text-indigo-300 mb-2">2. 一页摘要 (Executive Summary)</h3>
          <p class="text-xs text-slate-200 leading-relaxed">${session.executiveSummary}</p>
        </section>

        <section class="p-4 rounded-xl bg-slate-900/80 border border-slate-800">
          <h3 class="text-xs font-bold uppercase tracking-wider text-indigo-300 mb-2">3. 核心结论 (带录音时间与定性)</h3>
          <ul class="space-y-2">
            ${session.coreConclusions
              .filter((c) => state.filterStatementType === 'all' || c.statementType === state.filterStatementType)
              .map(
                (c, i) => `
              <li class="p-2.5 rounded-lg bg-slate-950/60 border border-slate-800/80 text-xs">
                <div class="flex items-center justify-between gap-2 mb-1">
                  <span class="font-semibold text-slate-300">${i + 1}. ${getSpeakerName(session, c.speakerId)}</span>
                  <div class="flex items-center gap-1.5">
                    ${renderStatementBadge(c.statementType)}
                    <button data-seek="${c.timeSeconds}" class="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-indigo-600/30 text-indigo-300 font-mono text-[11px]">
                      ▶ [${formatTimestamp(c.timeSeconds)}]
                    </button>
                  </div>
                </div>
                <div class="text-slate-100">${c.text}</div>
              </li>
            `
              )
              .join('')}
          </ul>
        </section>
      </div>

      <!-- 模块 4：分主题详细纪要 -->
      <section class="p-4 rounded-xl bg-slate-900/80 border border-slate-800">
        <div class="flex items-center justify-between mb-3">
          <h3 class="text-xs font-bold uppercase tracking-wider text-indigo-300">4. 分主题详细纪要（严格区分：明确陈述 / 判断预测 / 未确认推测）</h3>
        </div>
        <div class="space-y-3">
          ${session.thematicMinutes
            .map((topic) => {
              const filteredPoints = topic.points.filter(
                (pt) => state.filterStatementType === 'all' || pt.statementType === state.filterStatementType
              );
              return `
              <div class="p-3 rounded-lg bg-slate-950/70 border border-slate-800">
                <div class="flex items-center justify-between text-xs font-bold text-slate-100 pb-2 mb-2 border-b border-slate-800">
                  <span>${topic.theme}</span>
                  <span class="font-mono text-[11px] text-slate-400">时段 [${topic.timeRange}]</span>
                </div>
                <div class="space-y-2">
                  ${filteredPoints
                    .map(
                      (pt) => `
                    <div class="flex items-start justify-between gap-3 text-xs">
                      <div class="flex items-start gap-2">
                        <div class="mt-0.5 shrink-0">${renderStatementBadge(pt.statementType)}</div>
                        <div>
                          <span class="font-semibold text-indigo-300">${getSpeakerName(session, pt.speakerId)}：</span>
                          <span class="text-slate-200">${pt.content}</span>
                        </div>
                      </div>
                      <button data-seek="${pt.timeSeconds}" class="shrink-0 px-2 py-0.5 rounded bg-slate-800 hover:bg-indigo-600/30 text-indigo-300 font-mono text-[11px]">
                        ▶ [${formatTimestamp(pt.timeSeconds)}]
                      </button>
                    </div>
                  `
                    )
                    .join('')}
                </div>
              </div>
            `;
            })
            .join('')}
        </div>
      </section>

      <!-- 模块 5：重要数据与时间节点 -->
      <section class="p-4 rounded-xl bg-slate-900/80 border border-slate-800">
        <div class="flex items-center justify-between mb-2">
          <h3 class="text-xs font-bold uppercase tracking-wider text-indigo-300">5. 重要数据与时间节点（第二次核对结果）</h3>
          <button data-tab-jump="verify" class="text-[11px] text-indigo-300 hover:underline">进入二次核对工作台修改 ➔</button>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse text-xs">
            <thead>
              <tr class="border-b border-slate-800 text-slate-400">
                <th class="py-2 px-2">类别</th>
                <th class="py-2 px-2">数值 / 专有名词</th>
                <th class="py-2 px-2">上下文含义</th>
                <th class="py-2 px-2">发言人</th>
                <th class="py-2 px-2">二次核对状态</th>
                <th class="py-2 px-2 text-right">录音定位</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-800/60">
              ${session.verificationEntities
                .map(
                  (ent) => `
                <tr class="hover:bg-slate-950/50">
                  <td class="py-2 px-2 font-medium text-slate-300">${ent.category}</td>
                  <td class="py-2 px-2 font-bold ${
                    ent.status === 'verified' ? 'text-emerald-300' : ent.status === 'inaudible' ? 'text-rose-300' : 'text-amber-300'
                  }">${ent.value}</td>
                  <td class="py-2 px-2 text-slate-300">${ent.context}</td>
                  <td class="py-2 px-2 text-slate-300">${getSpeakerName(session, ent.speakerId)}</td>
                  <td class="py-2 px-2">
                    ${
                      ent.status === 'verified'
                        ? '<span class="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[11px]">✅ 已二次核对</span>'
                        : ent.status === 'inaudible'
                        ? '<span class="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[11px]">❓ 听不清</span>'
                        : '<span class="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[11px]">⚠️ 待确认</span>'
                    }
                  </td>
                  <td class="py-2 px-2 text-right">
                    <button data-seek="${ent.timeSeconds}" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-indigo-600/30 text-indigo-300 font-mono text-[11px]">
                      ▶ [${formatTimestamp(ent.timeSeconds)}]
                    </button>
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>

      <!-- 模块 6, 7, 8：共识与分歧 / 风险 / 行动清单 -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section class="p-4 rounded-xl bg-slate-900/80 border border-slate-800">
          <h3 class="text-xs font-bold uppercase tracking-wider text-indigo-300 mb-2">6. 共识、分歧与待确认 & 7. 风险提示</h3>
          <div class="space-y-2 text-xs">
            ${session.risks
              .map(
                (r) => `
              <div class="p-2.5 rounded bg-rose-950/30 border border-rose-500/30">
                <div class="flex items-center justify-between">
                  <span class="font-bold text-rose-300">⚠️ 风险：${r.title}</span>
                  <button data-seek="${r.timeSeconds}" class="font-mono text-[11px] text-rose-200 bg-rose-500/20 px-1.5 py-0.5 rounded">▶ [${formatTimestamp(r.timeSeconds)}]</button>
                </div>
                <p class="text-slate-300 mt-1">${r.detail}</p>
              </div>
            `
              )
              .join('')}
          </div>
        </section>

        <section class="p-4 rounded-xl bg-slate-900/80 border border-slate-800">
          <h3 class="text-xs font-bold uppercase tracking-wider text-indigo-300 mb-2">8. 行动清单 (Action Items)</h3>
          <ul class="space-y-2 text-xs">
            ${session.actionItems
              .map(
                (a) => `
              <li class="flex items-center justify-between gap-2 p-2 rounded bg-slate-950/60 border border-slate-800">
                <div>
                  <span class="${a.done ? 'line-through text-slate-500' : 'text-slate-100 font-medium'}">${a.task}</span>
                  <div class="text-[11px] text-slate-400 mt-0.5">负责人: ${getSpeakerName(session, a.ownerSpeakerId)} | 截止: ${a.dueDate}</div>
                </div>
                <button data-seek="${a.timeSeconds}" class="shrink-0 font-mono text-[11px] text-indigo-300 bg-slate-800 px-2 py-0.5 rounded">▶ [${formatTimestamp(a.timeSeconds)}]</button>
              </li>
            `
              )
              .join('')}
          </ul>
        </section>
      </div>

      <!-- 模块 9：按时间顺序的详细记录 -->
      <section class="p-4 rounded-xl bg-slate-900/80 border border-slate-800">
        <h3 class="text-xs font-bold uppercase tracking-wider text-indigo-300 mb-2">9. 按时间顺序的详细记录 (Chronological Timeline)</h3>
        <div class="space-y-2">
          ${session.chronologicalLog
            .map(
              (log) => `
            <div class="flex items-center justify-between gap-3 p-2 rounded bg-slate-950/50 border border-slate-800/70 text-xs">
              <div class="flex items-center gap-2.5">
                <button data-seek="${log.timeSeconds}" class="font-mono text-[11px] px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/30">
                  ▶ ${formatTimestamp(log.timeSeconds)}
                </button>
                ${renderStatementBadge(log.statementType)}
                <span class="font-semibold text-slate-200">${getSpeakerName(session, log.speakerId)}：</span>
                <span class="text-slate-300">${log.summary}</span>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </section>

      <!-- 模块 10：单独的“听不清、无法确认或可能识别错误的内容” -->
      <section class="p-4 rounded-xl bg-rose-950/30 border-2 border-rose-500/40">
        <div class="flex items-center justify-between mb-2">
          <h3 class="text-xs font-bold uppercase tracking-wider text-rose-300">10. ❓ 听不清、无法确认或可能识别错误的内容（独立防幻觉专章）</h3>
          <span class="text-[11px] text-rose-200/80">铁律：无法确认时写“听不清”或“待确认”，绝不猜测</span>
        </div>
        <div class="space-y-2.5">
          ${session.unclearSegments
            .map(
              (u, i) => `
            <div class="p-3 rounded-lg bg-slate-950/80 border border-rose-500/30 text-xs">
              <div class="flex items-center justify-between">
                <span class="font-bold text-rose-300">${i + 1}. ${u.label} （发言人：${getSpeakerName(session, u.speakerId)}）</span>
                <button data-seek="${u.timeSeconds}" class="px-2.5 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/40 text-rose-200 font-mono text-[11px]">
                  ▶ 回放原声核实 [${formatTimestamp(u.timeSeconds)}]
                </button>
              </div>
              <p class="text-slate-300 mt-1"><strong>原句上下文：</strong>“${u.surroundingText}”</p>
              <p class="text-slate-400 mt-0.5"><strong>标记原因：</strong>${u.reason}</p>
            </div>
          `
            )
            .join('')}
        </div>
      </section>
    </div>
  `;
}

/**
 * 右侧 Tab 3：🔍 第二次核对中心（人名、公司名、日期、金额、比例、点位、结论）
 */
function renderVerificationTab(session) {
  return `
    <div class="space-y-4">
      <div class="p-4 rounded-xl bg-slate-900/90 border border-slate-800">
        <div class="flex items-center justify-between">
          <div>
            <h3 class="text-sm font-bold text-slate-100">🔍 关键实体第二次核对中心 (Second-Pass Verification)</h3>
            <p class="text-xs text-slate-400 mt-0.5">
              系统对全文中的 <strong class="text-indigo-300">人名、公司名、日期、金额、比例、点位和结论</strong> 进行了专项二次核对。点击“听原声”即可回放对应时间点录音并修正。
            </p>
          </div>
          <span class="px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 text-xs font-semibold">
            待人工确认: ${session.verificationEntities.filter((e) => e.status !== 'verified').length} 项
          </span>
        </div>
      </div>

      <div class="space-y-3">
        ${session.verificationEntities
          .map(
            (ent) => `
          <div class="p-4 rounded-xl bg-slate-900/80 border ${
            ent.status === 'verified'
              ? 'border-emerald-500/30'
              : ent.status === 'inaudible'
              ? 'border-rose-500/50 bg-rose-950/15'
              : 'border-amber-500/50 bg-amber-950/15'
          }">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="px-2 py-0.5 rounded bg-slate-800 text-indigo-300 text-xs font-semibold">${ent.category}</span>
                <span class="text-xs text-slate-400">发言人: ${getSpeakerName(session, ent.speakerId)}</span>
                <span class="text-xs text-slate-500">原音片段: “${ent.rawSpoken}”</span>
              </div>
              <div class="flex items-center gap-2">
                <button data-seek="${ent.timeSeconds}" class="px-2.5 py-1 rounded bg-indigo-600/30 hover:bg-indigo-600/50 border border-indigo-400/40 text-indigo-200 font-mono text-xs transition">
                  ▶ 播放此段原声 [${formatTimestamp(ent.timeSeconds)}]
                </button>
              </div>
            </div>

            <div class="mt-3 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
              <div class="md:col-span-5">
                <label class="block text-[11px] text-slate-400 mb-1">核对后内容（可直接编辑修正或保留“听不清/待确认”）：</label>
                <input
                  type="text"
                  data-entity-input="${ent.id}"
                  value="${ent.value}"
                  class="w-full bg-slate-950 border border-slate-700 focus:border-indigo-500 rounded-lg px-3 py-1.5 text-xs text-slate-100 font-semibold"
                />
              </div>
              <div class="md:col-span-4">
                <div class="text-[11px] text-slate-400 mb-1">业务语境 & 核对说明：</div>
                <div class="text-xs text-slate-200">${ent.context}</div>
                <div class="text-[11px] text-slate-400 mt-0.5">${ent.note}</div>
              </div>
              <div class="md:col-span-3 flex items-center justify-end gap-1.5 pt-3 md:pt-0">
                <button
                  data-verify-action="${ent.id}"
                  data-verify-status="verified"
                  class="px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                    ent.status === 'verified'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-800 text-emerald-300 hover:bg-emerald-600/30'
                  }"
                >✅ 确认无误</button>
                <button
                  data-verify-action="${ent.id}"
                  data-verify-status="pending"
                  class="px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                    ent.status === 'pending'
                      ? 'bg-amber-600 text-white'
                      : 'bg-slate-800 text-amber-300 hover:bg-amber-600/30'
                  }"
                >⚠️ 待确认</button>
                <button
                  data-verify-action="${ent.id}"
                  data-verify-status="inaudible"
                  class="px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                    ent.status === 'inaudible'
                      ? 'bg-rose-600 text-white'
                      : 'bg-slate-800 text-rose-300 hover:bg-rose-600/30'
                  }"
                >❓ 听不清</button>
              </div>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    </div>
  `;
}

/**
 * 右侧 Tab 4：🟣 Obsidian 本地 Vault 导出预览与同步配置
 */
function renderObsidianTab(session) {
  const exported = generateObsidianMarkdown(session, {
    useWikiLinks: state.obsidianConfig.useWikiLinks,
    vaultFolder: state.obsidianConfig.folder
  });

  return `
    <div class="space-y-4">
      <div class="p-4 rounded-xl bg-slate-900/90 border border-purple-500/40">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 class="text-sm font-bold text-purple-200 flex items-center gap-2">
              <span>🟣 Obsidian 本地知识库同步中心 (Local Vault Bridge)</span>
            </h3>
            <p class="text-xs text-slate-400 mt-0.5">
              直接将「10大模块纪要 + 共识 Callouts + Mermaid 跟进流程图 + Obsidian Tasks 待办」写入本地 Vault 文件夹
            </p>
          </div>
          <div class="flex items-center gap-2">
            <button id="btn-copy-obsidian-md" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition">
              📋 复制 Markdown
            </button>
            <button id="btn-download-obsidian-md" class="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition">
              💾 下载 .md 文件
            </button>
            <button id="btn-write-and-open-obsidian" class="px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold shadow-lg transition">
              🚀 写入 Vault 并在 Obsidian 中打开
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3 pt-3 border-t border-slate-800 text-xs">
          <div>
            <label class="text-[11px] text-slate-400 block mb-1">本地 Obsidian Vault 路径：</label>
            <input id="input-vault-path" type="text" value="${state.obsidianConfig.vaultPath}" class="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1 text-xs font-mono text-slate-200" />
          </div>
          <div>
            <label class="text-[11px] text-slate-400 block mb-1">目标目录 & 生成文件名：</label>
            <div class="font-mono text-purple-300 bg-slate-950 border border-slate-800 rounded px-2.5 py-1 truncate">${exported.filePath}</div>
          </div>
          <div class="flex items-center justify-between pt-4">
            <label class="inline-flex items-center gap-2 cursor-pointer">
              <input id="chk-wikilinks" type="checkbox" ${state.obsidianConfig.useWikiLinks ? 'checked' : ''} class="rounded border-slate-600 text-purple-500" />
              <span class="text-slate-300">自动为发言人生成 <code class="text-purple-300">[[双向链接]]</code></span>
            </label>
            ${
              state.obsidianConfig.lastSyncedAt
                ? `<span class="text-[11px] text-emerald-400">✅ 上次同步: ${state.obsidianConfig.lastSyncedAt}</span>`
                : ''
            }
          </div>
        </div>
      </div>

      <!-- 实时生成的 Obsidian Markdown 源码预览 -->
      <div class="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
        <div class="px-4 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-xs">
          <span class="font-mono text-slate-300">${exported.filePath}</span>
          <span class="text-[11px] text-slate-400">支持 YAML Properties / Callouts / Mermaid / Obsidian Tasks</span>
        </div>
        <pre id="obsidian-markdown-preview" class="p-4 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed max-h-[540px]">${exported.markdown
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')}</pre>
      </div>
    </div>
  `;
}

function renderToast() {
  const container = document.getElementById('toast-container');
  if (!container) return;
  if (!state.toastMessage) {
    container.innerHTML = '';
    return;
  }
  container.innerHTML = `
    <div class="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-slate-900/95 border border-indigo-500/50 text-slate-100 text-xs font-medium shadow-2xl flex items-center gap-2 animate-bounce">
      <span>✨</span>
      <span>${state.toastMessage}</span>
    </div>
  `;
}

export function renderApp() {
  const root = document.getElementById('app-root');
  if (!root) return;

  const session = getActiveSession();
  const coverage = validateTranscriptCoverage(session);
  const unverifiedCount = session.verificationEntities.filter((e) => e.status !== 'verified').length;

  // 过滤左侧逐字稿
  const filteredSegments = session.transcriptSegments.filter((seg) => {
    if (!state.searchQuery.trim()) return true;
    const q = state.searchQuery.trim().toLowerCase();
    const spName = getSpeakerName(session, seg.speakerId).toLowerCase();
    return seg.text.toLowerCase().includes(q) || spName.includes(q);
  });

  root.innerHTML = `
    <div class="h-screen flex flex-col bg-slate-950 text-slate-100 select-none overflow-hidden">
      <!-- macOS 原生风格顶部窗口标题栏 & 全局播放器 -->
      <header class="bg-slate-900/95 border-b border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-4">
        <!-- 左：Mac 红黄绿窗口控制点 & 应用标题 -->
        <div class="flex items-center gap-3">
          <div class="flex items-center gap-1.5">
            <span class="w-3 h-3 rounded-full bg-rose-500/90 inline-block"></span>
            <span class="w-3 h-3 rounded-full bg-amber-500/90 inline-block"></span>
            <span class="w-3 h-3 rounded-full bg-emerald-500/90 inline-block"></span>
          </div>
          <div class="h-4 w-[1px] bg-slate-800"></div>
          <div>
            <div class="flex items-center gap-2">
              <span class="font-bold text-sm tracking-tight text-white">🎙️ 智声纪要 Pro</span>
              <span class="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">macOS MVP Demo</span>
            </div>
          </div>
        </div>

        <!-- 中：全局音频播放器与进度条 -->
        <div class="flex-1 max-w-2xl flex items-center gap-3 bg-slate-950/90 border border-slate-800 rounded-xl px-3.5 py-1.5">
          <button id="btn-play-toggle" class="w-7 h-7 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center text-xs font-bold transition">
            ${state.isPlaying ? '⏸' : '▶'}
          </button>
          <div class="font-mono text-xs text-indigo-300 w-16 text-right">${formatTimestamp(state.currentTimeSeconds)}</div>
          <input
            id="audio-scrubber"
            type="range"
            min="0"
            max="${session.durationSeconds}"
            value="${state.currentTimeSeconds}"
            class="flex-1 accent-indigo-500 cursor-pointer h-1.5 bg-slate-800 rounded-lg"
          />
          <div class="font-mono text-xs text-slate-400 w-16">${formatTimestamp(session.durationSeconds)}</div>
          <select id="select-playback-rate" class="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] font-mono text-slate-200">
            ${[1.0, 1.25, 1.5, 2.0]
              .map((r) => `<option value="${r}" ${state.playbackRate === r ? 'selected' : ''}>${r}x</option>`)
              .join('')}
          </select>
        </div>

        <!-- 右：双引擎切换 + 模拟新录音/导入演练 -->
        <div class="flex items-center gap-2">
          <div class="flex items-center bg-slate-950 border border-slate-800 rounded-lg p-0.5 text-xs">
            <button
              data-engine-mode="local"
              class="px-2.5 py-1 rounded-md font-medium transition ${
                session.engineMode === 'local' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }"
            >💻 本地模型</button>
            <button
              data-engine-mode="cloud"
              class="px-2.5 py-1 rounded-md font-medium transition ${
                session.engineMode === 'cloud' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }"
            >☁️ 云端 API</button>
          </div>

          <button id="btn-simulate-incomplete" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/60 border border-slate-700 hover:border-rose-500/40 text-xs text-slate-300 hover:text-rose-200 transition" title="演示当转写未完成100%时系统如何拦截片面总结">
            🛡️ 测试“未完整转写”拦截
          </button>

          <button id="btn-simulate-import" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow transition">
            + 模拟导入/转写全流程
          </button>
        </div>
      </header>

      <!-- 次级状态栏：录音列表切换 + 时长完整性门禁状态 + 多发言人一键改名栏 -->
      <div class="bg-slate-900/60 border-b border-slate-800/80 px-4 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
        <!-- 切换示例会议/播客 -->
        <div class="flex items-center gap-2">
          <span class="text-slate-400">当前录音任务：</span>
          <div class="flex items-center gap-1.5">
            ${state.sessions
              .map(
                (s) => `
              <button
                data-switch-session="${s.id}"
                class="px-2.5 py-1 rounded-lg font-medium transition flex items-center gap-1.5 ${
                  s.id === session.id
                    ? 'bg-indigo-600/25 text-indigo-200 border border-indigo-500/50'
                    : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                }"
              >
                <span>${s.type === '深度播客节目' ? '🎧' : '📋'}</span>
                <span class="max-w-[210px] truncate">${s.title}</span>
                <span class="font-mono text-[11px] opacity-75">(${formatTimestamp(s.durationSeconds)})</span>
              </button>
            `
              )
              .join('')}
          </div>
        </div>

        <!-- 铁律1：时长完整性校验指示器 -->
        <div class="flex items-center gap-3">
          <div class="flex items-center gap-1.5 px-2.5 py-1 rounded-full ${
            coverage.isComplete
              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
              : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
          }">
            <span>${coverage.isComplete ? '🛡️ 时长校验通过:' : '⚠️ 转写未完成:'}</span>
            <span class="font-mono font-bold">${coverage.transcribedDurationFormatted} / ${coverage.totalDurationFormatted} (${coverage.coveragePercent}%)</span>
          </div>

          <!-- 铁律1.2：多发言人区分与改名 -->
          <div class="flex items-center gap-1.5">
            <span class="text-slate-400">参会发言人 (点击改名)：</span>
            ${session.speakers
              .map(
                (sp) => `
              <button
                data-rename-speaker="${sp.id}"
                class="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center gap-1 transition"
                title="默认使用发言人1/2，点击可修改为真实姓名并全局同步"
              >
                <span class="w-2 h-2 rounded-full" style="background:${sp.color}"></span>
                <span>${sp.name}</span>
                <span class="text-slate-400 text-[10px]">✎</span>
              </button>
            `
              )
              .join('')}
          </div>
        </div>
      </div>

      ${
        state.isSimulatingPipeline
          ? `<div class="bg-indigo-950/90 border-b border-indigo-500/40 px-4 py-2 flex items-center justify-between text-xs text-indigo-200">
              <div class="flex items-center gap-2">
                <span class="animate-spin inline-block">⏳</span>
                <span class="font-semibold">${state.pipelineStepText}</span>
              </div>
              <span class="font-mono text-[11px] text-indigo-300">严格执行 4 阶段流水线：确认总时长 ➔ 100%整段转写 ➔ 7类实体二次核对 ➔ 结构化纪要与Obsidian看板</span>
            </div>`
          : ''
      }

      <!-- 主体双栏工作台 -->
      <main class="flex-1 grid grid-cols-12 overflow-hidden">
        <!-- 左栏 (5/12)：带发言人区分、置信度高亮、音字联动的全量逐字稿 -->
        <aside class="col-span-5 border-r border-slate-800 flex flex-col bg-slate-950 overflow-hidden">
          <div class="p-3 border-b border-slate-800/80 bg-slate-900/40 flex items-center justify-between gap-2">
            <div>
              <h2 class="text-xs font-bold uppercase tracking-wider text-slate-200">📝 全量录音逐字稿 (100% 完整度)</h2>
              <p class="text-[11px] text-slate-400">点击任意段落时间戳跳转音频；姓名未知默认标为“发言人1、发言人2”</p>
            </div>
            <input
              id="input-transcript-search"
              type="search"
              placeholder="搜索人名/金额/关键词..."
              value="${state.searchQuery}"
              class="w-44 bg-slate-900 border border-slate-700 focus:border-indigo-500 rounded-lg px-2.5 py-1 text-xs text-slate-200"
            />
          </div>

          <div class="flex-1 overflow-y-auto p-3 space-y-2.5 select-text">
            ${filteredSegments
              .map((seg) => {
                const isCurrent =
                  Math.abs(state.currentTimeSeconds - seg.timeSeconds) < 180;
                const speakerName = getSpeakerName(session, seg.speakerId);
                return `
                <div
                  data-seek="${seg.timeSeconds}"
                  class="cursor-pointer p-3 rounded-xl border transition ${
                    seg.isUnclear
                      ? 'bg-rose-950/20 border-rose-500/40 hover:border-rose-400'
                      : isCurrent
                      ? 'bg-indigo-950/30 border-indigo-500/50'
                      : 'bg-slate-900/60 border-slate-800/80 hover:border-slate-700'
                  }"
                >
                  <div class="flex items-center justify-between gap-2 mb-1.5">
                    <div class="flex items-center gap-2">
                      <span class="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-indigo-300 font-semibold">
                        ▶ ${formatTimestamp(seg.timeSeconds)}
                      </span>
                      <span class="text-xs font-bold text-slate-100">${speakerName}</span>
                      ${renderStatementBadge(seg.statementType)}
                    </div>
                    ${
                      seg.isUnclear
                        ? '<span class="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-semibold">⚠️ 含听不清/待确认</span>'
                        : ''
                    }
                  </div>
                  <p class="text-xs text-slate-200 leading-relaxed">${seg.text}</p>
                </div>
              `;
              })
              .join('')}
          </div>
        </aside>

        <!-- 右栏 (7/12)：共识与目标看板 + 10大模块深度纪要 + 二次核对中心 + Obsidian 同步 -->
        <section class="col-span-7 flex flex-col bg-slate-950 overflow-hidden">
          <!-- 右栏顶部导航 Tabs -->
          <div class="px-4 pt-2.5 bg-slate-900/60 border-b border-slate-800 flex items-center justify-between">
            <div class="flex items-center gap-1">
              ${[
                { id: 'consensus', label: '🎯 共识与目标跟进看板 (图文重点)' },
                { id: 'minutes', label: '📑 完整会议纪要 (10大标准模块)' },
                { id: 'verify', label: `🔍 二次核对与听不清 (${unverifiedCount})` },
                { id: 'obsidian', label: '🟣 Obsidian 同步预览' }
              ]
                .map(
                  (tab) => `
                <button
                  data-right-tab="${tab.id}"
                  class="px-3.5 py-2 rounded-t-lg text-xs font-bold border-b-2 transition ${
                    state.activeRightTab === tab.id
                      ? 'bg-slate-950 text-indigo-300 border-indigo-400'
                      : 'text-slate-400 border-transparent hover:text-slate-200'
                  }"
                >${tab.label}</button>
              `
                )
                .join('')}
            </div>
          </div>

          <!-- 右栏内容滚动区 -->
          <div class="flex-1 overflow-y-auto p-4 select-text">
            ${
              state.activeRightTab === 'consensus'
                ? renderConsensusBoardTab(session, coverage)
                : state.activeRightTab === 'minutes'
                ? renderStructuredMinutesTab(session, coverage)
                : state.activeRightTab === 'verify'
                ? renderVerificationTab(session)
                : renderObsidianTab(session)
            }
          </div>
        </section>
      </main>

      <div id="toast-container"></div>
    </div>
  `;

  bindEvents();
  renderToast();
}

function bindEvents() {
  const session = getActiveSession();

  // 1. 切换录音任务
  document.querySelectorAll('[data-switch-session]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeSessionId = btn.getAttribute('data-switch-session');
      state.currentTimeSeconds = 0;
      renderApp();
    });
  });

  // 2. 切换右侧 Tab
  document.querySelectorAll('[data-right-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeRightTab = btn.getAttribute('data-right-tab');
      renderApp();
    });
  });

  document.querySelectorAll('[data-tab-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeRightTab = btn.getAttribute('data-tab-jump');
      renderApp();
    });
  });

  // 3. 点击任意时间戳跳转音频位置
  document.querySelectorAll('[data-seek]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const targetSec = Number(el.getAttribute('data-seek')) || 0;
      state.currentTimeSeconds = targetSec;
      state.isPlaying = true;
      ensurePlaybackTimer();
      showToast(`已跳转至录音 ${formatTimestamp(targetSec)} 原声回放`);
      renderApp();
    });
  });

  // 4. 播放/暂停与进度条拖拽
  const playBtn = document.getElementById('btn-play-toggle');
  if (playBtn) {
    playBtn.addEventListener('click', () => {
      state.isPlaying = !state.isPlaying;
      ensurePlaybackTimer();
      renderApp();
    });
  }

  const scrubber = document.getElementById('audio-scrubber');
  if (scrubber) {
    scrubber.addEventListener('input', (e) => {
      state.currentTimeSeconds = Number(e.target.value);
      renderApp();
    });
  }

  const rateSelect = document.getElementById('select-playback-rate');
  if (rateSelect) {
    rateSelect.addEventListener('change', (e) => {
      state.playbackRate = Number(e.target.value);
      showToast(`回放倍速已切换为 ${state.playbackRate}x`);
    });
  }

  // 5. 本地/云端双引擎切换
  document.querySelectorAll('[data-engine-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-engine-mode');
      updateActiveSession((s) => ({ ...s, engineMode: mode }));
      showToast(
        mode === 'local'
          ? '已切换至：本地离线 Whisper Large-v3 引擎（数据不出本机）'
          : '已切换至：云端高速 Whisper API（自动静音切片并发）'
      );
    });
  });

  // 6. 发言人改名
  document.querySelectorAll('[data-rename-speaker]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const spkId = btn.getAttribute('data-rename-speaker');
      const currentName = getSpeakerName(session, spkId);
      const nextName = window.prompt(
        `重命名发言人（当前为“${currentName}”，修改后全文逐字稿、纪要及 Obsidian [[双链]] 将同步更新）：`,
        currentName === '发言人1' ? '张总（业务VP）' : currentName === '发言人2' ? '李工（固件负责人）' : '王总监（财务）'
      );
      if (nextName && nextName.trim()) {
        updateActiveSession((s) => renameSpeakerInSession(s, spkId, nextName.trim()));
        showToast(`已将“${currentName}”全局更新为“${nextName.trim()}”`);
      }
    });
  });

  // 7. 行动清单勾选
  document.querySelectorAll('[data-toggle-action]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const actId = chk.getAttribute('data-toggle-action');
      updateActiveSession((s) => toggleActionItemStatus(s, actId));
      showToast('已更新目标跟进状态，并同步至 Obsidian Tasks 预览');
    });
  });

  // 8. 观点定性筛选与结构模板切换
  document.querySelectorAll('[data-filter-statement]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filterStatementType = btn.getAttribute('data-filter-statement');
      renderApp();
    });
  });

  const tplSelect = document.getElementById('select-structure-template');
  if (tplSelect) {
    tplSelect.addEventListener('change', (e) => {
      const val = e.target.value;
      updateActiveSession((s) => ({ ...s, structureTemplate: val }));
      showToast(
        val === 'default-10'
          ? '已应用：默认 10 大标准模块结构'
          : '已应用：用户自定义 OKR 纪要结构'
      );
    });
  }

  // 9. 二次核对输入框与状态按钮
  document.querySelectorAll('[data-entity-input]').forEach((inp) => {
    inp.addEventListener('change', (e) => {
      const entId = inp.getAttribute('data-entity-input');
      updateActiveSession((s) =>
        updateVerificationEntity(s, entId, { value: e.target.value })
      );
      showToast('已更新二次核对内容');
    });
  });

  document.querySelectorAll('[data-verify-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const entId = btn.getAttribute('data-verify-action');
      const status = btn.getAttribute('data-verify-status');
      updateActiveSession((s) =>
        updateVerificationEntity(s, entId, { status })
      );
      showToast(
        status === 'verified'
          ? '✅ 已标记为二次核对确认'
          : status === 'inaudible'
          ? '❓ 已标记为“听不清”（严禁猜测）'
          : '⚠️ 已标记为“待确认”'
      );
    });
  });

  // 10. 搜索框
  const searchInput = document.getElementById('input-transcript-search');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderApp();
      const refocused = document.getElementById('input-transcript-search');
      if (refocused) {
        refocused.focus();
        refocused.setSelectionRange(refocused.value.length, refocused.value.length);
      }
    });
  }

  // 11. 测试“未完整转写拦截”与“恢复 100% 完整转写”
  const btnIncomplete = document.getElementById('btn-simulate-incomplete');
  if (btnIncomplete) {
    btnIncomplete.addEventListener('click', () => {
      const isCurrentlyComplete = session.transcribedSeconds >= session.durationSeconds;
      if (isCurrentlyComplete) {
        updateActiveSession((s) => ({
          ...s,
          transcribedSeconds: Math.floor(s.durationSeconds * 0.35)
        }));
        showToast('🛡️ 已模拟仅转写开头 35%：系统已自动拦截总结生成！');
      } else {
        updateActiveSession((s) => ({
          ...s,
          transcribedSeconds: s.durationSeconds
        }));
        showToast('✅ 已恢复 100% 整段转写，纪要与共识看板已解锁');
      }
    });
  }

  const btnCompleteFull = document.getElementById('btn-complete-full-transcription');
  if (btnCompleteFull) {
    btnCompleteFull.addEventListener('click', () => {
      updateActiveSession((s) => ({
        ...s,
        transcribedSeconds: s.durationSeconds
      }));
      showToast('✅ 已完成 100% 整段录音转写，完整性校验通过！');
    });
  }

  // 12. 模拟四阶段流水线演练
  const btnSimImport = document.getElementById('btn-simulate-import');
  if (btnSimImport) {
    btnSimImport.addEventListener('click', () => {
      if (state.isSimulatingPipeline) return;
      state.isSimulatingPipeline = true;
      const steps = [
        'Stage 1/4：正在通过 ffprobe 确认录音精确总时长 (01:02:20)...',
        'Stage 2/4：正在执行 100% 整段转写 & 区分多发言人 (发言人1, 发言人2, 发言人3)...',
        'Stage 3/4：正在对人名、公司名、日期、金额、比例、点位、结论进行第二次核对 (拦截 34:18 听不清片段)...',
        'Stage 4/4：正在生成 10 大模块纪要（区分明确陈述/判断预测/未确认推测）与 Obsidian 共识跟进看板...'
      ];
      let idx = 0;
      state.pipelineStepText = steps[0];
      renderApp();

      const interval = setInterval(() => {
        idx += 1;
        if (idx < steps.length) {
          state.pipelineStepText = steps[idx];
          renderApp();
        } else {
          clearInterval(interval);
          state.isSimulatingPipeline = false;
          state.pipelineStepText = '';
          updateActiveSession((s) => ({ ...s, transcribedSeconds: s.durationSeconds }));
          showToast('🎉 全流程演练完成：100% 转写 + 二次核对 + 共识看板已就绪');
          renderApp();
        }
      }, 950);
    });
  }

  // 13. Obsidian 同步与导出交互
  const triggerObsidianSync = (openClient = false) => {
    const exported = generateObsidianMarkdown(session, {
      useWikiLinks: state.obsidianConfig.useWikiLinks,
      vaultFolder: state.obsidianConfig.folder
    });
    state.obsidianConfig.lastSyncedAt = new Date().toLocaleTimeString();
    state.activeRightTab = 'obsidian';
    renderApp();
    showToast(
      openClient
        ? `🟣 已写入本地 Vault (${exported.filePath}) 并唤起 Obsidian！`
        : `🟣 已同步至 Obsidian 预览 (${exported.filePath})`
    );
  };

  const btnQuickSync = document.getElementById('btn-quick-sync-obsidian');
  if (btnQuickSync) {
    btnQuickSync.addEventListener('click', () => triggerObsidianSync(false));
  }

  const btnWriteOpen = document.getElementById('btn-write-and-open-obsidian');
  if (btnWriteOpen) {
    btnWriteOpen.addEventListener('click', () => triggerObsidianSync(true));
  }

  const btnCopyMd = document.getElementById('btn-copy-obsidian-md');
  if (btnCopyMd) {
    btnCopyMd.addEventListener('click', () => {
      const exported = generateObsidianMarkdown(session, {
        useWikiLinks: state.obsidianConfig.useWikiLinks,
        vaultFolder: state.obsidianConfig.folder
      });
      if (navigator.clipboard) {
        navigator.clipboard.writeText(exported.markdown);
      }
      showToast('📋 已复制完整 Obsidian Markdown 到剪贴板');
    });
  }

  const btnDownloadMd = document.getElementById('btn-download-obsidian-md');
  if (btnDownloadMd) {
    btnDownloadMd.addEventListener('click', () => {
      const exported = generateObsidianMarkdown(session, {
        useWikiLinks: state.obsidianConfig.useWikiLinks,
        vaultFolder: state.obsidianConfig.folder
      });
      const blob = new Blob([exported.markdown], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${session.date}-${session.title}.md`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`💾 已下载 ${session.date}-${session.title}.md`);
    });
  }

  const chkWiki = document.getElementById('chk-wikilinks');
  if (chkWiki) {
    chkWiki.addEventListener('change', (e) => {
      state.obsidianConfig.useWikiLinks = e.target.checked;
      renderApp();
    });
  }
}

function ensurePlaybackTimer() {
  if (playbackTimer) {
    clearInterval(playbackTimer);
    playbackTimer = null;
  }
  if (!state.isPlaying) return;
  playbackTimer = setInterval(() => {
    const session = getActiveSession();
    if (state.currentTimeSeconds >= session.durationSeconds) {
      state.isPlaying = false;
      clearInterval(playbackTimer);
      renderApp();
      return;
    }
    state.currentTimeSeconds = Math.min(
      session.durationSeconds,
      Math.floor(state.currentTimeSeconds + state.playbackRate)
    );
    renderApp();
  }, 1000);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    renderApp();
  });
}
