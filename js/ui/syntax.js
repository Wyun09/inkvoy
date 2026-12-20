// Zero-dependency lightweight syntax highlighter for chat code blocks and file preview.
// Replaces the ~800KB full highlight.js bundle while keeping crisp readability.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

const KEYWORDS = {
  js: /\b(async|await|break|case|catch|class|const|continue|default|delete|do|else|export|extends|false|finally|for|from|function|if|import|in|instanceof|let|new|null|of|return|static|super|switch|this|throw|true|try|typeof|undefined|var|void|while|yield)\b/g,
  py: /\b(and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield)\b/g,
  java: /\b(abstract|boolean|break|byte|case|catch|char|class|continue|default|do|double|else|enum|extends|false|final|finally|float|for|if|implements|import|instanceof|int|interface|long|native|new|null|package|private|protected|public|return|short|static|super|switch|synchronized|this|throw|throws|transient|true|try|void|volatile|while)\b/g,
  c: /\b(auto|break|case|char|const|continue|default|do|double|else|enum|extern|float|for|goto|if|inline|int|long|NULL|register|return|short|signed|sizeof|static|struct|switch|typedef|union|unsigned|void|volatile|while)\b/g,
  sh: /\b(case|do|done|elif|else|esac|export|fi|for|function|if|in|local|readonly|return|then|until|while|echo|cd|ls|rm|mkdir|cp|mv|cat|grep|sed|awk|curl|git|node|python3|npm)\b/g,
  sql: /\b(SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|DROP|ALTER|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP|BY|ORDER|ASC|DESC|LIMIT|AS|AND|OR|NOT|NULL|PRIMARY|KEY|INDEX|UNION|DISTINCT)\b/gi,
};

