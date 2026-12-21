import { svgIcon, fileIconName, toolIconName } from './icons.js';
import { highlightCode } from './syntax.js';
import { replyTurns, TOOL_LABELS, STATUS_LABELS } from './reply-model.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function contentToText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : (part?.text || part?.content || '')))
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

// Concise pure-text Chinese action category names for grouped tool summaries
const TOOL_CATEGORY_LABELS = {
  write_file: '写入',
  edit_file: '修改',
  read_file: '读取',
  list_files: '查看目录',
  search_files: '检索文件',
  terminal: '运行命令',
  process: '后台任务',
  web_search: '搜索',
  browser: '浏览网页',
  view_image: '查看图片',
  app_control: '操控应用',
  ask_user: '问答交互',
  update_plan: '更新计划',
  report_goal: '核验目标',
  delegate: '子代理',
  team_dispatch: '并行协作',
  save_memory: '保存记忆',
  delete_memory: '删除记忆',
  create_skill: '创建技能',
  create_mcp: '创建 MCP',
  lsposed_status: 'LSPosed 检测',
  lsp_status: 'LSPosed 检测',
  shizuku_shell: 'Shizuku 命令',
};

function toolCategoryLabel(name) {
  return TOOL_CATEGORY_LABELS[name] || TOOL_LABELS[name] || name || '操作';
}

