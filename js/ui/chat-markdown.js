// Markdown rendering, streaming stabilization, link/artifact extraction, and incremental prose DOM sync.
// Extracted from js/ui/chat-view.js and hardened with centralized XSS sanitization.

import { svgIcon } from './icons.js';
import { highlightCode } from './syntax.js';
import { escapeHtml, safeUrl, sanitizeHtml } from './sanitize.js';
import { renderLatex } from './chat-math.js';

export { escapeHtml };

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

export function renderCodeLines(code, lang) {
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

  // Display math blocks: \[ ... \] and $$ ... $$
  work = work.replace(/\\\[([\s\S]*?)\\\]/g, (_, expr) => stash(renderLatex(expr, true)));
  work = work.replace(/\$\$([\s\S]*?)\$\$/g, (_, expr) => stash(renderLatex(expr, true)));

  const isLikelyInlineMath = (expr) => {
    const trimmed = String(expr || '').trim();
    if (!trimmed) return false;
    // Avoid mistaking plain currency prose like "$10 to $20" for math
    if (/^\d+(?:[.,]\d+)?\s+[a-zA-Z\u4e00-\u9fff]/.test(trimmed) && !/[\\^_=+\-*/<>()\[\]{}]/.test(trimmed)) {
      return false;
    }
    return true;
  };

  const inlineFormat = (line) => {
    const tokens = [];
    const put = (html) => {
      const id = tokens.length;
      tokens.push(html);
      return `\u0002INL_${id}\u0002`;
    };

    let raw = String(line || '');
    // 1. Protect inline code first so LaTeX inside backticks stays literal
    raw = raw.replace(/`([^`\n]+)`/g, (_, code) => put(`<code class="inline-code">${escapeHtml(code)}</code>`));
    // 2. Inline LaTeX: \( ... \)
    raw = raw.replace(/\\\(([^\n]+?)\\\)/g, (_, expr) => put(renderLatex(expr, false)));
    // 3. Inline LaTeX: $ ... $
    raw = raw.replace(/(?<!\\|\$)\$(?!\s|\$)([^$\n]+?)(?<!\s)\$(?!\d)/g, (full, expr) => {
      if (!isLikelyInlineMath(expr)) return full;
      return put(renderLatex(expr, false));
    });

    let s = escapeHtml(raw);
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '<em>$1</em>');
    s = s.replace(/\[([^\]]+)\]\(([^\s)]+)\)/g, (full, label, rawUrl) => {
      const checked = safeUrl(rawUrl, { allowRelative: false, allowDataImage: false });
      if (!checked) return label;
      return `<a href="${escapeHtml(checked)}" rel="noopener noreferrer" data-open-link="${encodeURIComponent(checked)}">${label}</a>`;
    });
    return s.replace(/\u0002INL_(\d+)\u0002/g, (_, idx) => tokens[Number(idx)] || '');
  };

  const isTableStart = (arr, idx) =>
    idx + 1 < arr.length &&
    arr[idx].includes('|') &&
    /^\|?[\s:-]+\|[\s|:-]+$/.test(arr[idx + 1].trim());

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
    if (isTableStart(lines, i)) {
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
      !isTableStart(lines, i) &&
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

  return sanitizeHtml(out.join('\n').replace(/\u0001BLOCK_(\d+)\u0001/g, (_, idx) => blocks[Number(idx)] || ''));
}

// Multi-line tidal fade-in (~72 visible chars across 2-3 lines)
export function applyTrailingGradient(container, tailLen = 72) {
  if (tailLen <= 0) return;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.length) return NodeFilter.FILTER_REJECT;
      if (node.parentElement?.closest('.code-card, .math-block, .math-inline')) return NodeFilter.FILTER_REJECT;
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
export function syncProseBlocks(proseEl, nextHtml, tailLen = 0) {
  const tmp = document.createElement('div');
  tmp.innerHTML = sanitizeHtml(nextHtml);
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

