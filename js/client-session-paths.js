// Per-session workspace subpath isolation & bounded line-diff utilities.
// Extracted from js/client.js for modular maintainability.

export function sessionDirFor(id) {
  const clean = String(id || 'default').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'default';
  return 'sessions/s-' + clean;
}

export function normalizeWorkspacePath(rawPath, sessionDir = '') {
  const raw = String(rawPath ?? '').trim().replace(/\\/g, '/');
  const base = String(sessionDir || '').replace(/^\/+|\/+$/g, '');
  let combined = '';
  if (!raw || raw === '.') {
    combined = base;
  } else if (raw === '/workspace' || raw === '/workspace/') {
    combined = '';
  } else if (raw.startsWith('/workspace/')) {
    combined = raw.slice(11);
  } else if (raw.startsWith('/')) {
    combined = raw.slice(1);
  } else {
    combined = base ? `${base}/${raw}` : raw;
  }
  const parts = combined.split('/');
  const out = [];
  for (const seg of parts) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (!out.length) throw new Error('路径不能超出工作区根目录');
      out.pop();
    } else {
      out.push(seg);
    }
  }
  return out.join('/');
}

export function computeLineDiff(beforeText, afterText) {
  const a = beforeText ? String(beforeText).replace(/\r\n/g, '\n').split('\n') : [];
  const b = afterText ? String(afterText).replace(/\r\n/g, '\n').split('\n') : [];
  if (a.length === b.length && a.every((v, i) => v === b[i])) {
    return { added: 0, removed: 0, preview: '' };
  }
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) { endA--; endB--; }
  const midA = a.slice(start, endA + 1);
  const midB = b.slice(start, endB + 1);
  const ops = [];
  if (midA.length * midB.length <= 160000) {
    const m = midA.length;
    const n = midB.length;
    const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i][j] = midA[i] === midB[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) { ops.push([' ', midA[i]]); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push(['-', midA[i]]); i++; }
      else { ops.push(['+', midB[j]]); j++; }
    }
    while (i < m) { ops.push(['-', midA[i++]]); }
    while (j < n) { ops.push(['+', midB[j++]]); }
  } else {
    for (const ln of midA) ops.push(['-', ln]);
    for (const ln of midB) ops.push(['+', ln]);
  }
  let added = 0;
  let removed = 0;
  for (const [t] of ops) { if (t === '+') added++; else if (t === '-') removed++; }
  const previewLines = [];
  if (start > 0) previewLines.push(`@@ -${start + 1},${midA.length} +${start + 1},${midB.length} @@`);
  const ctxBefore = start > 0 ? a.slice(Math.max(0, start - 2), start) : [];
  for (const ln of ctxBefore) previewLines.push(' ' + ln);
  for (const [t, ln] of ops) {
    if (previewLines.length >= 64) { previewLines.push('... (更多变更已折叠)'); break; }
    previewLines.push(t + ln);
  }
  if (previewLines.length < 64 && endA + 1 < a.length) {
    for (const ln of a.slice(endA + 1, Math.min(a.length, endA + 3))) previewLines.push(' ' + ln);
  }
  return { added, removed, preview: previewLines.join('\n').slice(0, 4000) };
}