// Stabilize incomplete markdown tokens while streaming so raw ** / ` / [text](url never flash & jump
function stabilizeStreamingMarkdown(raw) {
  let text = String(raw || '').replace(/\r\n/g, '\n');
  if (!text) return '';

  const fenceCount = (text.match(/^```/gm) || []).length;
  if (fenceCount % 2 === 1) {
    return text + '\n```';
  }

  const lastNl = text.lastIndexOf('\n');
  const head = lastNl >= 0 ? text.slice(0, lastNl + 1) : '';
  let tail = lastNl >= 0 ? text.slice(lastNl + 1) : text;

  tail = tail.replace(/\[([^\]]+)\]\([^)\s]*$/, '$1');
  if (((tail.match(/`/g) || []).length) % 2 === 1) tail += '`';
  if (((tail.match(/\*\*/g) || []).length) % 2 === 1) {
    tail = tail.endsWith('**') ? tail.slice(0, -2) : tail + '**';
  }
  if (((tail.match(/~~/g) || []).length) % 2 === 1) {
    tail = tail.endsWith('~~') ? tail.slice(0, -2) : tail + '~~';
  }
  if (/^\s*#{1,4}$/.test(tail)) tail = '';
  else if (/(?:^|[^*])\*$/.test(tail)) tail = tail.slice(0, -1);

  return head + tail;
}

export function extractLinks(text) {
  const seen = new Set();
  const links = [];
  const raw = String(text || '');
  const mdRe = /\[([^\]\n]{1,120})\]\((https?:\/\/[^\s)]+)\)/g;
  let m;
  while ((m = mdRe.exec(raw))) {
    const url = m[2].replace(/[.,;!?]+$/, '');
    if (!seen.has(url)) { seen.add(url); links.push({ title: m[1].trim(), url }); }
  }
  const bareRe = /(?<![(\["'])(https?:\/\/[^\s<>)\]"']+)/g;
  while ((m = bareRe.exec(raw))) {
    const url = m[1].replace(/[.,;!?]+$/, '');
    if (!seen.has(url)) {
      seen.add(url);
      let host = url;
      try { host = new URL(url).hostname; } catch {}
      links.push({ title: host, url });
    }
  }
  return links.slice(0, 8);
}

export function extractArtifacts(turn) {
  const map = new Map();
  for (const tool of turn.tools || []) {
    const name = tool.call?.function?.name || '';
    const args = tool.args || {};
    if ((name === 'write_file' || name === 'edit_file') && args.path) {
      const ch = tool.result?.change || {};
      const p = String(ch.path || tool.result?.path || args.path);
      const changeKind = ch.kind || (name === 'edit_file' ? 'modified' : 'created');
      let added = Number.isFinite(ch.added) ? ch.added : 0;
      let removed = Number.isFinite(ch.removed) ? ch.removed : 0;
      if (!Number.isFinite(ch.added) && typeof args.content === 'string') {
        added = args.content ? args.content.split(/\r?\n/).length : 0;
      }
      const prev = map.get(p);
      const parts = p.split('/');
      const label = parts.pop() || p;
      const dir = parts.join('/');
      map.set(p, {
        kind: 'file',
        path: p,
        label,
        dir,
        changeKind: prev?.changeKind === 'created' ? 'created' : changeKind,
        added: (prev?.added || 0) + added,
        removed: (prev?.removed || 0) + removed,
        unchanged: Boolean(tool.result?.unchanged),
        checkpointId: ch.checkpointId || prev?.checkpointId || '',
        diffPreview: ch.diffPreview || prev?.diffPreview || '',
      });
    }
  }
  return [...map.values()].slice(0, 12);
}

function renderCodeLines(code, lang) {
  const html = highlightCode(code, lang);
  const rawLines = String(code || '').split('\n');
  const lines = html.split('\n');
  const isDiff = ['diff', 'patch'].includes(String(lang || '').toLowerCase());
  return lines.map((ln, idx) => {
    let cls = 'code-line';
    if (isDiff) {
      const r = rawLines[idx] || '';
      if (r.startsWith('+') && !r.startsWith('+++')) cls += ' is-diff-add';
      else if (r.startsWith('-') && !r.startsWith('---')) cls += ' is-diff-del';
      else if (r.startsWith('@@')) cls += ' is-diff-hunk';
    }
    return `<span class="${cls}">${ln || ' '}</span>`;
  }).join('');
}

export function renderMarkdown(markdown, streaming = false) {
  let text = streaming ? stabilizeStreamingMarkdown(markdown) : String(markdown || '').replace(/\r\n/g, '\n');
  if (!text.trim()) return '';

  const fenceCount = (text.match(/^```/gm) || []).length;
  if (fenceCount % 2 === 1) text += '\n```';

  const blocks = [];
  const stash = (html) => {
    const id = blocks.length;
    blocks.push(html);
    return `\n\u0001BLOCK_${id}\u0001\n`;
  };

  let work = text.replace(/```([a-zA-Z0-9_+-]*)[ \t]*\n([\s\S]*?)```/g, (_, lang, code) => {
    const cleanCode = code.replace(/\n$/, '');
    const label = lang || 'text';
    const lineCount = cleanCode ? cleanCode.split('\n').length : 0;
    const encoded = encodeURIComponent(cleanCode);
    return stash(
      `<div class="code-card">` +
      `<div class="code-head"><span class="code-lang-pill">${svgIcon('fileCode', 'ic sm')}<span class="code-lang">${escapeHtml(label)}</span></span>` +
      `<span class="code-meta">${lineCount} 行</span><span class="grow"></span>` +
      `<button type="button" class="code-copy" data-copy="${encoded}">${svgIcon('copy', 'ic sm')}<span>复制</span></button></div>` +
      `<div class="code-pre">${renderCodeLines(cleanCode, label)}</div></div>`
    );
  });

  const inlineFormat = (line) => {
    let s = escapeHtml(line);
    s = s.replace(/`([^`\n]+)`/g, '<code class="inline-code">$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '<em>$1</em>');
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) =>
      `<a href="${url}" data-open-link="${encodeURIComponent(url)}">${label}</a>`
    );
    return s;
  };

  const lines = work.split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) { i++; continue; }
    if (/^\u0001BLOCK_\d+\u0001$/.test(trimmed)) { out.push(trimmed); i++; continue; }
    if (/^([-*_]){3,}$/.test(trimmed)) { out.push('<div class="md-divider"></div>'); i++; continue; }
    const h = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (h) {
      const level = Math.min(4, h[1].length);
      out.push(`<h${level}>${inlineFormat(h[2])}</h${level}>`);
      i++;
      continue;
    }
    if (trimmed.startsWith('>')) {
      const q = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        q.push(inlineFormat(lines[i].trim().replace(/^>\s?/, '')));
        i++;
      }
      out.push(`<blockquote>${q.join('<br>')}</blockquote>`);
      continue;
    }
    if (/^[-*+]\s+/.test(trimmed)) {
      const items = [];
      let isTaskList = false;
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        const body = lines[i].trim().replace(/^[-*+]\s+/, '');
        const tm = /^\[([ xX])\]\s+(.*)$/.exec(body);
        if (tm) {
          isTaskList = true;
          const checked = tm[1].toLowerCase() === 'x';
          items.push(`<li class="md-task${checked ? ' is-checked' : ''}"><span class="md-check" aria-hidden="true">${checked ? svgIcon('check', 'ic xs') : ''}</span><span>${inlineFormat(tm[2])}</span></li>`);
        } else {
          items.push(`<li>${inlineFormat(body)}</li>`);
        }
        i++;
      }
      out.push(`<ul${isTaskList ? ' class="md-task-list"' : ''}>${items.join('')}</ul>`);
      continue;
    }
    const olMatch = /^(\d+)\.\s+/.exec(trimmed);
    if (olMatch) {
      const startNum = Number(olMatch[1]) || 1;
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(`<li>${inlineFormat(lines[i].trim().replace(/^\d+\.\s+/, ''))}</li>`);
        i++;
      }
      out.push(`<ol${startNum !== 1 ? ` start="${startNum}"` : ''}>${items.join('')}</ol>`);
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && /^\|?[\s:-]+\|[\s|:-]+$/.test(lines[i + 1].trim())) {
      const parseRow = (r) => r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const headers = parseRow(line);
      const aligns = parseRow(lines[i + 1]).map((c) => {
        if (c.startsWith(':') && c.endsWith(':')) return 'center';
        if (c.endsWith(':')) return 'right';
        return 'left';
      });
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) { rows.push(parseRow(lines[i])); i++; }
      out.push(
        `<div class="table-wrap"><table><thead><tr>${headers.map((c, idx) => `<th style="text-align:${aligns[idx] || 'left'}">${inlineFormat(c)}</th>`).join('')}</tr></thead>` +
        `<tbody>${rows.map((r) => `<tr>${r.map((c, idx) => `<td style="text-align:${aligns[idx] || 'left'}">${inlineFormat(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
      );
      continue;
    }
    const para = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4}\s+\S|>|[-*+]\s+|\d+\.\s+|\u0001BLOCK_\d+\u0001$|([-*_]){3,}$)/.test(lines[i].trim())
    ) {
      para.push(inlineFormat(lines[i]));
      i++;
    }
    if (para.length) {
      out.push(`<p>${para.join('<br>')}</p>`);
    } else {
      out.push(`<p>${inlineFormat(line)}</p>`);
      i++;
    }
  }

  return out.join('\n').replace(/\u0001BLOCK_(\d+)\u0001/g, (_, idx) => blocks[Number(idx)] || '');
}

// Multi-line tidal fade-in (~72 visible chars across 2-3 lines)
function applyTrailingGradient(container, tailLen = 72) {
  if (tailLen <= 0) return;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.length) return NodeFilter.FILTER_REJECT;
      if (node.parentElement?.closest('.code-card')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const textNodes = [];
  let n;
  while ((n = walker.nextNode())) textNodes.push(n);
  if (!textNodes.length) return;

  let remaining = tailLen;
  let globalOffsetFromEnd = 0;

  for (let i = textNodes.length - 1; i >= 0 && remaining > 0; i--) {
    const tn = textNodes[i];
    const str = tn.nodeValue;
    const take = Math.min(str.length, remaining);
    const keepPrefix = str.slice(0, str.length - take);
    const tailStr = str.slice(str.length - take);

    const frag = document.createDocumentFragment();
    if (keepPrefix) frag.appendChild(document.createTextNode(keepPrefix));

    const bandSize = 2;
    for (let pos = 0; pos < tailStr.length; pos += bandSize) {
      const piece = tailStr.slice(pos, pos + bandSize);
      const distFromEnd = globalOffsetFromEnd + (tailStr.length - pos);
      const t = Math.min(1, distFromEnd / tailLen);
      const eased = t * t * (3 - 2 * t);
      const opacity = (0.04 + 0.96 * Math.pow(eased, 1.1)).toFixed(3);
      const span = document.createElement('span');
      span.className = 'stream-tail-char';
      span.style.opacity = opacity;
      span.textContent = piece;
      frag.appendChild(span);
    }

    tn.parentNode.replaceChild(frag, tn);
    globalOffsetFromEnd += take;
    remaining -= take;
  }
}

// Zero-layout-shift block-level prose sync
function syncProseBlocks(proseEl, nextHtml, tailLen = 0) {
  const tmp = document.createElement('div');
  tmp.innerHTML = nextHtml;
  if (tailLen > 0 && tmp.children.length) {
    applyTrailingGradient(tmp, tailLen);
  }
  const nextKids = Array.from(tmp.children);
  while (proseEl.children.length > nextKids.length) {
    proseEl.lastElementChild.remove();
  }
  for (let k = 0; k < nextKids.length; k++) {
    const nextEl = nextKids[k];
    const curEl = proseEl.children[k];
    const hasWave = Boolean(nextEl.querySelector('.stream-tail-char'));
    if (!curEl) {
      proseEl.appendChild(nextEl);
    } else if (curEl.tagName !== nextEl.tagName) {
      proseEl.replaceChild(nextEl, curEl);
    } else if (hasWave || curEl.querySelector('.stream-tail-char') || curEl.textContent !== nextEl.textContent) {
      if (curEl.innerHTML !== nextEl.innerHTML) {
        curEl.innerHTML = nextEl.innerHTML;
      }
    }
  }
}

function brandActivityMarkSvg(isLive) {
  return (
    `<svg class="brand-act-mark${isLive ? ' is-live' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<path class="brand-loop-base" d="M7.5 16.5a4.5 4.5 0 0 1 0-9c2.5 0 4.5 3 4.5 4.5s2 4.5 4.5 4.5a4.5 4.5 0 0 0 0-9c-2.5 0-4.5 3-4.5 4.5s-2 4.5-4.5 4.5z"/>` +
    (isLive ? `<path class="brand-loop-flow" d="M7.5 16.5a4.5 4.5 0 0 1 0-9c2.5 0 4.5 3 4.5 4.5s2 4.5 4.5 4.5a4.5 4.5 0 0 0 0-9c-2.5 0-4.5 3-4.5 4.5s-2 4.5-4.5 4.5z"/>` : '') +
    `</svg>`
  );
}

// Thinking disclosure driven ONLY by real AI-generated step summary (never raw reasoning regex slicing!)
function renderStepThinking(rawReasoning, aiTitle, isThinkingNow, thinkKey, manualOpenState, elapsedLabel) {
  if (!rawReasoning && !isThinkingNow) return '';
  const titleText = aiTitle || (isThinkingNow ? '正在思考' : '思考过程');
  const isOpen = Boolean(rawReasoning) && (manualOpenState.has(thinkKey) ? manualOpenState.get(thinkKey) : false);

  return (
    `<div class="think-disc ${isOpen ? 'is-open' : ''} ${isThinkingNow ? 'is-live' : ''}" data-think-key="${escapeHtml(thinkKey)}">` +
    `<button type="button" class="think-disc-head" ${rawReasoning ? `data-toggle-key="${escapeHtml(thinkKey)}"` : 'disabled'} aria-expanded="${isOpen}">` +
    `${brandActivityMarkSvg(isThinkingNow)}` +
    `<span class="think-disc-title${isThinkingNow ? ' is-shimmer' : ''}">${escapeHtml(titleText)}</span>` +
    (rawReasoning ? svgIcon('chevronRight', 'ic xs think-chev') : '') +
    `</button>` +
    (rawReasoning
      ? `<div class="think-collapse"><div class="think-body"><div class="think-disc-text">${escapeHtml(rawReasoning)}</div></div></div>`
      : '') +
    `</div>`
  );
}

function cleanToolArg(args) {
  const raw = [args?.query, args?.path, args?.url, args?.command, args?.action]
    .find((v) => typeof v === 'string' && v.trim() && v.trim() !== 'null' && v.trim() !== 'undefined');
  if (!raw) return '';
  const s = raw.trim().replace(/^null\s*\|\s*/i, '');
  if (!s || s === '.') return '';
  const compact = s.includes('/') && !s.startsWith('http') ? s.split('/').pop() : s;
  return compact.slice(0, 32);
}

// Pure-text default-collapsed tool summary grouped by action type (e.g. "写入 2 次 · 修改 1 次 · 运行命令 1 次")
function buildToolCountSummary(tools) {
  const counts = new Map();
  for (const t of tools) {
    const name = t.call?.function?.name || 'tool';
    const cat = toolCategoryLabel(name);
    counts.set(cat, (counts.get(cat) || 0) + 1);
  }
  return [...counts.entries()].map(([cat, n]) => `${cat} ${n} 次`).join(' · ');
}

function renderStepToolsSummary(tools, groupKey, manualOpenState) {
  if (!tools.length) return '';
  const runningTool = tools.find((t) => t.status === 'running' || t.status === 'queued');
  const isLive = Boolean(runningTool);
  const hasFailed = tools.some((t) => t.status === 'failed');
  // Collapsed by default (both live & completed) unless user explicitly expands
  const isOpen = manualOpenState.has(groupKey) ? manualOpenState.get(groupKey) : false;

  const countSummary = buildToolCountSummary(tools);
  const runningLabel = runningTool ? `正在${toolCategoryLabel(runningTool.call?.function?.name)}` : '';

  const rowsHtml = tools.map((tool, idx) => {
    const name = tool.call?.function?.name || 'tool';
    const args = tool.args || {};
    const label = toolCategoryLabel(name);
    const shortArg = cleanToolArg(args);
    const st = tool.status || 'completed';
    const normStatus = st === 'returned' ? 'completed' : st;
    const isRunning = normStatus === 'running' || normStatus === 'queued';
    const isFailed = normStatus === 'failed';
    const dur = formatDuration(tool.progress?.durationMs || tool.result?.durationMs);

    const stdout = tool.progress?.stdout || tool.result?.stdout || '';
    const stderr = tool.progress?.stderr || tool.result?.stderr || '';
    const errText = tool.result?.error || '';
    const detailParts = [];
    if (name === 'terminal' && args.command) detailParts.push(`$ ${String(args.command).slice(0, 1600)}`);
    if (stdout) detailParts.push(String(stdout).slice(-3200));
    if (stderr) detailParts.push(String(stderr).slice(-1600));
    if (errText) detailParts.push(`错误：${errText}`);
    const detail = detailParts.join('\n\n');
    const hasDetail = Boolean(detail);
    const toolKey = `${groupKey}:item:${idx}`;
    const itemOpen = hasDetail && (manualOpenState.has(toolKey) ? manualOpenState.get(toolKey) : false);

    const statusMark = isRunning
      ? brandActivityMarkSvg(true)
      : isFailed
        ? `<span class="ta-dot is-failed"></span>`
        : `<span class="ta-check">${svgIcon('check', 'ic xs')}</span>`;

    return (
      `<div class="ta-item ${itemOpen ? 'is-open' : ''} ${isRunning ? 'is-live' : ''}" data-tool-key="${escapeHtml(toolKey)}">` +
      `<button type="button" class="ta-head" ${hasDetail ? `data-toggle-key="${escapeHtml(toolKey)}"` : 'disabled'} aria-expanded="${itemOpen}">` +
      `<span class="ta-ic">${svgIcon(toolIconName(name), 'ic xs')}</span>` +
      `<span class="ta-label${isRunning ? ' is-shimmer' : ''}">${escapeHtml(label)}</span>` +
      (shortArg ? `<span class="ta-arg">${escapeHtml(shortArg)}</span>` : '') +
      `<span class="grow"></span>` +
      (dur ? `<span class="ta-dur">${escapeHtml(dur)}</span>` : '') +
      `${statusMark}` +
      (hasDetail ? svgIcon('chevronRight', 'ic xs think-chev') : '') +
      `</button>` +
      (hasDetail
        ? `<div class="think-collapse"><div class="think-body"><div class="ta-detail${errText || stderr ? ' is-err' : ''}">${escapeHtml(detail)}</div></div></div>`
        : '') +
      `</div>`
    );
  }).join('');

  return (
    `<div class="step-tools-quiet ${isOpen ? 'is-open' : ''} ${isLive ? 'is-live' : ''}" data-group-key="${escapeHtml(groupKey)}">` +
    `<button type="button" class="step-tools-head" data-toggle-key="${escapeHtml(groupKey)}" aria-expanded="${isOpen}">` +
    `<span class="step-tools-text">${escapeHtml(countSummary)}</span>` +
    `${svgIcon('chevronRight', 'ic xs think-chev')}` +
    `</button>` +
    `<div class="think-collapse"><div class="think-body"><div class="tool-activity is-grouped">${rowsHtml}</div></div></div>` +
    `</div>`
  );
}

function renderArtifactsPanel(turn, turnKey, manualOpenState, session) {
  if (turn.live) return '';
  const artifacts = extractArtifacts(turn);
  if (!artifacts.length) return '';
  const artKey = `${turnKey}:artifacts`;
  const isOpen = manualOpenState?.has(artKey) ? manualOpenState.get(artKey) : false;
  const totalAdd = artifacts.reduce((sum, it) => sum + (it.added || 0), 0);
  const totalDel = artifacts.reduce((sum, it) => sum + (it.removed || 0), 0);
  const sumAddHtml = totalAdd > 0 ? `<span class="diff-stat is-add">+${totalAdd}</span>` : '';
  const sumDelHtml = totalDel > 0 ? `<span class="diff-stat is-del">-${totalDel}</span>` : '';
  const sepHtml = (sumAddHtml || sumDelHtml) ? `<span class="step-tools-sep">·</span>` : '';
  const cpMap = new Map((session?.checkpoints || []).map((c) => [c.id, c]));
  const firstCpId = artifacts.find((a) => a.checkpointId)?.checkpointId || '';
  const mainCp = firstCpId ? cpMap.get(firstCpId) : null;
  const allReverted = Boolean(mainCp?.reverted);

  const rowsHtml = artifacts.map((item, idx) => {
    const cp = item.checkpointId ? cpMap.get(item.checkpointId) : null;
    const cpFile = cp?.files?.find((f) => f.path === item.path);
    const isRev = Boolean(cpFile?.reverted);
    const addHtml = item.added > 0 ? `<span class="diff-stat is-add">+${item.added}</span>` : '';
    const delHtml = item.removed > 0 ? `<span class="diff-stat is-del">-${item.removed}</span>` : '';
    const badgeHtml = isRev
      ? `<span class="diff-badge is-reverted">已撤回</span>`
      : item.unchanged
        ? `<span class="diff-badge">无变更</span>`
        : (!addHtml && !delHtml)
          ? `<span class="diff-badge${item.changeKind === 'created' ? ' is-new' : ''}">${item.changeKind === 'created' ? '新建' : '已改'}</span>`
          : '';
    const diffKey = `${artKey}:diff:${idx}`;
    const diffOpen = Boolean(item.diffPreview) && (manualOpenState?.has(diffKey) ? manualOpenState.get(diffKey) : false);
    const diffBlockHtml = item.diffPreview
      ? `<div class="artifact-diff-card ${diffOpen ? 'is-open' : ''}">` +
        `<div class="think-collapse"><div class="think-body"><div class="code-pre is-diff-mini">${renderCodeLines(item.diffPreview, 'diff')}</div></div></div>` +
        `</div>`
      : '';
    return (
      `<div class="artifact-item-wrap${isRev ? ' is-reverted' : ''}">` +
      `<div class="artifact-row">` +
      `<button type="button" class="artifact-row-tap" data-open-file="${encodeURIComponent(item.path)}">` +
      `<span class="artifact-row-ic">${svgIcon(fileIconName(item.label), 'ic xs')}</span>` +
      `<span class="artifact-row-main">` +
      `<span class="artifact-row-name">${escapeHtml(item.label)}</span>` +
      (item.dir ? `<span class="artifact-row-dir">${escapeHtml(item.dir)}</span>` : '') +
      `</span>` +
      `<span class="artifact-row-diff">${addHtml}${delHtml}${badgeHtml}</span>` +
      `</button>` +
      `<div class="artifact-row-acts">` +
      (item.diffPreview ? `<button type="button" class="artifact-act-btn" data-toggle-key="${escapeHtml(diffKey)}" aria-expanded="${diffOpen}">Diff</button>` : '') +
      (cp && cpFile && !isRev ? `<button type="button" class="artifact-act-btn is-revert" data-revert-file="${encodeURIComponent(item.path)}" data-cp-id="${escapeHtml(item.checkpointId)}">撤回</button>` : '') +
      `</div>` +
      `</div>` +
      diffBlockHtml +
      `</div>`
    );
  }).join('');

  const cpFooterHtml = mainCp
    ? `<div class="artifact-cp-bar">` +
      `<span class="artifact-cp-label">${allReverted ? '本轮文件修改已全部回退' : '已自动创建检查点，可随时回退'}</span>` +
      (!allReverted ? `<button type="button" class="artifact-act-btn is-revert" data-revert-cp="${escapeHtml(mainCp.id)}">回退本轮修改</button>` : '') +
      `</div>`
    : '';

  return (
    `<section class="artifacts-disc ${isOpen ? 'is-open' : ''}" data-art-key="${escapeHtml(artKey)}" aria-label="文件变更">` +
    `<button type="button" class="step-tools-head" data-toggle-key="${escapeHtml(artKey)}" aria-expanded="${isOpen}">` +
    `<span class="step-tools-text">文件变更 ${artifacts.length} 个${allReverted ? ' · 已回退' : ''}</span>` +
    `${sepHtml}${sumAddHtml}${sumDelHtml}` +
    `${svgIcon('chevronRight', 'ic xs think-chev')}` +
    `</button>` +
    `<div class="think-collapse"><div class="think-body"><div class="artifacts-strip">${rowsHtml}${cpFooterHtml}</div></div></div>` +
    `</section>`
  );
}

function renderLinksPanel(markdownText) {
  const links = extractLinks(markdownText);
  if (!links.length) return '';
  return (
    `<section class="links-panel" aria-label="相关网页链接">` +
    links.map((item) => {
      let host = '';
      try { host = new URL(item.url).hostname.replace(/^www\./, ''); } catch { host = item.url; }
      return (
        `<button type="button" class="link-card" data-open-link="${encodeURIComponent(item.url)}">` +
        `<span class="link-card-icon">${svgIcon('globe', 'ic sm')}</span>` +
        `<span class="link-card-info"><span class="link-card-title">${escapeHtml(item.title || host)}</span>` +
        `<span class="link-card-url">${escapeHtml(host)}</span></span>` +
        `${svgIcon('external', 'ic sm')}` +
        `</button>`
      );
    }).join('') +
    `</section>`
  );
}

function groupQaPages(items) {
  const pages = [];
  let i = 0;
  while (i < items.length) {
    if (items[i].type === 'user') {
      const pair = { user: items[i], assistant: null };
      if (i + 1 < items.length && items[i + 1].type === 'assistant') {
        pair.assistant = items[i + 1];
        i += 2;
      } else {
        i += 1;
      }
      pages.push(pair);
    } else {
      pages.push({ user: null, assistant: items[i] });
      i += 1;
    }
  }
  return pages;
}

export function createChatView({ scrollEl, threadEl, scrollBtn, pagerEl, onCopy, onOpenFile, onOpenLink, onStarter, onRevertFile, onRevertCheckpoint }) {
  const manualOpen = new Map();
  const streamCursor = new Map(); // streamKey -> { shown, shownFloat, target, live, lastAdvanceAt, settleFrames }
  const thinkTimers = new Map();  // thinkKey -> { startedAt, finishedMs }
  const perfMetrics = new Map();  // turnKey -> { startedAt, firstProseAt, finishedAt, chars }
  let streamTickRaf = null;
  let timerInterval = null;
  let lastSessionId = null;
  let lastPageSignatures = [];
  let lastPageCount = 0;

  // Smart Auto-Scroll State Machine
  let userDetached = false;
  let lastScrollTop = 0;
  let programmaticScrollUntil = 0;
  let rafId = null;
  let pendingRenderArgs = null;
  let currentPageIndex = 0;

  function setScrollButtonVisible(show) {
    if (!scrollBtn) return;
    const noticeVisible = !document.getElementById('chat-notice')?.hidden;
    scrollBtn.hidden = !show || noticeVisible;
  }

  function followBottomIfAttached() {
    if (userDetached) return;
    const now = performance.now();
    if (now < programmaticScrollUntil) return;
    const latestPage = threadEl.lastElementChild;
    const targetNode = latestPage?.querySelector(':scope > .turn.assistant') || latestPage;
    if (!targetNode) return;
    const viewRect = scrollEl.getBoundingClientRect();
    const contentRect = targetNode.getBoundingClientRect();
    const overflow = contentRect.bottom - viewRect.bottom + 28;
    if (overflow > 2) {
      const nextTop = Math.min(
        scrollEl.scrollHeight - scrollEl.clientHeight,
        scrollEl.scrollTop + overflow
      );
      if (nextTop > scrollEl.scrollTop + 1) {
        scrollEl.scrollTop = nextTop;
        lastScrollTop = scrollEl.scrollTop;
      }
    }
  }

  function updatePagerVisibility() {
    const pages = Array.from(threadEl.querySelectorAll('.qa-page'));
    if (!pagerEl) return;
    if (pages.length < 2) {
      pagerEl.hidden = true;
      return;
    }
    const scrollTop = scrollEl.scrollTop + 48;
    let activeIdx = 0;
    for (let i = 0; i < pages.length; i++) {
      if (pages[i].offsetTop <= scrollTop) activeIdx = i;
    }
    currentPageIndex = activeIdx;
    pagerEl.hidden = false;
    const countEl = pagerEl.querySelector('#pager-count');
    const prevBtn = pagerEl.querySelector('#pager-prev');
    const nextBtn = pagerEl.querySelector('#pager-next');
    if (countEl) countEl.textContent = `${activeIdx + 1} / ${pages.length}`;
    if (prevBtn) prevBtn.disabled = activeIdx <= 0;
    if (nextBtn) nextBtn.disabled = activeIdx >= pages.length - 1;
  }

  function jumpToPage(idx) {
    const pages = Array.from(threadEl.querySelectorAll('.qa-page'));
    const target = pages[Math.max(0, Math.min(pages.length - 1, idx))];
    if (!target) return;
    userDetached = true;
    programmaticScrollUntil = performance.now() + 450;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  pagerEl?.addEventListener('click', (e) => {
    if (e.target.closest('#pager-prev')) jumpToPage(currentPageIndex - 1);
    else if (e.target.closest('#pager-next')) jumpToPage(currentPageIndex + 1);
  });

  // Immediately detach auto-scroll the moment user wheels or touch-drags upward
  let touchStartY = null;
  scrollEl.addEventListener('touchstart', (e) => {
    if (e.touches && e.touches.length === 1) touchStartY = e.touches[0].clientY;
  }, { passive: true });
  scrollEl.addEventListener('touchmove', (e) => {
    if (touchStartY != null && e.touches && e.touches.length === 1) {
      const dy = e.touches[0].clientY - touchStartY;
      if (dy > 10 && scrollEl.scrollTop > 0) {
        userDetached = true;
        setScrollButtonVisible(true);
      }
    }
  }, { passive: true });
  scrollEl.addEventListener('touchend', () => { touchStartY = null; }, { passive: true });

  scrollEl.addEventListener('wheel', (e) => {
    if (e.deltaY < 0) {
      userDetached = true;
      setScrollButtonVisible(true);
    }
  }, { passive: true });

  scrollEl.addEventListener('scroll', () => {
    const curTop = scrollEl.scrollTop;
    const gap = scrollEl.scrollHeight - curTop - scrollEl.clientHeight;
    const isProgrammatic = performance.now() < programmaticScrollUntil;

    if (!isProgrammatic && curTop < lastScrollTop - 6) {
      userDetached = true;
    } else if (gap <= 50) {
      userDetached = false;
    }
    lastScrollTop = curTop;
    setScrollButtonVisible(userDetached && gap > 50);
    updatePagerVisibility();
  }, { passive: true });

  scrollBtn?.addEventListener('click', () => {
    userDetached = false;
    programmaticScrollUntil = performance.now() + 450;
    scrollEl.scrollTo({ top: scrollEl.scrollHeight, behavior: 'smooth' });
    setScrollButtonVisible(false);
  });

  threadEl.addEventListener('click', (event) => {
    const togBtn = event.target.closest('[data-toggle-key]');
    if (togBtn) {
      const key = togBtn.dataset.toggleKey;
      const box = togBtn.closest('.artifact-item-wrap')?.querySelector('.artifact-diff-card') && togBtn.classList.contains('artifact-act-btn') ? togBtn.closest('.artifact-item-wrap').querySelector('.artifact-diff-card') : togBtn.closest('.think-disc, .step-tools-quiet, .artifacts-disc, .ta-item');
      if (box) {
        const next = !box.classList.contains('is-open');
        manualOpen.set(key, next);
        box.classList.toggle('is-open', next);
        togBtn.setAttribute('aria-expanded', String(next));
      }
      return;
    }
    const copyBtn = event.target.closest('[data-copy]');
    if (copyBtn) {
      const text = decodeURIComponent(copyBtn.dataset.copy || '');
      onCopy?.(text);
      copyBtn.classList.add('is-copied');
      const label = copyBtn.querySelector('span');
      if (label) {
        label.textContent = '已复制';
        setTimeout(() => { label.textContent = '复制'; copyBtn.classList.remove('is-copied'); }, 1400);
      }
      return;
    }
    const revFileBtn = event.target.closest('[data-revert-file]');
    if (revFileBtn) {
      onRevertFile?.(revFileBtn.dataset.cpId || '', decodeURIComponent(revFileBtn.dataset.revertFile || ''));
      return;
    }
    const revCpBtn = event.target.closest('[data-revert-cp]');
    if (revCpBtn) {
      onRevertCheckpoint?.(revCpBtn.dataset.revertCp || '');
      return;
    }
    const fileBtn = event.target.closest('[data-open-file]');
    if (fileBtn) {
      onOpenFile?.(decodeURIComponent(fileBtn.dataset.openFile || ''));
      return;
    }
    const starterBtn = event.target.closest('[data-starter]');
    if (starterBtn) {
      onStarter?.(decodeURIComponent(starterBtn.dataset.starter || ''));
      return;
    }
    const linkBtn = event.target.closest('[data-open-link]');
    if (linkBtn) {
      event.preventDefault();
      onOpenLink?.(decodeURIComponent(linkBtn.dataset.openLink || ''));
    }
  });

  function ensureTimerTicker() {
    if (timerInterval) return;
    timerInterval = setInterval(() => {
      let anyLive = false;
      for (const [thinkKey, rec] of thinkTimers.entries()) {
        if (rec.finishedMs != null) continue;
        anyLive = true;
        const metaEl = threadEl.querySelector(`.think-disc[data-think-key="${CSS.escape(thinkKey)}"] .think-disc-meta`);
        if (metaEl) {
          metaEl.textContent = `${((Date.now() - rec.startedAt) / 1000).toFixed(1)}s`;
        }
      }
      if (!anyLive) {
        clearInterval(timerInterval);
        timerInterval = null;
      }
    }, 100);
  }

  // Bulletproof 60fps tidal ink stream — NEVER freezes half-faded!
  function pumpStreamingWave() {
    streamTickRaf = null;
    let needMore = false;
    const now = performance.now();

    for (const [streamKey, state] of streamCursor.entries()) {
      const proseEl = threadEl.querySelector(`.assistant-prose[data-stream-key="${CSS.escape(streamKey)}"]`);
      if (!proseEl) {
        streamCursor.delete(streamKey);
        continue;
      }
      const targetLen = state.target.length;
      if (state.shownFloat == null || state.shownFloat > targetLen) {
        state.shownFloat = Math.min(state.shown || 0, targetLen);
      }
      if (state.shown > targetLen) state.shown = targetLen;

      if (state.shown < targetLen) {
        state.settleFrames = null;
        state.lastAdvanceAt = now;
        const backlog = targetLen - state.shownFloat;
        const velocity = state.live
          ? Math.max(2.0, Math.min(9.0, backlog * 0.16))
          : Math.max(6.0, Math.min(18.0, backlog * 0.28));
        state.shownFloat = Math.min(targetLen, state.shownFloat + velocity);
        const nextInt = Math.floor(state.shownFloat);
        if (nextInt > state.shown || !state.live) {
          state.shown = nextInt;
          const stillRevealing = state.live || state.shown < targetLen;
          const html = renderMarkdown(state.target.slice(0, state.shown), stillRevealing);
          syncProseBlocks(proseEl, html, stillRevealing ? 72 : 0);
          followBottomIfAttached();
        }
        needMore = true;
      } else if (!state.live) {
        // Segment committed/finished: smoothly settle trailing wave to 100% solid ink
        if (state.settleFrames == null) state.settleFrames = 8;
        if (state.settleFrames > 0) {
          state.settleFrames--;
          const tailWindow = Math.max(0, Math.round((state.settleFrames / 8) * 72));
          syncProseBlocks(proseEl, renderMarkdown(state.target, false), tailWindow);
          needMore = true;
        } else {
          syncProseBlocks(proseEl, renderMarkdown(state.target, false), 0);
          proseEl.classList.remove('is-streaming');
          streamCursor.delete(streamKey);
        }
      } else {
        // Live segment caught up with buffer: if stalled > 260ms, smoothly settle opacity to 1.0 so it NEVER freezes half-faded!
        const idleMs = now - (state.lastAdvanceAt || now);
        if (idleMs < 260) {
          needMore = true;
        } else if (idleMs < 500) {
          const frac = 1 - (idleMs - 260) / 240;
          const tailWindow = Math.max(0, Math.round(frac * 72));
          syncProseBlocks(proseEl, renderMarkdown(state.target, true), tailWindow);
          needMore = true;
        } else if (!state.settledIdle) {
          state.settledIdle = true;
          syncProseBlocks(proseEl, renderMarkdown(state.target, true), 0);
        }
      }
    }

    if (needMore && !streamTickRaf) {
      streamTickRaf = requestAnimationFrame(pumpStreamingWave);
    }
  }

  function renderAssistantHtml(item, idx, sessionId, session) {
    const turnKey = `${sessionId || 's'}-t${idx}`;
    const messages = item.messages || [];
    const allTools = item.tools || [];
    const toolById = new Map();
    for (const t of allTools) {
      if (t.call?.id) toolById.set(t.call.id, t);
    }
    const stepTitles = session?.stepTitles || {};
    const msgTotalCount = session?.messages?.length || 0;

    // 1. Collect ONE unified top thinking/activity header (never duplicated or split across tool rounds!)
    const reasoningParts = [];
    let latestAiTitle = '';
    const rawVisibleTools = [];

    // 2. Group chronological messages into prose-delimited chunks:
    // Consecutive thinking/tool rounds with NO prose between them merge into ONE tool group!
    // A split ONLY happens after the AI actually streams/outputs prose text.
    const chunks = []; // { type: 'tools', tools: [] } | { type: 'prose', text, isDraft, mIdx }
    const allProseTexts = [];
    let anyProseLive = false;

    messages.forEach((msgItem, mIdx) => {
      const msg = msgItem.message || {};
      const isDraft = msgItem.key === 'draft';
      const titleLookupKey = isDraft ? `draft:${msgTotalCount}` : msgItem.key;

      const rawReasoning = String(msg.reasoning_content || '').trim();
      if (rawReasoning) reasoningParts.push(rawReasoning);

      const rawCalls = msg.tool_calls || [];
      const msgTools = [];
      for (const c of rawCalls) {
        if (c?.function?.name === 'report_status') {
          try {
            const parsed = JSON.parse(c.function.arguments || '{}');
            if (parsed?.title) latestAiTitle = String(parsed.title).trim();
          } catch {}
          continue;
        }
        const matched = c?.id ? toolById.get(c.id) : null;
        if (matched) {
          msgTools.push(matched);
          rawVisibleTools.push(matched);
        }
      }

      if (stepTitles[titleLookupKey]) {
        latestAiTitle = stepTitles[titleLookupKey];
      }

      const bodyText = contentToText(msg.content).trim();
      if (bodyText) {
        allProseTexts.push(bodyText);
        if (item.live && isDraft) anyProseLive = true;
        chunks.push({ type: 'prose', text: bodyText, isDraft, mIdx });
      }

      if (msgTools.length) {
        const lastChunk = chunks[chunks.length - 1];
        if (lastChunk && lastChunk.type === 'tools') {
          lastChunk.tools.push(...msgTools);
        } else {
          chunks.push({ type: 'tools', tools: [...msgTools] });
        }
      }
    });

    const combinedReasoning = reasoningParts.join('\n\n');
    const anyToolLive = rawVisibleTools.some((t) => t.status === 'running' || t.status === 'queued');
    const isThinkingNow = Boolean(item.live && !anyProseLive && (combinedReasoning || anyToolLive || latestAiTitle));

    // Single unified top thinking/activity timer
    const topThinkKey = `${turnKey}:top-think`;
    let elapsedLabel = '';
    if (combinedReasoning || rawVisibleTools.length || latestAiTitle || item.live) {
      let rec = thinkTimers.get(topThinkKey);
      if (!rec && item.live) {
        rec = { startedAt: Date.now(), finishedMs: null };
        thinkTimers.set(topThinkKey, rec);
      }
      if (rec) {
        if (!item.live && rec.finishedMs == null) {
          rec.finishedMs = Date.now() - rec.startedAt;
        }
        const ms = rec.finishedMs != null ? rec.finishedMs : (Date.now() - rec.startedAt);
        elapsedLabel = `${(ms / 1000).toFixed(1)}s`;
      }
    }

    const showTopHeader = Boolean(combinedReasoning || latestAiTitle || (item.live && !anyProseLive));
    const topHeaderHtml = showTopHeader
      ? renderStepThinking(
          combinedReasoning,
          latestAiTitle || (anyToolLive ? '正在执行操作' : ''),
          isThinkingNow,
          topThinkKey,
          manualOpen,
          elapsedLabel
        )
      : '';

    // Render prose-delimited chunks cleanly (NO divider unless a previous prose block already appeared!)
    const stepHtmlParts = [];
    let seenProse = false;
    let toolGroupCounter = 0;

    chunks.forEach((chunk, cIdx) => {
      if (chunk.type === 'prose') {
        const streamKey = `${turnKey}:seg:${chunk.mIdx}`;
        const segLive = Boolean(item.live && chunk.isDraft);
        const bodyText = chunk.text;
        let proseHtml = '';
        if (segLive) {
          const prev = streamCursor.get(streamKey);
          const shown = prev ? Math.min(prev.shown, bodyText.length) : 0;
          const grew = !prev || bodyText.length > prev.target.length;
          streamCursor.set(streamKey, {
            shown,
            shownFloat: prev ? Math.min(prev.shownFloat ?? shown, bodyText.length) : shown,
            target: bodyText,
            live: true,
            lastAdvanceAt: grew ? performance.now() : (prev?.lastAdvanceAt || performance.now()),
            settledIdle: grew ? false : Boolean(prev?.settledIdle),
            settleFrames: null,
          });
          const initSlice = bodyText.slice(0, Math.max(shown, Math.min(4, bodyText.length)));
          const tmp = document.createElement('div');
          tmp.innerHTML = renderMarkdown(initSlice, true);
          if (!prev?.settledIdle) applyTrailingGradient(tmp, 72);
          proseHtml = `<div class="assistant-prose is-streaming" data-stream-key="${escapeHtml(streamKey)}">${tmp.innerHTML}</div>`;
        } else {
          const prev = streamCursor.get(streamKey);
          if (prev && prev.shown < bodyText.length) {
            prev.target = bodyText;
            prev.live = false;
            prev.settledIdle = false;
            proseHtml = `<div class="assistant-prose is-streaming" data-stream-key="${escapeHtml(streamKey)}">${renderMarkdown(bodyText.slice(0, prev.shown), true)}</div>`;
          } else {
            streamCursor.delete(streamKey);
            proseHtml = `<div class="assistant-prose" data-stream-key="${escapeHtml(streamKey)}">${renderMarkdown(bodyText, false)}</div>`;
          }
        }
        const needDivider = seenProse;
        seenProse = true;
        stepHtmlParts.push(
          `<div class="turn-step${needDivider ? ' has-divider' : ''}${chunk.isDraft ? ' is-draft' : ''}" data-step-key="${escapeHtml(`${turnKey}:p:${chunk.mIdx}`)}">${proseHtml}</div>`
        );
      } else if (chunk.type === 'tools') {
        const gKey = `${turnKey}:tg:${toolGroupCounter++}`;
        const toolsHtml = renderStepToolsSummary(chunk.tools, gKey, manualOpen);
        if (toolsHtml) {
          // Only visually nest/separate under preceding prose; if before first prose, sits right under top title with zero divider!
          stepHtmlParts.push(
            `<div class="turn-step is-tool-batch${seenProse ? ' after-prose' : ''}" data-step-key="${escapeHtml(gKey)}">${toolsHtml}</div>`
          );
        }
      }
    });

    const combinedBody = allProseTexts.join('\n\n');
    const hasTools = rawVisibleTools.length > 0;

    const turnState = !item.live
      ? (['failed', 'interrupted', 'cancelled'].includes(item.status) ? 'error' : 'done')
      : anyToolLive ? 'working'
      : anyProseLive ? 'streaming'
      : 'thinking';

    let pendingHtml = '';
    if (!item.live && !stepHtmlParts.length && !topHeaderHtml && ['failed', 'interrupted', 'cancelled'].includes(item.status) && !hasTools) {
      pendingHtml = `<div class="assistant-pending">${escapeHtml(STATUS_LABELS[item.status] || '已停止')}</div>`;
    }

    const linksHtml = !item.live && combinedBody ? renderLinksPanel(combinedBody) : '';
    const artifactsHtml = renderArtifactsPanel(item, turnKey, manualOpen, session);

    // Track unobtrusive TTFT & output throughput metrics
    let perfText = '';
    let pm = perfMetrics.get(turnKey);
    if (!pm && item.live) {
      pm = { startedAt: Date.now(), firstProseAt: null, finishedAt: null, chars: 0 };
      perfMetrics.set(turnKey, pm);
    }
    if (pm) {
      if (combinedBody && pm.firstProseAt == null) pm.firstProseAt = Date.now();
      if (combinedBody) pm.chars = combinedBody.length;
      if (!item.live && pm.finishedAt == null && pm.firstProseAt != null) pm.finishedAt = Date.now();
      if (!item.live && pm.firstProseAt != null && pm.finishedAt != null) {
        const ttftSec = Math.max(0.1, (pm.firstProseAt - pm.startedAt) / 1000);
        const genSec = Math.max(0.2, (pm.finishedAt - pm.firstProseAt) / 1000);
        const cps = Math.round(pm.chars / genSec);
        perfText = `TTFT ${ttftSec.toFixed(1)}s${cps > 0 ? ` · ${cps} 字/s` : ''}`;
      }
    }

    const modelLabel = item.final?.message?.model_label || messages.at(-1)?.message?.model_label || '';
    const metaRight = [perfText, modelLabel].filter(Boolean).join(' · ');

    const actionsVisible = !item.live && Boolean(combinedBody);
    const actionsHtml =
      `<div class="reply-actions${actionsVisible ? ' is-visible' : ''}" aria-hidden="${!actionsVisible}">` +
      `<button type="button" class="reply-act-btn" data-copy="${encodeURIComponent(combinedBody || '')}" ${actionsVisible ? '' : 'tabindex="-1"'}>${svgIcon('copy', 'ic sm')}<span>复制</span></button>` +
      (metaRight ? `<span class="reply-model-tag">${escapeHtml(metaRight)}</span>` : '') +
      `</div>`;

    const stepsWrapHtml = stepHtmlParts.length ? `<div class="turn-steps">${stepHtmlParts.join('')}</div>` : '';
    return `<article class="turn assistant" data-state="${turnState}">${topHeaderHtml}${pendingHtml}${stepsWrapHtml}${linksHtml}${artifactsHtml}${actionsHtml}</article>`;
  }

  function renderPageHtml(page, idx, sessionId, isLatest, session) {
    const userHtml = page.user
      ? (() => {
          const um = page.user.message || {};
          const atts = Array.isArray(um.attachments) ? um.attachments : [];
          const refs = Array.isArray(um.references) ? um.references : [];
          const metaChips = [
            ...atts.map(a => `<span class="user-chip">${svgIcon(a?.image ? 'fileImage' : 'paperclip', 'ic sm')}<span>${escapeHtml(a?.name || a?.path || '附件')}</span></span>`),
            ...refs.map(r => `<span class="user-chip is-ref">${svgIcon(r?.kind === 'skill' ? 'puzzle' : r?.kind === 'memory' ? 'spark' : 'file', 'ic sm')}<span>@${escapeHtml(r?.label || r?.name || r?.path || '引用')}</span></span>`),
          ].join('');
          const rawText = contentToText(um.content);
          const rendered = renderMarkdown(rawText, false) || `<p>${escapeHtml(rawText)}</p>`;
          return `<article class="turn user">${metaChips ? `<div class="user-meta-chips">${metaChips}</div>` : ''}<div class="user-bubble user-prose">${rendered}</div></article>`;
        })()
      : '';
    const asstHtml = page.assistant ? renderAssistantHtml(page.assistant, idx, sessionId, session) : '';
    return `<section class="qa-page${isLatest ? ' is-latest' : ''}" data-page-idx="${idx}">${userHtml}${asstHtml}</section>`;
  }

  function patchTurnStep(curStep, nextStep) {
    curStep.className = nextStep.className;
    const sameShape =
      curStep.children.length === nextStep.children.length &&
      Array.from(curStep.children).every((el, k) => el.classList[0] === nextStep.children[k].classList[0]);

    if (!sameShape) {
      // Preserve any live streaming prose node while updating siblings cleanly
      const existingLiveProse = curStep.querySelector('.assistant-prose[data-stream-key]');
      const liveKey = existingLiveProse?.dataset.streamKey;
      curStep.innerHTML = nextStep.innerHTML;
      if (liveKey && streamCursor.has(liveKey)) {
        const replacement = curStep.querySelector(`.assistant-prose[data-stream-key="${CSS.escape(liveKey)}"]`);
        if (replacement && existingLiveProse) replacement.replaceWith(existingLiveProse);
      }
      return;
    }

    for (let c = 0; c < nextStep.children.length; c++) {
      const curChild = curStep.children[c];
      const nextChild = nextStep.children[c];
      if (curChild.classList.contains('think-disc')) {
        curChild.classList.toggle('is-live', nextChild.classList.contains('is-live'));
        const tk = nextChild.dataset.thinkKey;
        if (tk && !manualOpen.has(tk)) {
          const wantOpen = nextChild.classList.contains('is-open');
          curChild.classList.toggle('is-open', wantOpen);
          curChild.querySelector('.think-disc-head')?.setAttribute('aria-expanded', String(wantOpen));
        }
        const cTitle = curChild.querySelector('.think-disc-title');
        const nTitle = nextChild.querySelector('.think-disc-title');
        if (cTitle && nTitle) {
          cTitle.classList.toggle('is-shimmer', nTitle.classList.contains('is-shimmer'));
          if (cTitle.textContent !== nTitle.textContent) cTitle.textContent = nTitle.textContent;
        }
        const cMeta = curChild.querySelector('.think-disc-meta');
        const nMeta = nextChild.querySelector('.think-disc-meta');
        if (cMeta && nMeta && cMeta.textContent !== nMeta.textContent) cMeta.textContent = nMeta.textContent;
        const cTxt = curChild.querySelector('.think-disc-text');
        const nTxt = nextChild.querySelector('.think-disc-text');
        if (cTxt && nTxt && cTxt.textContent !== nTxt.textContent) cTxt.textContent = nTxt.textContent;
        const cMark = curChild.querySelector('.brand-act-mark');
        const nMark = nextChild.querySelector('.brand-act-mark');
        if (cMark && nMark && cMark.classList.contains('is-live') !== nMark.classList.contains('is-live')) {
          cMark.replaceWith(nMark.cloneNode(true));
        }
      } else if (curChild.classList.contains('assistant-prose')) {
        const sk = nextChild.dataset.streamKey;
        if (!sk || !streamCursor.has(sk)) {
          curChild.classList.remove('is-streaming');
          syncProseBlocks(curChild, nextChild.innerHTML, 0);
        }
      } else if (curChild.classList.contains('step-tools-quiet')) {
        curChild.classList.toggle('is-live', nextChild.classList.contains('is-live'));
        curChild.classList.toggle('is-err', nextChild.classList.contains('is-err'));
        const cHead = curChild.querySelector('.step-tools-head');
        const nHead = nextChild.querySelector('.step-tools-head');
        if (cHead && nHead && cHead.innerHTML !== nHead.innerHTML) cHead.innerHTML = nHead.innerHTML;
        const cList = curChild.querySelector('.tool-activity');
        const nList = nextChild.querySelector('.tool-activity');
        if (cList && nList && cList.innerHTML !== nList.innerHTML) cList.innerHTML = nList.innerHTML;
      } else if (curChild.outerHTML !== nextChild.outerHTML) {
        curStep.replaceChild(nextChild.cloneNode(true), curChild);
      }
    }
  }

  function flushRender() {
    rafId = null;
    if (!pendingRenderArgs) return;
    const { session, isActive, draft, toolOutput, homeMeta } = pendingRenderArgs;
    pendingRenderArgs = null;

    const sessionId = session?.id || 'empty';
    const items = replyTurns(session, isActive, 0, draft, toolOutput);
    const pages = groupQaPages(items);

    if (!pages.length) {
      const metaKey = homeMeta ? `${homeMeta.model || ''}|${homeMeta.effort || ''}|${homeMeta.search ? 1 : 0}` : '';
      const emptySig = `__empty__:${metaKey}`;
      if (lastSessionId !== emptySig) {
        lastSessionId = emptySig;
        lastPageSignatures = [];
        lastPageCount = 0;
        streamCursor.clear();
        const hr = new Date().getHours();
        const greetSub = hr >= 5 && hr < 12
          ? '早安'
          : hr >= 12 && hr < 18
            ? '下午好'
            : hr >= 18
              ? '晚上好'
              : '夜深了';
        const greetMain = hr >= 5 && hr < 12
          ? '今天准备推进什么？'
          : hr >= 12 && hr < 18
            ? '有什么要深入处理的吗？'
            : '有什么想聊或要推进的？';
        const statusParts = [
          homeMeta?.model || 'DeepSeek',
          homeMeta?.effort ? `思考 ${homeMeta.effort}` : '',
          homeMeta?.search ? '联网' : '',
        ].filter(Boolean);
        const loopSvg =
          `<svg class="home-nib" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
          `<path d="M7.5 16.5a4.5 4.5 0 0 1 0-9c2.5 0 4.5 3 4.5 4.5s2 4.5 4.5 4.5a4.5 4.5 0 0 0 0-9c-2.5 0-4.5 3-4.5 4.5s-2 4.5-4.5 4.5z"/></svg>`;
        const suggestions = [
          { text: '帮我检查当前工作区目录结构，并排查最近一次构建或运行日志', prompt: '帮我检查当前工作区目录并排查最近日志：' },
          { text: '联网检索最新资料，横向对比几个技术方案的优缺点与选型建议', prompt: '帮我联网调研并对比以下方案的核心差异：' },
        ];
        const quickActions = [
          { icon: 'fileCode', title: '代码排查与重构', prompt: '帮我排查这段代码的问题并给出精简重构方案：' },
          { icon: 'globe', title: '深度联网调研', prompt: '帮我联网调研并总结最新进展：' },
          { icon: 'terminal', title: '终端与文件操作', prompt: '帮我查看工作区文件并执行以下操作：' },
          { icon: 'layers', title: '拆解复杂任务', prompt: '帮我系统拆解以下问题并给出分步执行方案：' },
        ];
        threadEl.innerHTML =
          `<section class="chat-empty home-canvas">` +
          `<div class="home-head">` +
                    `<div class="home-greet-sub">${escapeHtml(greetSub)}</div>` +
          `<h1 class="home-title">${escapeHtml(greetMain)}</h1>` +
          `</div>` +
          `<div class="home-prompts">` +
          suggestions.map((sg) =>
            `<button type="button" class="home-prompt-row" data-starter="${encodeURIComponent(sg.prompt)}">` +
            `<span class="home-prompt-bar" aria-hidden="true"></span>` +
            `<span class="home-prompt-text">${escapeHtml(sg.text)}</span>` +
            `</button>`
          ).join('') +
          `</div>` +
          `<div class="home-actions">` +
          quickActions.map((qa) =>
            `<button type="button" class="home-act-row" data-starter="${encodeURIComponent(qa.prompt)}">` +
            `<span class="home-act-ic">${svgIcon(qa.icon, 'ic sm')}</span>` +
            `<span class="home-act-title">${escapeHtml(qa.title)}</span>` +
            `</button>`
          ).join('') +
          `</div>` +
          `</section>`;
        if (pagerEl) pagerEl.hidden = true;
        setScrollButtonVisible(false);
      }
      return;
    }

    const sessionChanged = sessionId !== lastSessionId;
    if (sessionChanged) {
      lastSessionId = sessionId;
      lastPageSignatures = [];
      lastPageCount = 0;
      userDetached = false;
      streamCursor.clear();
      threadEl.replaceChildren();
    }

    const addedNewPage = pages.length > lastPageCount && !sessionChanged;
    lastPageCount = pages.length;

    while (threadEl.children.length > pages.length) {
      threadEl.lastElementChild.remove();
      lastPageSignatures.pop();
    }

    const stepTitlesSig = session?.stepTitles ? Object.entries(session.stepTitles).map(([k, v]) => `${k}=${v}`).join('|') : '';

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      const isLatest = i === pages.length - 1;
      const a = page.assistant;
      const sig = JSON.stringify([
        isLatest,
        contentToText(page.user?.message?.content).length,
        a?.live || false,
        a?.status || '',
        (a?.messages || []).map((m) => [
          m.key,
          contentToText(m.message?.content).length,
          String(m.message?.reasoning_content || '').length,
          (m.message?.tool_calls || []).length,
        ]),
        (a?.tools || []).map((t) => [t.call?.id, t.status, t.progress?.stdout?.length || 0, t.result?.stdout?.length || 0]),
        stepTitlesSig,
      ]);
      if (sig === lastPageSignatures[i] && threadEl.children[i]) continue;
      lastPageSignatures[i] = sig;

      const html = renderPageHtml(page, i, sessionId, isLatest, session);
      const wrap = document.createElement('div');
      wrap.innerHTML = html;
      const nextPage = wrap.firstElementChild;
      const existingPage = threadEl.children[i];

      if (existingPage && existingPage.classList.contains('qa-page')) {
        existingPage.classList.toggle('is-latest', isLatest);
        const curAsst = existingPage.querySelector(':scope > .turn.assistant');
        const nextAsst = nextPage.querySelector(':scope > .turn.assistant');
        if (curAsst && nextAsst) {
          curAsst.dataset.state = nextAsst.dataset.state || 'done';
          const sameShape =
            curAsst.children.length === nextAsst.children.length &&
            Array.from(curAsst.children).every((el, k) => el.classList[0] === nextAsst.children[k].classList[0]);
          if (sameShape) {
            for (let c = 0; c < nextAsst.children.length; c++) {
              const curChild = curAsst.children[c];
              const nextChild = nextAsst.children[c];
              if (curChild.classList.contains('turn-steps')) {
                const nextSteps = Array.from(nextChild.children);
                while (curChild.children.length > nextSteps.length) curChild.lastElementChild.remove();
                for (let sIdx = 0; sIdx < nextSteps.length; sIdx++) {
                  const ns = nextSteps[sIdx];
                  const cs = curChild.children[sIdx];
                  if (!cs) {
                    curChild.appendChild(ns.cloneNode(true));
                  } else if (cs.dataset.stepKey === ns.dataset.stepKey) {
                    patchTurnStep(cs, ns);
                  } else {
                    curChild.replaceChild(ns.cloneNode(true), cs);
                  }
                }
              } else if (curChild.classList.contains('reply-actions')) {
                curChild.className = nextChild.className;
                curChild.setAttribute('aria-hidden', nextChild.getAttribute('aria-hidden') || 'false');
                if (curChild.innerHTML !== nextChild.innerHTML) curChild.innerHTML = nextChild.innerHTML;
              } else if (curChild.classList.contains('think-disc')) {
                curChild.classList.toggle('is-live', nextChild.classList.contains('is-live'));
                const tk = nextChild.dataset.thinkKey;
                if (tk && !manualOpen.has(tk)) {
                  const wantOpen = nextChild.classList.contains('is-open');
                  curChild.classList.toggle('is-open', wantOpen);
                  curChild.querySelector('.think-disc-head')?.setAttribute('aria-expanded', String(wantOpen));
                }
                const cTitle = curChild.querySelector('.think-disc-title');
                const nTitle = nextChild.querySelector('.think-disc-title');
                if (cTitle && nTitle) {
                  cTitle.classList.toggle('is-shimmer', nTitle.classList.contains('is-shimmer'));
                  if (cTitle.textContent !== nTitle.textContent) cTitle.textContent = nTitle.textContent;
                }
                const cMeta = curChild.querySelector('.think-disc-meta');
                const nMeta = nextChild.querySelector('.think-disc-meta');
                if (cMeta && nMeta && cMeta.textContent !== nMeta.textContent) cMeta.textContent = nMeta.textContent;
                const cTxt = curChild.querySelector('.think-disc-text');
                const nTxt = nextChild.querySelector('.think-disc-text');
                if (cTxt && nTxt && cTxt.textContent !== nTxt.textContent) cTxt.textContent = nTxt.textContent;
                const cMark = curChild.querySelector('.brand-act-mark');
                const nMark = nextChild.querySelector('.brand-act-mark');
                if (cMark && nMark && cMark.classList.contains('is-live') !== nMark.classList.contains('is-live')) {
                  cMark.replaceWith(nMark.cloneNode(true));
                }
              } else if (curChild.classList.contains('live-status-row')) {
                const cT = curChild.querySelector('.live-status-text');
                const nT = nextChild.querySelector('.live-status-text');
                if (cT && nT && cT.textContent !== nT.textContent) cT.textContent = nT.textContent;
              } else if (curChild.outerHTML !== nextChild.outerHTML) {
                curAsst.replaceChild(nextChild.cloneNode(true), curChild);
              }
            }
          } else {
            curAsst.replaceWith(nextAsst);
          }
        } else {
          existingPage.innerHTML = nextPage.innerHTML;
        }
      } else if (existingPage) {
        threadEl.replaceChild(nextPage, existingPage);
      } else {
        threadEl.appendChild(nextPage);
      }
    }

    if (streamCursor.size > 0 && !streamTickRaf) {
      streamTickRaf = requestAnimationFrame(pumpStreamingWave);
    }

    if (addedNewPage) {
      userDetached = false;
      setScrollButtonVisible(false);
      const latestEl = threadEl.lastElementChild;
      if (latestEl) {
        programmaticScrollUntil = performance.now() + 420;
        requestAnimationFrame(() => {
          const top = Math.max(0, latestEl.offsetTop - 12);
          scrollEl.scrollTo({ top, behavior: 'smooth' });
        });
      }
    } else if (sessionChanged) {
      userDetached = false;
      setScrollButtonVisible(false);
      const latestEl = threadEl.lastElementChild;
      if (latestEl) {
        programmaticScrollUntil = performance.now() + 180;
        requestAnimationFrame(() => {
          scrollEl.scrollTop = Math.max(0, latestEl.offsetTop - 12);
          lastScrollTop = scrollEl.scrollTop;
        });
      }
    } else if (isActive) {
      followBottomIfAttached();
    }
    updatePagerVisibility();
  }

  function render(session, isActive, draft, toolOutput, homeMeta) {
    pendingRenderArgs = { session, isActive, draft, toolOutput, homeMeta };
    if (!rafId) rafId = requestAnimationFrame(flushRender);
  }

  return { render };
}
