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

function formatTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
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
        tag: name === 'write_file' ? '已写入' : '已修改',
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

export function renderMarkdown(markdown) {
  let text = String(markdown || '').replace(/\r\n/g, '\n');
  if (!text.trim()) return '';

  // Handle unclosed fenced code block while streaming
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
    const encoded = encodeURIComponent(cleanCode);
    return stash(
      `<div class="code-card">` +
      `<div class="code-head">${svgIcon('fileCode', 'ic sm')}<span class="code-lang">${escapeHtml(label)}</span><span class="grow"></span>` +
      `<button type="button" class="code-copy" data-copy="${encoded}">${svgIcon('copy', 'ic sm')}<span>复制</span></button></div>` +
      `<div class="code-pre">${renderCodeLines(cleanCode, label)}</div></div>`
    );
  });

  const inlineFormat = (line) => {
    let s = escapeHtml(line);
    s = s.replace(/`([^`\n]+)`/g, '<code class="inline-code">$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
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
      const level = Math.min(3, h[1].length);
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
    if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(`<li>${inlineFormat(lines[i].trim().replace(/^\d+\.\s+/, ''))}</li>`);
        i++;
      }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && /^\|?[\s:-]+\|[\s|:-]+$/.test(lines[i + 1].trim())) {
      const parseRow = (r) => r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => inlineFormat(c.trim()));
      const headers = parseRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) { rows.push(parseRow(lines[i])); i++; }
      out.push(`<table><thead><tr>${headers.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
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

function renderThinkBlock(turn, turnKey, manualOpenState) {
  const reasoning = String(turn.reasoning || '').trim();
  if (!reasoning) return '';
  const hasFinal = Boolean(contentToText(turn.final?.message?.content).trim());
  const isThinkingNow = Boolean(turn.live && !hasFinal && !(turn.tools || []).some((t) => t.status === 'running'));
  const key = `${turnKey}:think`;
  const isOpen = manualOpenState.has(key) ? manualOpenState.get(key) : isThinkingNow;
  const label = isThinkingNow ? '深度思考中…' : '已深度思考';

  return (
    `<div class="think-block ${isOpen ? 'is-open' : ''} ${isThinkingNow ? 'is-live' : ''}">` +
    `<button type="button" class="think-head" data-toggle-key="${escapeHtml(key)}" aria-expanded="${isOpen}">` +
    `${svgIcon('wave', 'ic sm')}<span>${escapeHtml(label)}</span>${svgIcon('chevronRight', 'ic sm think-chev')}` +
    `</button>` +
    `<div class="think-collapse"><div class="think-body"><div class="think-text">${escapeHtml(reasoning)}</div></div></div>` +
    `</div>`
  );
}

function renderToolsStrip(turn, turnKey, manualOpenState) {
  const tools = turn.tools || [];
  if (!tools.length) return '';

  const runningTool = tools.find((t) => t.status === 'running' || t.status === 'queued');
  const doneCount = tools.filter((t) => t.status === 'completed' || t.status === 'returned').length;
  const failedCount = tools.filter((t) => t.status === 'failed').length;
  const totalMs = tools.reduce((sum, t) => sum + (Number(t.progress?.durationMs || t.result?.durationMs) || 0), 0);
  const totalDur = formatDuration(totalMs);

  const groupKey = `${turnKey}:tools`;
  const isGroupOpen = manualOpenState.has(groupKey) ? manualOpenState.get(groupKey) : false;

  let summaryLabel = '';
  if (runningTool) {
    const rName = TOOL_LABELS[runningTool.call?.function?.name] || runningTool.call?.function?.name || '工具';
    summaryLabel = tools.length > 1 ? `正在${rName} (${doneCount + 1}/${tools.length})` : `正在${rName}`;
  } else if (tools.length === 1) {
    const t0 = tools[0];
    const n0 = TOOL_LABELS[t0.call?.function?.name] || t0.call?.function?.name || '工具';
    const a0 = t0.args?.path || t0.args?.command || t0.args?.query || t0.args?.url || '';
    summaryLabel = a0 ? `${n0} · ${String(a0).trim().slice(0, 28)}` : `已${n0}`;
  } else {
    summaryLabel = `已执行 ${tools.length} 项操作`;
  }

  const rowsHtml = tools.map((tool, idx) => {
    const name = tool.call?.function?.name || 'tool';
    const args = tool.args || {};
    const argPreview = args.path || args.command || args.query || args.url || args.action || '';
    const st = tool.status || 'completed';
    const isRunning = st === 'running' || st === 'queued';
    const stepKey = `${turnKey}:tool:${idx}`;
    const stdout = tool.progress?.stdout || tool.result?.stdout || '';
    const stderr = tool.progress?.stderr || tool.result?.stderr || '';
    const errText = tool.result?.error || '';
    const hasDetails = Boolean((name === 'terminal' && args.command) || stdout || stderr || errText);
    const isOpen = hasDetails && (manualOpenState.has(stepKey) ? manualOpenState.get(stepKey) : false);
    const dur = formatDuration(tool.progress?.durationMs || tool.result?.durationMs);
    const badgeClass = st === 'returned' ? 'completed' : st;

    const detailParts = [];
    if (name === 'terminal' && args.command) {
      detailParts.push(`<div class="tool-code-pre">${escapeHtml(String(args.command).slice(0, 2000))}</div>`);
    }
    if (stdout) {
      detailParts.push(`<div class="tool-code-pre">${escapeHtml(String(stdout).slice(-4000))}</div>`);
    }
    if (stderr) {
      detailParts.push(`<div class="tool-code-pre is-err">${escapeHtml(String(stderr).slice(-2000))}</div>`);
    }
    if (errText) {
      detailParts.push(`<div class="tool-err-line">${escapeHtml(errText)}</div>`);
    }

    return (
      `<div class="tool-item ${isOpen ? 'is-open' : ''} ${isRunning ? 'is-live' : ''}">` +
      `<button type="button" class="tool-row-head" ${hasDetails ? `data-toggle-key="${escapeHtml(stepKey)}"` : 'disabled'} aria-expanded="${isOpen}">` +
      `${svgIcon(toolIconName(name), 'ic sm')}` +
      `<span class="tool-row-name">${escapeHtml(TOOL_LABELS[name] || name)}</span>` +
      (argPreview ? `<span class="tool-row-arg">${escapeHtml(String(argPreview).slice(0, 56))}</span>` : '<span class="grow"></span>') +
      (dur ? `<span class="tool-row-dur">${escapeHtml(dur)}</span>` : '') +
      `<span class="wf-badge ${escapeHtml(badgeClass)}">${escapeHtml(STATUS_LABELS[st] || st)}</span>` +
      (hasDetails ? svgIcon('chevronRight', 'ic sm think-chev') : '') +
      `</button>` +
      (hasDetails ? `<div class="think-collapse"><div class="think-body"><div class="tool-row-detail">${detailParts.join('')}</div></div></div>` : '') +
      `</div>`
    );
  }).join('');

  return (
    `<div class="tool-group ${isGroupOpen ? 'is-open' : ''} ${runningTool ? 'is-live' : ''}">` +
    `<button type="button" class="think-head tool-group-head" data-toggle-key="${escapeHtml(groupKey)}" aria-expanded="${isGroupOpen}">` +
    `${svgIcon(runningTool ? toolIconName(runningTool.call?.function?.name) : 'layers', 'ic sm')}` +
    `<span>${escapeHtml(summaryLabel)}</span>` +
    (totalDur ? `<span class="tool-row-dur">${escapeHtml(totalDur)}</span>` : '') +
    (failedCount ? `<span class="wf-badge failed">${failedCount} 失败</span>` : '') +
    `${svgIcon('chevronRight', 'ic sm think-chev')}` +
    `</button>` +
    `<div class="think-collapse"><div class="think-body"><div class="tool-group-list">${rowsHtml}</div></div></div>` +
    `</div>`
  );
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
      `${svgIcon(item.kind === 'file' ? fileIconName(item.label) : 'terminal', 'ic sm')}` +
      `<span class="artifact-name">${escapeHtml(item.label)}</span>` +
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
      try { host = new URL(item.url).hostname; } catch { host = item.url; }
      return (
        `<button type="button" class="link-card" data-open-link="${encodeURIComponent(item.url)}">` +
        `<span class="link-card-icon">${svgIcon('globe', 'ic sm')}</span>` +
        `<span class="link-card-info"><span class="link-card-title">${escapeHtml(item.title || host)}</span>` +
        `<span class="link-card-url">${escapeHtml(item.url)}</span></span>` +
        `${svgIcon('external', 'ic sm')}` +
        `</button>`
      );
    }).join('') +
    `</section>`
  );
}

