// Zero-dependency local webpage & text distillation engine for Inkvoy v1.4.0.
// Strips HTML boilerplate (nav/footer/ads/scripts/SVGs), normalizes structure to compact Markdown,
// and deduplicates noisy lines before sending tool results to LLMs to save bandwidth and tokens.

const ENTITY_MAP = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&mdash;': '—',
  '&ndash;': '–',
  '&hellip;': '…',
};

const BOILERPLATE_LINE_RE = /^(?:accept all cookies?|cookie policy|privacy policy|terms of service|all rights reserved|sign in|log in|subscribe to our newsletter|follow us on|share this article|back to top|skip to (?:main )?content|关闭|登录|注册|返回顶部|隐私政策|用户协议|使用条款|版权所有|ICP备[\w-]+|京公网安备[\w-]+)$/i;

function decodeEntities(text) {
  return String(text || '')
    .replace(/&(?:nbsp|amp|lt|gt|quot|#39|apos|mdash|ndash|hellip);/gi, (m) => ENTITY_MAP[m.toLowerCase()] || m)
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    });
}

export function distillTextNoise(rawText, { maxChars = 12000 } = {}) {
  const input = String(rawText || '');
  const rawChars = input.length;
  if (!rawChars) {
    return { text: '', rawChars: 0, distilledChars: 0, savedPct: 0, truncated: false };
  }

  const lines = input.replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  const seenShort = new Set();
  let blankRun = 0;

  for (const rawLine of lines) {
    const line = rawLine.replace(/[ \t\u00A0]+/g, ' ').trim();
    if (!line) {
      blankRun++;
      if (blankRun <= 1 && out.length > 0) out.push('');
      continue;
    }
    blankRun = 0;
    if (BOILERPLATE_LINE_RE.test(line)) continue;
    // Deduplicate repeated short UI/nav lines (e.g. menu items repeated across the page)
    if (line.length <= 48 && !/^[-*#\d|>`]/.test(line)) {
      const key = line.toLowerCase();
      if (seenShort.has(key)) continue;
      seenShort.add(key);
    }
    out.push(line);
  }

  let text = out.join('\n').trim();
  let truncated = false;
  if (maxChars > 0 && text.length > maxChars) {
    text = text.slice(0, maxChars).trimEnd() + '\n…[已本地提纯截断]';
    truncated = true;
  }
  const distilledChars = text.length;
  const savedPct = rawChars > 0 ? Math.max(0, Math.round(((rawChars - distilledChars) / rawChars) * 100)) : 0;
  return { text, rawChars, distilledChars, savedPct, truncated };
}

export function distillHtmlToMarkdown(rawHtml, { maxChars = 12000, keepLinks = true } = {}) {
  const input = String(rawHtml || '');
  const rawChars = input.length;
  if (!rawChars) {
    return { text: '', rawChars: 0, distilledChars: 0, savedPct: 0, truncated: false };
  }

  // Prefer <main> or <article> body when present and substantial
  let s = input;
  const mainMatch = s.match(/<(?:main|article)\b[^>]*>([\s\S]*?)<\/(?:main|article)>/i);
  if (mainMatch && mainMatch[1] && mainMatch[1].length > 200) {
    s = mainMatch[1];
  }

  // Strip comments and non-content blocks
  s = s
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg|canvas|iframe|nav|header|footer|aside|form|button)\b[^>]*>[\s\S]*?<\/\1>/gi, '\n')
    .replace(/<(meta|link|input|hr|img)\b[^>]*\/?>/gi, '\n');

  // Preserve semantic structure
  s = s
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lvl, inner) => {
      const clean = decodeEntities(inner.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
      return clean ? `\n\n${'#'.repeat(Number(lvl))} ${clean}\n` : '\n';
    })
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_, inner) => {
      const code = decodeEntities(inner.replace(/<[^>]+>/g, '')).trim();
      return code ? `\n\`\`\`\n${code}\n\`\`\`\n` : '\n';
    })
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_, inner) => {
      const item = decodeEntities(inner.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
      return item ? `\n- ${item}` : '';
    });

  if (keepLinks) {
    s = s.replace(/<a\b[^>]*href=["'](https?:\/\/[^"'\s]+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, inner) => {
      const label = decodeEntities(inner.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
      if (!label || label.length > 120) return label || '';
      return `[${label}](${href})`;
    });
  }

  // Block separators -> newlines, then strip remaining tags
  s = s
    .replace(/<\/?(?:p|div|section|br|tr|blockquote|dl|dt|dd|table|thead|tbody)\b[^>]*>/gi, '\n')
    .replace(/<\/?(?:td|th)\b[^>]*>/gi, ' | ')
    .replace(/<[^>]+>/g, ' ');

  const decoded = decodeEntities(s);
  const res = distillTextNoise(decoded, { maxChars });
  const savedPct = rawChars > 0 ? Math.max(0, Math.round(((rawChars - res.distilledChars) / rawChars) * 100)) : 0;
  return { ...res, rawChars, savedPct };
}

export function distillToolResult(toolName, result, { dataSaver = true, maxChars = 12000 } = {}) {
  if (!dataSaver || !result || typeof result !== 'object') return result;
  if (toolName !== 'browser' && toolName !== 'web_search' && toolName !== 'web_fetch') return result;

  let changed = false;
  const next = { ...result };
  let totalRaw = 0;
  let totalDistilled = 0;

  for (const key of ['html', 'body']) {
    if (typeof next[key] === 'string' && next[key].length > 800 && /<[a-z][\s\S]*>/i.test(next[key])) {
      const d = distillHtmlToMarkdown(next[key], { maxChars });
      next[key] = d.text;
      totalRaw += d.rawChars;
      totalDistilled += d.distilledChars;
      changed = true;
    }
  }

  for (const key of ['text', 'content', 'markdown', 'excerpt', 'pageText']) {
    if (typeof next[key] === 'string' && next[key].length > 600) {
      const d = distillTextNoise(next[key], { maxChars });
      if (d.savedPct >= 8 || d.truncated) {
        next[key] = d.text;
        totalRaw += d.rawChars;
        totalDistilled += d.distilledChars;
        changed = true;
      }
    }
  }

  if (changed && totalRaw > 0) {
    next._distill = {
      rawChars: totalRaw,
      distilledChars: totalDistilled,
      savedPct: Math.max(0, Math.round(((totalRaw - totalDistilled) / totalRaw) * 100)),
    };
  }
  return next;
}
