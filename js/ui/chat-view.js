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

function cleanStepTitle(raw, maxLen = 24) {
  const s = String(raw || '')
    .replace(/^[-*#>\d.\s]+/, '')
    .replace(/[*`"'「『【《]/g, '')
    .replace(/[：:。.!！?？]+$/, '')
    .replace(/^(?:好的|首先|接下来|然后|现在|让我|我先|我来|用户想|用户希望|需要)[，,：:\s]*/, '')
    .trim();
  if (!s) return '';
  return s.length > maxLen ? s.slice(0, maxLen) + '…' : s;
}

// Stabilize incomplete markdown tokens while streaming so raw ** / ` / [text](url never flash & jump
function stabilizeStreamingMarkdown(raw) {
  let text = String(raw || '').replace(/\r\n/g, '\n');
  if (!text) return '';

  // Close unclosed fenced code block
  const fenceCount = (text.match(/^```/gm) || []).length;
  if (fenceCount % 2 === 1) {
    return text + '\n```';
  }

  // Stabilize only the active trailing line outside code blocks
  const lastNl = text.lastIndexOf('\n');
  const head = lastNl >= 0 ? text.slice(0, lastNl + 1) : '';
  let tail = lastNl >= 0 ? text.slice(lastNl + 1) : text;

  // Hide partial incomplete markdown link tail: [label](http... -> label
  tail = tail.replace(/\[([^\]]+)\]\([^)\s]*$/, '$1');
  // Auto-close dangling inline code backtick
  if (((tail.match(/`/g) || []).length) % 2 === 1) tail += '`';
  // Auto-close dangling bold ** or strikethrough ~~
  if (((tail.match(/\*\*/g) || []).length) % 2 === 1) {
    tail = tail.endsWith('**') ? tail.slice(0, -2) : tail + '**';
  }
  if (((tail.match(/~~/g) || []).length) % 2 === 1) {
    tail = tail.endsWith('~~') ? tail.slice(0, -2) : tail + '~~';
  }
  // Strip bare trailing single '*' or '#' so heading/italic symbols don't flicker
  if (/^\s*#{1,4}$/.test(tail)) tail = '';
  else if (/(?:^|[^*])\*$/.test(tail)) tail = tail.slice(0, -1);

  return head + tail;
}

function buildWorkflowSteps(turn) {
  const steps = [];
  const rawReasoning = String(turn.reasoning || '').trim();
  const hasFinal = Boolean(contentToText(turn.final?.message?.content).trim());
  const tools = turn.tools || [];
  const hasRunningTool = tools.some((t) => t.status === 'running' || t.status === 'queued');
  const isThinkingNow = Boolean(turn.live && !hasFinal && !hasRunningTool);

  if (rawReasoning) {
    const headingRe = /(?:^|\n)\s*\*\*([^*\n]{2,36})\*\*[ \t]*(?:\n|$)/g;
    const matches = [...rawReasoning.matchAll(headingRe)];
    if (matches.length) {
      for (let i = 0; i < matches.length; i++) {
        const m = matches[i];
        const title = cleanStepTitle(m[1], 24) || `步骤 ${i + 1}`;
        const bodyStart = m.index + m[0].length;
        const bodyEnd = i + 1 < matches.length ? matches[i + 1].index : rawReasoning.length;
        const detail = rawReasoning.slice(bodyStart, bodyEnd).trim();
        const isLast = i === matches.length - 1;
        steps.push({
          id: `think-${i}`,
          kind: 'think',
          title,
          detail,
          status: isLast && isThinkingNow ? 'running' : 'completed',
        });
      }
    } else {
      const paras = rawReasoning.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
      const chunks = paras.length <= 5 ? paras : [...paras.slice(0, 4), paras.slice(4).join('\n\n')];
      chunks.forEach((chunk, i) => {
        const firstSentence = chunk.split(/[。！？!?\n]/)[0] || chunk;
        const title = cleanStepTitle(firstSentence, 22) || (i === 0 ? '梳理思路' : `推导阶段 ${i + 1}`);
        const isLast = i === chunks.length - 1;
        steps.push({
          id: `think-${i}`,
          kind: 'think',
          title,
          detail: chunk,
          status: isLast && isThinkingNow ? 'running' : 'completed',
        });
      });
    }
  }

  tools.forEach((tool, idx) => {
    const name = tool.call?.function?.name || 'tool';
    const args = tool.args || {};
    const label = TOOL_LABELS[name] || name;
    const argRaw = String(args.query || args.path || args.url || args.command || args.action || '').trim();
    const shortArg = argRaw ? (argRaw.includes('/') && !argRaw.startsWith('http') ? argRaw.split('/').pop() : argRaw).slice(0, 26) : '';
    const st = tool.status || 'completed';
    const normStatus = st === 'returned' ? 'completed' : st;
    const stdout = tool.progress?.stdout || tool.result?.stdout || '';
    const stderr = tool.progress?.stderr || tool.result?.stderr || '';
    const errText = tool.result?.error || '';
    const detailParts = [];
    if (name === 'terminal' && args.command) detailParts.push(`$ ${String(args.command).slice(0, 1600)}`);
    if (stdout) detailParts.push(String(stdout).slice(-3200));
    if (stderr) detailParts.push(String(stderr).slice(-1600));
    if (errText) detailParts.push(`错误：${errText}`);
    steps.push({
      id: `tool-${idx}`,
      kind: 'tool',
      toolName: name,
      title: shortArg ? `${label} · ${shortArg}` : label,
      detail: detailParts.join('\n\n'),
      isErr: Boolean(errText || stderr),
      dur: formatDuration(tool.progress?.durationMs || tool.result?.durationMs),
      status: normStatus,
    });
  });

  return steps;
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
      const p = String(args.path);
      map.set(p, {
        kind: 'file',
        path: p,
        label: p.split('/').pop() || p,
        tag: name === 'write_file' ? '新建' : '已修改',
      });
    }
  }
  return [...map.values()].slice(0, 10);
}

function renderCodeLines(code, lang) {
  const html = highlightCode(code, lang);
  const lines = html.split('\n');
  return lines.map((ln) => `<span class="code-line">${ln || ' '}</span>`).join('');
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
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(`<li>${inlineFormat(lines[i].trim().replace(/^[-*+]\s+/, ''))}</li>`);
        i++;
      }
      out.push(`<ul>${items.join('')}</ul>`);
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

// True Gemini-style multi-line tidal fade-in (~72 visible chars across 2-3 lines & adjacent blocks)
function applyTrailingGradient(container, tailLen = 72) {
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
      // Smooth cubic tidal curve: leading edge rises seamlessly from 0.0 -> 1.0 across ~3 lines
      const eased = t * t * (3 - 2 * t);
      const opacity = (0.02 + 0.98 * Math.pow(eased, 1.15)).toFixed(3);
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

// Zero-layout-shift block-level prose sync:
// Never touches completed blocks (0..N-2); ONLY updates the active trailing block (N-1)!
function syncProseBlocks(proseEl, nextHtml, applyWave) {
  const tmp = document.createElement('div');
  tmp.innerHTML = nextHtml;
  if (applyWave && tmp.children.length) {
    // Apply 72-char (~3 lines) tidal fade across the trailing blocks of tmp so multi-line & cross-block flow is seamless
    applyTrailingGradient(tmp, 72);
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

function extractDynamicThinkingTitle(rawReasoning, isLive) {
  const text = String(rawReasoning || '').trim();
  if (!text) return isLive ? '正在梳理思路' : '已完成思考';
  // Prefer the latest **Stage Title** generated by the AI
  const headingRe = /(?:^|\n)\s*\*\*([^*\n]{2,36})\*\*[ \t]*(?:\n|$)/g;
  const matches = [...text.matchAll(headingRe)];
  if (matches.length) {
    const latest = cleanStepTitle(matches[matches.length - 1][1], 24);
    if (latest) return latest;
  }
  // Otherwise extract a crisp clause from the latest non-empty paragraph
  const paras = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const pick = isLive ? paras[paras.length - 1] : paras[0];
  const firstClause = (pick || '').split(/[。！？!?\n；;]/)[0] || '';
  const cleaned = cleanStepTitle(firstClause, 22);
  if (cleaned && cleaned.length >= 3) return cleaned;
  return isLive ? '正在分析与规划' : '已完成思路梳理';
}

function brandActivityMarkSvg(isLive) {
  return (
    `<svg class="brand-act-mark${isLive ? ' is-live' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<path class="brand-loop-base" d="M7.5 16.5a4.5 4.5 0 0 1 0-9c2.5 0 4.5 3 4.5 4.5s2 4.5 4.5 4.5a4.5 4.5 0 0 0 0-9c-2.5 0-4.5 3-4.5 4.5s-2 4.5-4.5 4.5z"/>` +
    (isLive ? `<path class="brand-loop-flow" d="M7.5 16.5a4.5 4.5 0 0 1 0-9c2.5 0 4.5 3 4.5 4.5s2 4.5 4.5 4.5a4.5 4.5 0 0 0 0-9c-2.5 0-4.5 3-4.5 4.5s-2 4.5-4.5 4.5z"/>` : '') +
    `</svg>`
  );
}

function renderThinkingDisclosure(turn, turnKey, manualOpenState, elapsedLabel) {
  const rawReasoning = String(turn.reasoning || '').trim();
  const hasTools = Boolean((turn.tools || []).length);
  if (!rawReasoning && !turn.live) return '';
  if (!rawReasoning && hasTools) return '';

  const hasFinal = Boolean(contentToText(turn.final?.message?.content).trim());
  const isRunningTool = (turn.tools || []).some((t) => t.status === 'running' || t.status === 'queued');
  const isThinkingNow = Boolean(turn.live && !hasFinal && !isRunningTool);

  const thinkKey = `${turnKey}:think`;
  const isOpen = rawReasoning && (manualOpenState.has(thinkKey) ? manualOpenState.get(thinkKey) : isThinkingNow);
  const dynamicTitle = extractDynamicThinkingTitle(rawReasoning, isThinkingNow);
  const meta = elapsedLabel || '';

  return (
    `<div class="think-disc ${isOpen ? 'is-open' : ''} ${isThinkingNow ? 'is-live' : ''}" data-think-key="${escapeHtml(thinkKey)}">` +
    `<button type="button" class="think-disc-head" ${rawReasoning ? `data-toggle-key="${escapeHtml(thinkKey)}"` : 'disabled'} aria-expanded="${isOpen}">` +
    `${brandActivityMarkSvg(isThinkingNow)}` +
    `<span class="think-disc-title${isThinkingNow ? ' is-shimmer' : ''}">${escapeHtml(dynamicTitle)}</span>` +
    (meta ? `<span class="think-disc-meta">${escapeHtml(meta)}</span>` : '') +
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

function renderToolActivity(turn, turnKey, manualOpenState) {
  const tools = turn.tools || [];
  if (!tools.length) return '';

  const hasFinal = Boolean(contentToText(turn.final?.message?.content).trim());
  const runningTool = tools.find((t) => t.status === 'running' || t.status === 'queued');
  const isLive = Boolean(runningTool);
  const groupKey = `${turnKey}:tgroup`;
  // When > 2 tools and turn is finished, tuck into one clean collapsible line so prose breathes!
  const useGroup = tools.length > 2 && !isLive && hasFinal;
  const groupOpen = manualOpenState.has(groupKey) ? manualOpenState.get(groupKey) : false;

  const rowsHtml = tools.map((tool, idx) => {
    const name = tool.call?.function?.name || 'tool';
    const args = tool.args || {};
    const label = TOOL_LABELS[name] || name;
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
    const toolKey = `${turnKey}:tool:${idx}`;
    const isOpen = hasDetail && (manualOpenState.has(toolKey) ? manualOpenState.get(toolKey) : false);

    const statusMark = isRunning
      ? brandActivityMarkSvg(true)
      : isFailed
        ? `<span class="ta-dot is-failed"></span>`
        : `<span class="ta-check">${svgIcon('check', 'ic xs')}</span>`;

    return (
      `<div class="ta-item ${isOpen ? 'is-open' : ''} ${isRunning ? 'is-live' : ''}" data-tool-key="${escapeHtml(toolKey)}">` +
      `<button type="button" class="ta-head" ${hasDetail ? `data-toggle-key="${escapeHtml(toolKey)}"` : 'disabled'} aria-expanded="${isOpen}">` +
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

  if (useGroup) {
    return (
      `<div class="tool-group-quiet ${groupOpen ? 'is-open' : ''}" data-group-key="${escapeHtml(groupKey)}">` +
      `<button type="button" class="tg-head" data-toggle-key="${escapeHtml(groupKey)}" aria-expanded="${groupOpen}">` +
      `<span class="ta-check">${svgIcon('check', 'ic xs')}</span>` +
      `<span>已完成 ${tools.length} 项操作</span>` +
      `${svgIcon('chevronRight', 'ic xs think-chev')}` +
      `</button>` +
      `<div class="think-collapse"><div class="think-body"><div class="tool-activity is-grouped">${rowsHtml}</div></div></div>` +
      `</div>`
    );
  }

  return `<div class="tool-activity">${rowsHtml}</div>`;
}

function renderArtifactsPanel(turn) {
  if (turn.live) return '';
  const artifacts = extractArtifacts(turn);
  if (!artifacts.length) return '';
  return (
    `<section class="artifacts-panel" aria-label="本次对话产物">` +
    `<div class="artifact-grid">` +
    artifacts.map((item) =>
      `<button type="button" class="artifact-chip" ${item.kind === 'file' ? `data-open-file="${encodeURIComponent(item.path)}"` : ''}>` +
      `<span class="artifact-ic">${svgIcon(item.kind === 'file' ? fileIconName(item.label) : 'terminal', 'ic sm')}</span>` +
      `<span class="artifact-meta"><span class="artifact-name">${escapeHtml(item.label)}</span>` +
      `<span class="artifact-sub">${escapeHtml(item.path)}</span></span>` +
      `<span class="artifact-tag">${escapeHtml(item.tag)}</span>` +
      `</button>`
    ).join('') +
    `</div></section>`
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

export function createChatView({ scrollEl, threadEl, scrollBtn, pagerEl, onCopy, onOpenFile, onOpenLink, onStarter }) {
  const manualOpen = new Map();
  const streamCursor = new Map(); // turnKey -> { shown, target, live }
  const thinkTimers = new Map();  // turnKey -> { startedAt, finishedMs }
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
    const gap = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
    if (gap > 2) {
      programmaticScrollUntil = performance.now() + 120;
      scrollEl.scrollTop = scrollEl.scrollHeight - scrollEl.clientHeight;
      lastScrollTop = scrollEl.scrollTop;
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
      // User manually scrolled upward: release auto-scroll lock immediately
      userDetached = true;
    } else if (gap <= 50) {
      // User returned within bottom 50px threshold: re-engage lock cleanly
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
      const box = togBtn.closest('.think-disc, .tool-group-quiet, .ta-item, .wf-card, .wf-step');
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

  // Quiet 100ms ticker for live thinking elapsed clock (in-place textContent only, zero layout shift)
  function ensureTimerTicker() {
    if (timerInterval) return;
    timerInterval = setInterval(() => {
      let anyLive = false;
      for (const [turnKey, rec] of thinkTimers.entries()) {
        if (rec.finishedMs != null) continue;
        anyLive = true;
        const metaEl = threadEl.querySelector(`.think-disc[data-think-key="${CSS.escape(turnKey + ':think')}"] .think-disc-meta`);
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

  // 60fps smooth character-buffered ink flow (updates ONLY the active trailing block!)
  function pumpStreamingWave() {
    streamTickRaf = null;
    let needMore = false;

    for (const [turnKey, state] of streamCursor.entries()) {
      const proseEl = threadEl.querySelector(`.assistant-prose[data-turn-key="${CSS.escape(turnKey)}"]`);
      if (!proseEl) {
        streamCursor.delete(turnKey);
        continue;
      }
      const targetLen = state.target.length;
      if (state.shownFloat == null) state.shownFloat = state.shown;
      if (state.shown < targetLen) {
        const backlog = targetLen - state.shownFloat;
        // Fluid tidal velocity: ~2-7 chars per 16ms frame so 72-char wave glides across 3 lines like ink tide
        const velocity = state.live
          ? Math.max(1.6, Math.min(7.5, backlog * 0.14))
          : Math.max(5.0, Math.min(14, backlog * 0.24));
        state.shownFloat = Math.min(targetLen, state.shownFloat + velocity);
        const nextInt = Math.floor(state.shownFloat);
        if (nextInt > state.shown || !state.live) {
          state.shown = nextInt;
          const stillRevealing = state.live || state.shown < targetLen;
          const html = renderMarkdown(state.target.slice(0, state.shown), stillRevealing);
          syncProseBlocks(proseEl, html, stillRevealing);
          followBottomIfAttached();
        }
        if (state.shown < targetLen || state.live) needMore = true;
      } else if (!state.live) {
        // Let the final 72-char tidal tail finish rising cleanly before stripping wave spans
        if (state.settleFrames == null) state.settleFrames = 10;
        if (state.settleFrames > 0) {
          state.settleFrames--;
          const tailWindow = Math.max(0, Math.round((state.settleFrames / 10) * 72));
          const tmp = document.createElement('div');
          tmp.innerHTML = renderMarkdown(state.target, false);
          if (tailWindow > 0) applyTrailingGradient(tmp, tailWindow);
          syncProseBlocks(proseEl, tmp.innerHTML, false);
          needMore = true;
        } else {
          syncProseBlocks(proseEl, renderMarkdown(state.target, false), false);
          proseEl.classList.remove('is-streaming');
          streamCursor.delete(turnKey);
        }
      }
    }

    if (needMore && !streamTickRaf) {
      streamTickRaf = requestAnimationFrame(pumpStreamingWave);
    }
  }

  function renderAssistantHtml(item, idx, sessionId) {
    const turnKey = `${sessionId || 's'}-t${idx}`;
    const noteTexts = (item.notes || []).map((n) => contentToText(n.message?.content).trim()).filter(Boolean);
    const finalText = contentToText(item.final?.message?.content).trim();
    const combinedBody = finalText || noteTexts.join('\n\n');
    const hasThinking = Boolean(String(item.reasoning || '').trim());
    const hasTools = Boolean((item.tools || []).length);
    const isRunningTool = (item.tools || []).some((t) => t.status === 'running' || t.status === 'queued');
    const isThinkingNow = Boolean(item.live && hasThinking && !combinedBody && !isRunningTool);

    // Track crisp elapsed thinking time
    let elapsedLabel = '';
    if (hasThinking || hasTools) {
      let rec = thinkTimers.get(turnKey);
      if (!rec && item.live) {
        rec = { startedAt: Date.now(), finishedMs: null };
        thinkTimers.set(turnKey, rec);
        ensureTimerTicker();
      }
      if (rec) {
        if (!isThinkingNow && !isRunningTool && rec.finishedMs == null) {
          rec.finishedMs = Date.now() - rec.startedAt;
        }
        const ms = rec.finishedMs != null ? rec.finishedMs : (Date.now() - rec.startedAt);
        elapsedLabel = `${(ms / 1000).toFixed(1)}s`;
      }
    }

    // Explicit turn state machine: thinking | working | streaming | done | error
    const turnState = !item.live
      ? (['failed', 'interrupted', 'cancelled'].includes(item.status) ? 'error' : 'done')
      : isRunningTool ? 'working'
      : combinedBody ? 'streaming'
      : 'thinking';

    const thinkingHtml = renderThinkingDisclosure(item, turnKey, manualOpen, elapsedLabel);
    const toolsHtml = renderToolActivity(item, turnKey, manualOpen);

    let liveHeaderHtml = '';
    if (item.live && !thinkingHtml && !toolsHtml && !combinedBody) {
      liveHeaderHtml =
        `<div class="live-status-row">` +
        `${brandActivityMarkSvg(true)}` +
        `<span class="live-status-text is-shimmer">${escapeHtml(STATUS_LABELS[item.status] || '正在分析问题…')}</span>` +
        `</div>`;
    }

    let proseHtml = '';
    if (combinedBody) {
      if (item.live) {
        const prev = streamCursor.get(turnKey);
        const shown = prev ? Math.min(prev.shown, combinedBody.length) : 0;
        streamCursor.set(turnKey, { shown, target: combinedBody, live: true });
        const initSlice = combinedBody.slice(0, Math.max(shown, Math.min(4, combinedBody.length)));
        const tmp = document.createElement('div');
        tmp.innerHTML = renderMarkdown(initSlice, true);
        applyTrailingGradient(tmp, 72);
        proseHtml = `<div class="assistant-prose is-streaming" data-turn-key="${escapeHtml(turnKey)}">${tmp.innerHTML}</div>`;
      } else {
        const prev = streamCursor.get(turnKey);
        if (prev && prev.shown < combinedBody.length) {
          prev.target = combinedBody;
          prev.live = false;
          proseHtml = `<div class="assistant-prose is-streaming" data-turn-key="${escapeHtml(turnKey)}">${renderMarkdown(combinedBody.slice(0, prev.shown), true)}</div>`;
        } else {
          streamCursor.delete(turnKey);
          proseHtml = `<div class="assistant-prose" data-turn-key="${escapeHtml(turnKey)}">${renderMarkdown(combinedBody, false)}</div>`;
        }
      }
    } else if (!item.live && ['failed', 'interrupted', 'cancelled'].includes(item.status) && !hasTools) {
      proseHtml = `<div class="assistant-pending">${escapeHtml(STATUS_LABELS[item.status] || '已停止')}</div>`;
    }

    const linksHtml = !item.live && combinedBody ? renderLinksPanel(combinedBody) : '';
    const artifactsHtml = renderArtifactsPanel(item);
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

    const modelLabel = item.final?.message?.model_label || '';
    const metaRight = [perfText, modelLabel].filter(Boolean).join(' · ');

    // Always reserve reply-actions slot (zero layout shift!) — hidden while live, glides in on done
    const actionsVisible = !item.live && Boolean(combinedBody);
    const actionsHtml =
      `<div class="reply-actions${actionsVisible ? ' is-visible' : ''}" aria-hidden="${!actionsVisible}">` +
      `<button type="button" class="reply-act-btn" data-copy="${encodeURIComponent(combinedBody || '')}" ${actionsVisible ? '' : 'tabindex="-1"'}>${svgIcon('copy', 'ic sm')}<span>复制</span></button>` +
      (metaRight ? `<span class="reply-model-tag">${escapeHtml(metaRight)}</span>` : '') +
      `</div>`;

    return `<article class="turn assistant" data-state="${turnState}">${liveHeaderHtml}${thinkingHtml}${toolsHtml}${proseHtml}${linksHtml}${artifactsHtml}${actionsHtml}</article>`;
  }

  function renderPageHtml(page, idx, sessionId, isLatest) {
    const userHtml = page.user
      ? `<article class="turn user"><div class="user-bubble">${escapeHtml(contentToText(page.user.message?.content))}</div></article>`
      : '';
    const asstHtml = page.assistant ? renderAssistantHtml(page.assistant, idx, sessionId) : '';
    return `<section class="qa-page${isLatest ? ' is-latest' : ''}" data-page-idx="${idx}">${userHtml}${asstHtml}</section>`;
  }

  function patchWorkflowCard(curCard, nextCard) {
    curCard.classList.toggle('is-live', nextCard.classList.contains('is-live'));
    const wfKey = nextCard.dataset.wfKey;
    if (wfKey && !manualOpen.has(wfKey)) {
      const wantOpen = nextCard.classList.contains('is-open');
      curCard.classList.toggle('is-open', wantOpen);
      curCard.querySelector('.wf-head')?.setAttribute('aria-expanded', String(wantOpen));
    }
    const curTitle = curCard.querySelector('.wf-head-title');
    const nextTitle = nextCard.querySelector('.wf-head-title');
    if (curTitle && nextTitle) {
      curTitle.classList.toggle('is-shimmer', nextTitle.classList.contains('is-shimmer'));
      if (curTitle.textContent !== nextTitle.textContent) curTitle.textContent = nextTitle.textContent;
    }
    const curMeta = curCard.querySelector('.wf-head-meta');
    const nextMeta = nextCard.querySelector('.wf-head-meta');
    if (curMeta && nextMeta && curMeta.textContent !== nextMeta.textContent) curMeta.textContent = nextMeta.textContent;

    const curList = curCard.querySelector('.wf-timeline');
    const nextList = nextCard.querySelector('.wf-timeline');
    if (!curList || !nextList) return;
    const nextSteps = Array.from(nextList.children);
    while (curList.children.length > nextSteps.length) curList.lastElementChild.remove();
    for (let i = 0; i < nextSteps.length; i++) {
      const nStep = nextSteps[i];
      const cStep = curList.children[i];
      if (!cStep) {
        curList.appendChild(nStep.cloneNode(true));
      } else {
        cStep.classList.toggle('is-live', nStep.classList.contains('is-live'));
        const cNode = cStep.querySelector('.wf-node');
        const nNode = nStep.querySelector('.wf-node');
        if (cNode && nNode && cNode.className !== nNode.className) cNode.replaceWith(nNode.cloneNode(true));
        const cT = cStep.querySelector('.wf-step-title');
        const nT = nStep.querySelector('.wf-step-title');
        if (cT && nT) {
          cT.classList.toggle('is-shimmer', nT.classList.contains('is-shimmer'));
          if (cT.textContent !== nT.textContent) cT.textContent = nT.textContent;
        }
        const cD = cStep.querySelector('.wf-step-detail');
        const nD = nStep.querySelector('.wf-step-detail');
        if (cD && nD && cD.textContent !== nD.textContent) cD.textContent = nD.textContent;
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
        const greeting = hr >= 5 && hr < 12
          ? '早安，今天处理什么？'
          : hr >= 12 && hr < 18
            ? '下午好，从哪里开始？'
            : hr >= 18
              ? '晚上好，想推进什么？'
              : '夜深了，需要协助什么？';
        const statusParts = [
          homeMeta?.model || 'DeepSeek',
          homeMeta?.effort ? `思考 ${homeMeta.effort}` : '',
          homeMeta?.search ? '联网' : '',
        ].filter(Boolean);
        const nibSvg =
          `<svg class="home-nib" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
          `<path d="M7.5 16.5a4.5 4.5 0 0 1 0-9c2.5 0 4.5 3 4.5 4.5s2 4.5 4.5 4.5a4.5 4.5 0 0 0 0-9c-2.5 0-4.5 3-4.5 4.5s-2 4.5-4.5 4.5z"/></svg>`;
        const starters = [
          { icon: 'fileCode', title: '代码排查', sub: '定位报错、重构与性能分析', prompt: '帮我排查这段代码的问题并给出精简重构方案：' },
          { icon: 'globe', title: '联网调研', sub: '检索最新资料并对比方案', prompt: '帮我联网调研并对比以下方案的核心差异：' },
          { icon: 'terminal', title: '终端与文件', sub: '查看目录、日志与脚本状态', prompt: '帮我检查当前工作区目录并排查最近日志：' },
          { icon: 'layers', title: '深度拆解', sub: '梳理逻辑、架构与执行清单', prompt: '帮我系统拆解以下问题并给出分步执行方案：' },
        ];
        threadEl.innerHTML =
          `<section class="chat-empty home-canvas">` +
          `<div class="home-head">` +
          `<div class="home-status-pill">${nibSvg}<span>${escapeHtml(statusParts.join(' · '))}</span></div>` +
          `<h1 class="home-title">${escapeHtml(greeting)}</h1>` +
          `<div class="home-rule"></div>` +
          `</div>` +
          `<div class="home-grid">` +
          starters.map((st) =>
            `<button type="button" class="home-card" data-starter="${encodeURIComponent(st.prompt)}">` +
            `<span class="home-card-ic">${svgIcon(st.icon, 'ic sm')}</span>` +
            `<span class="home-card-title">${escapeHtml(st.title)}</span>` +
            `<span class="home-card-sub">${escapeHtml(st.sub)}</span>` +
            `</button>`
          ).join('') +
          `</div>` +
          `</section>`;
        if (pagerEl) pagerEl.hidden = true;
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

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      const isLatest = i === pages.length - 1;
      const a = page.assistant;
      const sig = JSON.stringify([
        isLatest,
        contentToText(page.user?.message?.content).length,
        a?.live || false,
        a?.status || '',
        contentToText(a?.final?.message?.content).length,
        (a?.notes || []).map((n) => contentToText(n.message?.content).length),
        a?.reasoning?.length || 0,
        (a?.tools || []).map((t) => [t.call?.id, t.status, t.progress?.stdout?.length || 0, t.result?.stdout?.length || 0]),
      ]);
      if (sig === lastPageSignatures[i] && threadEl.children[i]) continue;
      lastPageSignatures[i] = sig;

      const html = renderPageHtml(page, i, sessionId, isLatest);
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
              } else if (curChild.classList.contains('tool-activity')) {
                const nextRows = Array.from(nextChild.children);
                while (curChild.children.length > nextRows.length) curChild.lastElementChild.remove();
                for (let r = 0; r < nextRows.length; r++) {
                  const nr = nextRows[r];
                  const cr = curChild.children[r];
                  if (!cr) {
                    curChild.appendChild(nr.cloneNode(true));
                  } else {
                    cr.classList.toggle('is-live', nr.classList.contains('is-live'));
                    const cL = cr.querySelector('.ta-label'), nL = nr.querySelector('.ta-label');
                    if (cL && nL) cL.classList.toggle('is-shimmer', nL.classList.contains('is-shimmer'));
                    const cD = cr.querySelector('.ta-detail'), nD = nr.querySelector('.ta-detail');
                    if (cD && nD && cD.textContent !== nD.textContent) cD.textContent = nD.textContent;
                    const cH = cr.querySelector('.ta-head'), nH = nr.querySelector('.ta-head');
                    if (cH && nH && cH.innerHTML !== nH.innerHTML) cH.innerHTML = nH.innerHTML;
                  }
                }
              } else if (curChild.classList.contains('assistant-prose')) {
                const tk = nextChild.dataset.turnKey;
                if (!streamCursor.has(tk)) {
                  syncProseBlocks(curChild, nextChild.innerHTML, false);
                }
              } else if (curChild.classList.contains('reply-actions')) {
                curChild.className = nextChild.className;
                curChild.setAttribute('aria-hidden', nextChild.getAttribute('aria-hidden') || 'false');
                if (curChild.innerHTML !== nextChild.innerHTML) curChild.innerHTML = nextChild.innerHTML;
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
        programmaticScrollUntil = performance.now() + 450;
        requestAnimationFrame(() => latestEl.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      }
    } else if (sessionChanged) {
      userDetached = false;
      setScrollButtonVisible(false);
      const latestEl = threadEl.lastElementChild;
      if (latestEl) {
        programmaticScrollUntil = performance.now() + 200;
        requestAnimationFrame(() => latestEl.scrollIntoView({ behavior: 'auto', block: 'start' }));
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