export function createChatView({ scrollEl, threadEl, scrollBtn, onCopy, onOpenFile, onOpenLink, onStarter }) {
  const manualOpen = new Map();
  let lastSessionId = null;
  let lastTurnSignatures = [];
  let userPinnedUp = false;
  let rafId = null;
  let pendingRenderArgs = null;

  scrollEl.addEventListener('scroll', () => {
    const gap = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
    userPinnedUp = gap > 96;
    if (scrollBtn) scrollBtn.hidden = !userPinnedUp;
  }, { passive: true });

  scrollBtn?.addEventListener('click', () => {
    userPinnedUp = false;
    scrollEl.scrollTo({ top: scrollEl.scrollHeight, behavior: 'smooth' });
    scrollBtn.hidden = true;
  });

  threadEl.addEventListener('click', (event) => {
    const togBtn = event.target.closest('[data-toggle-key]');
    if (togBtn) {
      const key = togBtn.dataset.toggleKey;
      const box = togBtn.closest('.think-block, .tool-group, .tool-item');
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
      const label = copyBtn.querySelector('span');
      if (label) {
        label.textContent = '已复制';
        setTimeout(() => { label.textContent = '复制'; }, 1200);
      }
      return;
    }
    const fileBtn = event.target.closest('[data-open-file]');
    if (fileBtn) {
      onOpenFile?.(decodeURIComponent(fileBtn.dataset.openFile || ''));
      return;
    }
    const linkBtn = event.target.closest('[data-open-link]');
    if (linkBtn) {
      event.preventDefault();
      onOpenLink?.(decodeURIComponent(linkBtn.dataset.openLink || ''));
      return;
    }
    const starter = event.target.closest('[data-starter]');
    if (starter) {
      onStarter?.(starter.dataset.starter || '');
    }
  });

  function renderTurnHtml(item, idx, sessionId) {
    if (item.type === 'user') {
      const t = formatTime(item.message?.createdAt);
      const userText = contentToText(item.message?.content);
      return `<article class="turn user">${t ? `<div class="turn-time">${t}</div>` : ''}<div class="user-bubble">${escapeHtml(userText)}</div></article>`;
    }

    const turnKey = `${sessionId || 's'}-t${idx}`;
    const thinkHtml = renderThinkBlock(item, turnKey, manualOpen);

    // Collect intermediate notes (assistant text emitted before/between tool calls) + final prose
    const noteTexts = (item.notes || []).map((n) => contentToText(n.message?.content).trim()).filter(Boolean);
    const finalText = contentToText(item.final?.message?.content).trim();
    const combinedBody = finalText || noteTexts.join('\n\n');

    const notesHtml = finalText && noteTexts.length
      ? `<div class="assistant-notes">${noteTexts.map((t) => `<div class="assistant-prose is-note">${renderMarkdown(t)}</div>`).join('')}</div>`
      : '';
    const toolsHtml = renderToolsStrip(item, turnKey, manualOpen);

    let proseHtml = '';
    if (combinedBody) {
      proseHtml = `<div class="assistant-prose">${renderMarkdown(combinedBody)}</div>`;
    } else if (item.live) {
      const statusText = STATUS_LABELS[item.status] || '正在生成…';
      proseHtml = `<div class="assistant-pending"><span>${escapeHtml(statusText)}</span></div>`;
    } else if (['failed', 'interrupted', 'cancelled'].includes(item.status) && !item.tools?.length) {
      proseHtml = `<div class="assistant-pending">${escapeHtml(STATUS_LABELS[item.status] || '已停止')}</div>`;
    }

    const linksHtml = !item.live && combinedBody ? renderLinksPanel(combinedBody) : '';
    const artifactsHtml = renderArtifactsPanel(item);
    const actionsHtml = !item.live && combinedBody
      ? `<div class="reply-actions"><button type="button" class="reply-act-btn" data-copy="${encodeURIComponent(combinedBody)}">${svgIcon('copy', 'ic sm')}<span>复制</span></button></div>`
      : '';

    return `<article class="turn assistant">${thinkHtml}${notesHtml}${toolsHtml}${proseHtml}${linksHtml}${artifactsHtml}${actionsHtml}</article>`;
  }


  // Gemini-style silky incremental prose patcher:
  // Completed blocks stay untouched; new blocks fade in softly; growing paragraph appends fading chunks without touching earlier words.
  function patchAssistantProse(existingProse, nextProse, isLive) {
    if (!isLive) {
      if (existingProse.innerHTML !== nextProse.innerHTML) {
        existingProse.innerHTML = nextProse.innerHTML;
      }
      return;
    }
    const nextKids = Array.from(nextProse.children);
    while (existingProse.children.length > nextKids.length) {
      existingProse.lastElementChild.remove();
    }
    for (let k = 0; k < nextKids.length; k++) {
      const nextEl = nextKids[k];
      const curEl = existingProse.children[k];
      if (!curEl) {
        nextEl.classList.add('stream-block-in');
        existingProse.appendChild(nextEl);
        continue;
      }
      if (curEl.tagName !== nextEl.tagName) {
        nextEl.classList.add('stream-block-in');
        existingProse.replaceChild(nextEl, curEl);
        continue;
      }
      const isLast = k === nextKids.length - 1;
      if (!isLast) {
        if (curEl.textContent !== nextEl.textContent || curEl.innerHTML !== nextEl.innerHTML) {
          curEl.innerHTML = nextEl.innerHTML;
        }
        continue;
      }
      // Last (actively streaming) block: append only newly arrived trailing text as a fading span when plain text grows
      const curText = curEl.textContent || '';
      const nextText = nextEl.textContent || '';
      const hasComplexInline = nextEl.querySelector('strong, em, code, a, br');
      const curHasComplex = curEl.querySelector('strong, em, code, a, br');
      if (curEl.tagName === 'P' && !hasComplexInline && !curHasComplex && nextText.startsWith(curText) && nextText.length > curText.length) {
        const delta = nextText.slice(curText.length);
        const span = document.createElement('span');
        span.className = 'stream-chunk';
        span.textContent = delta;
        curEl.appendChild(span);
      } else if (curEl.tagName === 'UL' || curEl.tagName === 'OL') {
        const nextLis = Array.from(nextEl.children);
        while (curEl.children.length > nextLis.length) curEl.lastElementChild.remove();
        for (let j = 0; j < nextLis.length; j++) {
          const nLi = nextLis[j];
          const cLi = curEl.children[j];
          if (!cLi) {
            nLi.classList.add('stream-block-in');
            curEl.appendChild(nLi);
          } else if (j === nextLis.length - 1) {
            const cT = cLi.textContent || '';
            const nT = nLi.textContent || '';
            if (!nLi.querySelector('strong, em, code, a') && !cLi.querySelector('strong, em, code, a') && nT.startsWith(cT) && nT.length > cT.length) {
              const span = document.createElement('span');
              span.className = 'stream-chunk';
              span.textContent = nT.slice(cT.length);
              cLi.appendChild(span);
            } else if (cLi.innerHTML !== nLi.innerHTML) {
              cLi.innerHTML = nLi.innerHTML;
            }
          } else if (cLi.innerHTML !== nLi.innerHTML) {
            cLi.innerHTML = nLi.innerHTML;
          }
        }
      } else if (curEl.innerHTML !== nextEl.innerHTML) {
        curEl.innerHTML = nextEl.innerHTML;
      }
    }
  }

  function flushRender() {
    rafId = null;
    if (!pendingRenderArgs) return;
    const { session, isActive, draft, toolOutput } = pendingRenderArgs;
    pendingRenderArgs = null;

    const sessionId = session?.id || 'empty';
    const items = replyTurns(session, isActive, 0, draft, toolOutput);

    if (!items.length) {
      if (lastSessionId !== '__empty__') {
        lastSessionId = '__empty__';
        lastTurnSignatures = [];
        threadEl.innerHTML =
          `<section class="chat-empty">` +
          `<div class="empty-mark">${svgIcon('brand', 'ic lg')}</div>` +
          `<h1>Inkvoy 本机工作台</h1>` +
          `<p>本机直连执行 · 随时暂停即刻继续</p>` +
          `<div class="starter-grid">` +
          `<button type="button" class="starter-btn" data-starter="检查当前项目目录结构并总结核心模块">${svgIcon('folder', 'ic')}<span>查看项目结构</span></button>` +
          `<button type="button" class="starter-btn" data-starter="运行本机环境检测并列出可用命令">${svgIcon('terminal', 'ic')}<span>本机环境检测</span></button>` +
          `<button type="button" class="starter-btn" data-starter="帮我排查并修复代码中的异步竞态与内存泄漏">${svgIcon('fileCode', 'ic')}<span>代码缺陷排查</span></button>` +
          `<button type="button" class="starter-btn" data-starter="搜索最新的 Android WebView 性能优化方案并整理链接">${svgIcon('globe', 'ic')}<span>联网检索资料</span></button>` +
          `</div></section>`;
      }
      return;
    }

    if (sessionId !== lastSessionId) {
      lastSessionId = sessionId;
      lastTurnSignatures = [];
      threadEl.replaceChildren();
    }

    while (threadEl.children.length > items.length) {
      threadEl.lastElementChild.remove();
      lastTurnSignatures.pop();
    }

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const sig = JSON.stringify([
        item.type,
        item.live,
        item.status,
        contentToText(item.message?.content).length,
        contentToText(item.final?.message?.content).length,
        (item.notes || []).map((n) => contentToText(n.message?.content).length),
        item.reasoning?.length || 0,
        (item.tools || []).map((t) => [t.call?.id, t.status, t.progress?.stdout?.length || 0, t.result?.stdout?.length || 0]),
      ]);
      if (sig === lastTurnSignatures[i] && threadEl.children[i]) continue;
      lastTurnSignatures[i] = sig;
      const html = renderTurnHtml(item, i, sessionId);
      const wrap = document.createElement('div');
      wrap.innerHTML = html;
      const nextNode = wrap.firstElementChild;
      const existing = threadEl.children[i];
      if (existing && existing.className === nextNode.className) {
        const curProse = existing.querySelector(':scope > .assistant-prose');
        const nextProse = nextNode.querySelector(':scope > .assistant-prose');
        if (item.type === 'assistant' && curProse && nextProse && existing.children.length === nextNode.children.length) {
          // Sync non-prose siblings (think/tools) only when changed, and smoothly patch prose in-place
          for (let c = 0; c < nextNode.children.length; c++) {
            const curChild = existing.children[c];
            const nextChild = nextNode.children[c];
            if (curChild === curProse && nextChild === nextProse) {
              patchAssistantProse(curProse, nextProse, Boolean(item.live));
            } else if (curChild.outerHTML !== nextChild.outerHTML) {
              existing.replaceChild(nextChild.cloneNode(true), curChild);
            }
          }
        } else {
          existing.innerHTML = nextNode.innerHTML;
        }
      } else if (existing) {
        threadEl.replaceChild(nextNode, existing);
      } else {
        threadEl.appendChild(nextNode);
      }
    }

    if (!userPinnedUp) {
      scrollEl.scrollTop = scrollEl.scrollHeight;
    }
  }

  function render(session, isActive, draft, toolOutput) {
    pendingRenderArgs = { session, isActive, draft, toolOutput };
    if (!rafId) rafId = requestAnimationFrame(flushRender);
  }

  return { render };
}