export function normalizeLang(lang = '', filename = '') {
  const raw = String(lang || '').trim().toLowerCase();
  const ext = String(filename || '').split('.').pop()?.toLowerCase() || '';
  const key = raw || ext;
  if (['js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'javascript', 'typescript'].includes(key)) return 'js';
  if (['py', 'python'].includes(key)) return 'py';
  if (['java', 'kt', 'kotlin'].includes(key)) return 'java';
  if (['c', 'cpp', 'cc', 'h', 'hpp', 'rust', 'rs', 'go'].includes(key)) return 'c';
  if (['sh', 'bash', 'zsh', 'shell'].includes(key)) return 'sh';
  if (['json', 'jsonc'].includes(key)) return 'json';
  if (['html', 'xml', 'svg'].includes(key)) return 'html';
  if (['css', 'scss'].includes(key)) return 'css';
  if (['sql'].includes(key)) return 'sql';
  if (['yaml', 'yml'].includes(key)) return 'yaml';
  if (['diff', 'patch'].includes(key)) return 'diff';
  return key || 'text';
}

export function highlightCode(source, lang = '', filename = '') {
  const kind = normalizeLang(lang, filename);
  const text = String(source ?? '');
  if (!text) return '';

  // Protect strings and comments via placeholder tokens so keyword regexes never corrupt HTML tags
  const slots = new Map();
  let seq = 0;
  const encodeId = (n) => {
    let out = '';
    let x = n + 1;
    while (x > 0) { x--; out = String.fromCharCode(65 + (x % 26)) + out; x = Math.floor(x / 26); }
    return out;
  };
  const stash = (cls, raw) => {
    const key = encodeId(seq++);
    slots.set(key, `<span class="tok-${cls}">${escapeHtml(raw)}</span>`);
    return `\u0001${key}\u0001`;
  };

  let work = text;

  if (kind === 'diff') {
    return text.split('\n').map((ln) => {
      const e = escapeHtml(ln);
      if (ln.startsWith('+++') || ln.startsWith('---')) return `<span class="tok-diff-meta">${e}</span>`;
      if (ln.startsWith('@@')) return `<span class="tok-diff-hunk">${e}</span>`;
      if (ln.startsWith('+')) return `<span class="tok-diff-add">${e}</span>`;
      if (ln.startsWith('-')) return `<span class="tok-diff-del">${e}</span>`;
      return e;
    }).join('\n');
  }

  if (kind === 'html') {
    work = escapeHtml(work)
      .replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<span class="tok-cmt">$1</span>')
      .replace(/(&lt;\/?[a-zA-Z0-9:-]+)([\s\S]*?)(\/?&gt;)/g, (_, open, attrs, close) => {
        const hiAttrs = attrs.replace(/([a-zA-Z0-9:-]+)(=)(&quot;[^&]*&quot;|&#39;[^&]*&#39;)/g,
          '<span class="tok-attr">$1</span>$2<span class="tok-str">$3</span>');
        return `<span class="tok-tag">${open}</span>${hiAttrs}<span class="tok-tag">${close}</span>`;
      });
    return work;
  }

  if (kind === 'json') {
    work = work.replace(/"(?:\\.|[^"\\])*"(?=\s*:)/g, (m) => stash('attr', m));
    work = work.replace(/"(?:\\.|[^"\\])*"/g, (m) => stash('str', m));
    work = escapeHtml(work)
      .replace(/\b(true|false|null)\b/g, '<span class="tok-kw">$1</span>')
      .replace(/\b(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b/g, '<span class="tok-num">$1</span>');
    return work.replace(/\u0001([A-Z]+)\u0001/g, (_, k) => slots.get(k) || '');
  }

  if (kind === 'css') {
    work = work.replace(/\/\*[\s\S]*?\*\//g, (m) => stash('cmt', m));
    work = work.replace(/(["'])(?:\\.|(?!\1)[^\\\n])*\1/g, (m) => stash('str', m));
    work = escapeHtml(work)
      .replace(/(@[a-zA-Z-]+)/g, '<span class="tok-kw">$1</span>')
      .replace(/([a-zA-Z-]+)(\s*:)/g, '<span class="tok-attr">$1</span>$2')
      .replace(/(#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw|%|ms|s|deg)?\b)/g, '<span class="tok-num">$1</span>');
    return work.replace(/\u0001([A-Z]+)\u0001/g, (_, k) => slots.get(k) || '');
  }

  // Comments first
  if (kind === 'py' || kind === 'sh' || kind === 'yaml') {
    work = work.replace(/(^|\s)(#[^\n]*)/gm, (_, pre, cmt) => pre + stash('cmt', cmt));
  } else if (kind === 'sql') {
    work = work.replace(/--[^\n]*/g, (m) => stash('cmt', m));
  } else {
    work = work.replace(/\/\*[\s\S]*?\*\//g, (m) => stash('cmt', m));
    work = work.replace(/(^|[^:\\])(\/\/[^\n]*)/gm, (_, pre, cmt) => pre + stash('cmt', cmt));
  }

  // Strings
  work = work.replace(/`(?:\\.|[^`\\])*`/g, (m) => stash('str', m));
  work = work.replace(/(["'])(?:\\.|(?!\1)[^\\\n])*\1/g, (m) => stash('str', m));

  work = escapeHtml(work);

  if (kind === 'yaml') {
    work = work.replace(/^(\s*[a-zA-Z0-9_.-]+)(\s*:)/gm, '<span class="tok-attr">$1</span>$2');
  }

  const kw = KEYWORDS[kind];
  if (kw) work = work.replace(kw, '<span class="tok-kw">$1</span>');

  // Numbers & function calls
  work = work
    .replace(/\b(0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b/g, '<span class="tok-num">$1</span>')
    .replace(/\b([a-zA-Z_]\w*)(?=\s*\()/g, '<span class="tok-fn">$1</span>');

  return work.replace(/\u0001([A-Z]+)\u0001/g, (_, k) => slots.get(k) || '');
}

export function renderCodeLines(source, lang = '', filename = '') {
  const highlighted = highlightCode(source, lang, filename);
  const lines = highlighted.split('\n');
  return lines.map((line, i) =>
    `<div class="code-line"><span class="code-ln">${i + 1}</span><span class="code-src">${line || ' '}</span></div>`
  ).join('');
}
