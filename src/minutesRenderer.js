/**
 * 可回听会议纪要 Markdown 渲染器（前后端共用纯 ES 模块）
 * 负责将结构化 10 章节会议纪要 Markdown 渲染为：
 * 1. 控制阅读宽度的章节结构 (doc-section / doc-h2 / topic-block / doc-h3)
 * 2. 安静克制的行内可点击时间戳胶囊 (<button class="ts-chip" data-seek="...">)
 * 3. 三类观点性质细左色条标注 (明确陈述 / 判断或预测 / 尚未确认)
 * 4. 长章节默认折叠状态与条数统计、轻量表格、章节目录 (TOC)
 */

export function parseTimeToSeconds(str = '') {
  const parts = String(str)
    .trim()
    .split(':')
    .map((n) => parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return 0;
}

export function formatTime(sec = 0) {
  const total = Math.max(0, Math.floor(Number(sec) || 0));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const rem = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function inlineHtml(text = '') {
  let html = escapeHtml(text);
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\b(\d{1,2}:\d{2}(?::\d{2})?)\b/g, (match) => {
    const sec = parseTimeToSeconds(match);
    return `<button type="button" class="ts-chip" data-seek="${sec}" aria-label="回听 ${match}">${match}</button>`;
  });
  return html;
}

export function classifyEpistemic(text = '') {
  if (/(待确认|待核|未确认|听不清|疑似|无法确认|未能|识别不清|不能当作)/.test(text)) {
    return 'unconfirmed';
  }
  if (/(判断|预测|认为|预计|目标|意向|希望|愿景)/.test(text)) {
    return 'judgment';
  }
  return 'fact';
}

function epistemicMeta(kind) {
  if (kind === 'unconfirmed') {
    return { cls: 'ep-unconfirmed', label: '尚未确认' };
  }
  if (kind === 'judgment') {
    return { cls: 'ep-forecast', label: '判断或预测' };
  }
  return { cls: 'ep-fact', label: '明确陈述' };
}

function renderSectionBody(bodyLines, options = {}) {
  const { skipEpistemic = false, sectionId = 'sec-0', toc = [] } = options;
  const blocks = [];
  let i = 0;
  let listItemCount = 0;
  let subIndex = 0;
  let inTopicBlock = false;

  const closeTopicIfOpen = () => {
    if (inTopicBlock) {
      blocks.push('</div>');
      inTopicBlock = false;
    }
  };

  while (i < bodyLines.length) {
    const raw = bodyLines[i];
    const trimmed = raw.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    if (trimmed.startsWith('### ')) {
      closeTopicIfOpen();
      subIndex += 1;
      const subTitle = trimmed.slice(4).trim();
      const subId = `${sectionId}-sub-${subIndex}`;
      toc.push({
        id: subId,
        title: subTitle,
        count: 0,
        collapsed: false,
        sub: true
      });
      blocks.push(`<div class="topic-block" id="${subId}" data-toc-section="${subId}">`);
      blocks.push(`  <h3 class="doc-h3">${escapeHtml(subTitle)}</h3>`);
      inTopicBlock = true;
      i += 1;
      continue;
    }

    if (
      trimmed.startsWith('|') &&
      i + 1 < bodyLines.length &&
      bodyLines[i + 1].trim().startsWith('|')
    ) {
      const headers = trimmed
        .split('|')
        .slice(1, -1)
        .map((c) => c.trim());
      i += 2;
      const rows = [];
      while (i < bodyLines.length && bodyLines[i].trim().startsWith('|')) {
        const cells = bodyLines[i]
          .trim()
          .split('|')
          .slice(1, -1)
          .map((c) => c.trim());
        rows.push(cells);
        i += 1;
      }
      listItemCount += rows.length;
      blocks.push(
        `<div class="table-scroll"><table class="data-table"><thead><tr>${headers
          .map((h) => `<th>${escapeHtml(h)}</th>`)
          .join('')}</tr></thead><tbody>${rows
          .map(
            (r) =>
              `<tr>${r.map((c) => `<td>${inlineHtml(c)}</td>`).join('')}</tr>`
          )
          .join('')}</tbody></table></div>`
      );
      continue;
    }

    if (trimmed.startsWith('- ')) {
      const items = [];
      while (i < bodyLines.length && bodyLines[i].trim().startsWith('- ')) {
        items.push(bodyLines[i].trim().slice(2).trim());
        i += 1;
      }
      listItemCount += items.length;
      if (skipEpistemic) {
        blocks.push(
          `<ul class="minutes-list is-plain">${items
            .map((it) => `<li>${inlineHtml(it)}</li>`)
            .join('')}</ul>`
        );
      } else {
        blocks.push(
          `<ul class="minutes-list">${items
            .map((it) => {
              const kind = classifyEpistemic(it);
              const meta = epistemicMeta(kind);
              return `<li class="ep-item ${meta.cls}" data-ep="${kind}"><span class="ep-body">${inlineHtml(
                it
              )}</span><span class="ep-tag ${meta.cls}">${meta.label}</span></li>`;
            })
            .join('')}</ul>`
        );
      }
      continue;
    }

    blocks.push(`<p class="minutes-para">${inlineHtml(trimmed)}</p>`);
    i += 1;
  }

  closeTopicIfOpen();
  return {
    bodyHtml: blocks.join('\n'),
    itemCount: listItemCount
  };
}

export function renderMinutesMarkdown(md = '') {
  if (!md || !String(md).trim()) {
    return { html: '', toc: [], seekCount: 0 };
  }

  const lines = String(md).split(/\r?\n/);
  const filteredLines = [];
  for (const line of lines) {
    if (filteredLines.length === 0 && line.trim().startsWith('# ')) {
      continue;
    }
    filteredLines.push(line);
  }

  // 按二级标题 ## 切分章节
  const rawSections = [];
  let current = null;
  for (const line of filteredLines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('## ')) {
      if (current) rawSections.push(current);
      current = {
        title: trimmed.slice(3).trim(),
        lines: []
      };
    } else if (current) {
      current.lines.push(line);
    } else if (trimmed) {
      // 若正文前没有 ## 标题，兜底归入一节
      current = { title: '纪要正文', lines: [line] };
    }
  }
  if (current) rawSections.push(current);

  const toc = [];
  const sectionsHtml = [];

  rawSections.forEach((sec, idx) => {
    const secId = `sec-${idx + 1}`;
    const bodyId = `body-${secId}`;
    const isCore = sec.title.includes('核心结论');
    const isInfo = sec.title.includes('会议基本信息');
    const isCollapsed = sec.title.includes('按时间顺序') || sec.title.includes('听不清');

    const tocEntry = {
      id: secId,
      title: sec.title,
      count: 0,
      collapsed: isCollapsed,
      sub: false
    };
    toc.push(tocEntry);

    const { bodyHtml, itemCount } = renderSectionBody(sec.lines, {
      skipEpistemic: isInfo || isCollapsed,
      sectionId: secId,
      toc
    });
    tocEntry.count = itemCount;

    if (isCollapsed) {
      sectionsHtml.push(`
<section class="doc-section is-collapsible" id="${secId}" data-toc-section="${secId}">
  <button type="button" class="collapse-toggle" aria-expanded="false" data-collapse-id="${bodyId}">
    <span class="collapse-toggle-left">
      <svg class="collapse-chevron" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <span class="doc-h2-inline">${escapeHtml(sec.title)}</span>
      <span class="count-tag tnum">${itemCount} 条</span>
    </span>
    <span class="collapse-hint">点击展开</span>
  </button>
  <div class="collapse-body" id="${bodyId}" hidden>
    ${bodyHtml}
  </div>
</section>`);
    } else {
      const extraClass = isCore ? ' core-conclusion' : '';
      const wrappedBody = sec.title.includes('一页摘要')
        ? `<div class="summary-prose">\n${bodyHtml}\n</div>`
        : bodyHtml;
      sectionsHtml.push(`
<section class="doc-section${extraClass}" id="${secId}" data-toc-section="${secId}">
  <h2 class="doc-h2">${escapeHtml(sec.title)}</h2>
  ${wrappedBody}
</section>`);
    }
  });

  const html = sectionsHtml.join('\n');
  const seekMatches = html.match(/data-seek="\d+"/g);
  const seekCount = seekMatches ? seekMatches.length : 0;

  return { html, toc, seekCount };
}
