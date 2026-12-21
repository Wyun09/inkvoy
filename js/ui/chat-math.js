// Offline-first, zero-dependency LaTeX structural math renderer for Inkvoy.
// Compiles LaTeX expressions into semantic HTML + CSS (fractions, roots, supsub,
// limits, matrices, cases, aligned equations, Greek & math symbols) with full XSS escaping.

import { escapeHtml } from './sanitize.js';

const SYMBOLS = {
  // Greek lowercase
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε',
  zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ',
  rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ',
  phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  // Greek uppercase
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
  Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  // Operators & relations
  pm: '±', mp: '∓', times: '×', div: '÷', cdot: '·', ast: '∗', star: '⋆',
  circ: '∘', bullet: '•', oplus: '⊕', otimes: '⊗', odot: '⊙',
  le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
  approx: '≈', equiv: '≡', sim: '∼', simeq: '≃', cong: '≅', propto: '∝',
  ll: '≪', gg: '≫', prec: '≺', succ: '≻',
  // Arrows
  to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔',
  Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔',
  implies: '⟹', iff: '⟺', mapsto: '↦', uparrow: '↑', downarrow: '↓',
  // Sets & logic
  in: '∈', notin: '∉', ni: '∋', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇',
  cup: '∪', cap: '∩', setminus: '∖', emptyset: '∅', varnothing: '∅',
  forall: '∀', exists: '∃', nexists: '∄', neg: '¬', lnot: '¬', land: '∧', lor: '∨',
  therefore: '∴', because: '∵',
  // Geometry & misc
  infty: '∞', partial: '∂', nabla: '∇', perp: '⊥', parallel: '∥',
  angle: '∠', measuredangle: '∡', triangle: '△', square: '□',
  prime: '′', degree: '°', hbar: 'ℏ', ell: 'ℓ', wp: '℘', Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ',
  ldots: '…', dots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱',
  // Delimiters
  lvert: '|', rvert: '|', mid: '|', vert: '|',
  lVert: '‖', rVert: '‖', Vert: '‖',
  langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉',
  '{': '{', '}': '}', '%': '%', '_': '_', '&': '&', '#': '#', '$': '$',
};

const BLACKBOARD = {
  R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', P: 'ℙ', E: '𝔼', F: '𝔽', H: 'ℍ',
};

const BIG_OPS = {
  sum: '∑', prod: '∏', coprod: '∐',
  int: '∫', iint: '∬', iiint: '∭', oint: '∮',
  bigcup: '⋃', bigcap: '⋂', bigoplus: '⨁', bigotimes: '⨂', bigvee: '⋁', bigwedge: '⋀',
};

const FUNC_NAMES = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
  'sinh', 'cosh', 'tanh', 'coth',
  'arcsin', 'arccos', 'arctan',
  'ln', 'log', 'exp', 'lg',
  'lim', 'limsup', 'liminf', 'max', 'min', 'sup', 'inf', 'arg', 'argmax', 'argmin',
  'det', 'dim', 'gcd', 'lcm', 'deg', 'hom', 'ker', 'Pr', 'mod', 'bmod',
]);

const LIMIT_FUNCS = new Set(['lim', 'limsup', 'liminf', 'max', 'min', 'sup', 'inf', 'argmax', 'argmin']);

const SPACES = {
  ',': '<span class="m-sp-thin"></span>',
  ';': '<span class="m-sp-med"></span>',
  ':': '<span class="m-sp-med"></span>',
  ' ': '<span class="m-sp-med"></span>',
  '!': '',
  quad: '<span class="m-sp-quad"></span>',
  qquad: '<span class="m-sp-qquad"></span>',
};

const BINARY_OPS = new Set(['+', '-', '=', '<', '>', '±', '∓', '×', '÷', '·', '≤', '≥', '≠', '≈', '≡', '∼', '→', '←', '↔', '⇒', '⇐', '⇔', '⟹', '⟺', '∈', '∉', '⊂', '⊆', '⊃', '⊇', '∪', '∩']);

function tokenize(src) {
  const tokens = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (ch === '\\') {
      if (i + 1 >= n) { i++; break; }
      const next = src[i + 1];
      if (next === '\\') {
        tokens.push({ type: 'nl', value: '\\\\' });
        i += 2;
      } else if (/[a-zA-Z]/.test(next)) {
        let j = i + 1;
        while (j < n && /[a-zA-Z]/.test(src[j])) j++;
        tokens.push({ type: 'cmd', value: src.slice(i + 1, j) });
        i = j;
      } else {
        tokens.push({ type: 'cmd', value: next });
        i += 2;
      }
    } else if (ch === '{' || ch === '}' || ch === '^' || ch === '_' || ch === '&') {
      tokens.push({ type: ch, value: ch });
      i++;
    } else if (/\s/.test(ch)) {
      i++;
    } else if (/[0-9]/.test(ch)) {
      let j = i;
      while (j < n && /[0-9.]/.test(src[j])) j++;
      tokens.push({ type: 'num', value: src.slice(i, j) });
      i = j;
    } else {
      tokens.push({ type: 'char', value: ch });
      i++;
    }
  }
  return tokens;
}

class MathParser {
  constructor(tokens, display = false) {
    this.tokens = tokens;
    this.pos = 0;
    this.display = display;
  }

  peek(offset = 0) {
    return this.tokens[this.pos + offset] || null;
  }

  next() {
    return this.tokens[this.pos++] || null;
  }

  readTextGroup() {
    const t = this.peek();
    if (!t) return '';
    if (t.type === '{') {
      this.next();
      let out = '';
      let depth = 1;
      while (this.pos < this.tokens.length && depth > 0) {
        const cur = this.next();
        if (cur.type === '{') { depth++; out += '{'; }
        else if (cur.type === '}') { depth--; if (depth > 0) out += '}'; }
        else if (cur.type === 'cmd') out += SYMBOLS[cur.value] ?? (cur.value === ' ' ? ' ' : cur.value);
        else out += cur.value;
      }
      return out;
    }
    const single = this.next();
    return single ? single.value : '';
  }

  readArg(display = this.display) {
    const t = this.peek();
    if (!t) return '';
    if (t.type === '{') {
      this.next();
      const prev = this.display;
      this.display = display;
      const html = this.parseSequence((tok) => tok.type === '}');
      this.display = prev;
      if (this.peek()?.type === '}') this.next();
      return html;
    }
    const prev = this.display;
    this.display = display;
    const html = this.parseAtom();
    this.display = prev;
    return html;
  }

  readOptionalBracket() {
    if (this.peek()?.type === 'char' && this.peek().value === '[') {
      this.next();
      const html = this.parseSequence((tok) => tok.type === 'char' && tok.value === ']');
      if (this.peek()?.type === 'char' && this.peek().value === ']') this.next();
      return html;
    }
    return '';
  }

  parseSequence(stopFn = null) {
    const parts = [];
    while (this.pos < this.tokens.length) {
      const t = this.peek();
      if (stopFn && stopFn(t)) break;
      if (t.type === '}') break;
      parts.push(this.parseScriptedAtom());
    }
    return parts.join('');
  }

  parseScriptedAtom() {
    const t = this.peek();
    if (!t) return '';

    const isBigOp = t.type === 'cmd' && (BIG_OPS[t.value] || LIMIT_FUNCS.has(t.value));
    const base = this.parseAtom();

    let sub = null;
    let sup = null;
    while (this.peek() && (this.peek().type === '^' || this.peek().type === '_')) {
      const op = this.next().type;
      const arg = this.readArg(false);
      if (op === '^') sup = arg;
      else sub = arg;
    }

    if (sub === null && sup === null) return base;

    if (isBigOp && this.display) {
      return (
        `<span class="m-op-block">` +
        (sup !== null ? `<span class="m-op-sup">${sup}</span>` : '') +
        `<span class="m-op-core">${base}</span>` +
        (sub !== null ? `<span class="m-op-sub">${sub}</span>` : '') +
        `</span>`
      );
    }

    if (sub !== null && sup !== null) {
      return `${base}<span class="m-supsub"><span class="m-sup">${sup}</span><span class="m-sub">${sub}</span></span>`;
    }
    if (sup !== null) return `${base}<sup class="m-sup-only">${sup}</sup>`;
    return `${base}<sub class="m-sub-only">${sub}</sub>`;
  }

  parseEnvironment(envName) {
    const rows = [];
    let currentRow = [];
    let currentCell = [];

    const flushCell = () => {
      currentRow.push(currentCell.join(''));
      currentCell = [];
    };
    const flushRow = () => {
      flushCell();
      if (currentRow.some((c) => c.trim() !== '')) rows.push(currentRow);
      currentRow = [];
    };

    while (this.pos < this.tokens.length) {
      const t = this.peek();
      if (t.type === 'cmd' && t.value === 'end') {
        this.next();
        this.readTextGroup();
        break;
      }
      if (t.type === 'nl') {
        this.next();
        flushRow();
        continue;
      }
      if (t.type === '&') {
        this.next();
        flushCell();
        continue;
      }
      currentCell.push(this.parseScriptedAtom());
    }
    if (currentCell.length || currentRow.length) flushRow();

    const clean = envName.replace(/\*$/, '');
    const tableHtml = `<span class="m-matrix">${rows.map((r) => `<span class="m-mrow">${r.map((c) => `<span class="m-mcell">${c || '&nbsp;'}</span>`).join('')}</span>`).join('')}</span>`;

    if (clean === 'cases') {
      return `<span class="m-delim-wrap"><span class="m-delim-l m-brace">{</span>${tableHtml}</span>`;
    }
    if (clean === 'pmatrix') {
      return `<span class="m-delim-wrap"><span class="m-delim-l">(</span>${tableHtml}<span class="m-delim-r">)</span></span>`;
    }
    if (clean === 'bmatrix') {
      return `<span class="m-delim-wrap"><span class="m-delim-l">[</span>${tableHtml}<span class="m-delim-r">]</span></span>`;
    }
    if (clean === 'vmatrix') {
      return `<span class="m-delim-wrap"><span class="m-delim-l">|</span>${tableHtml}<span class="m-delim-r">|</span></span>`;
    }
    if (clean === 'Bmatrix') {
      return `<span class="m-delim-wrap"><span class="m-delim-l">{</span>${tableHtml}<span class="m-delim-r">}</span></span>`;
    }
    if (clean === 'Vmatrix') {
      return `<span class="m-delim-wrap"><span class="m-delim-l">‖</span>${tableHtml}<span class="m-delim-r">‖</span></span>`;
    }
    return tableHtml;
  }

  parseAtom() {
    const t = this.next();
    if (!t) return '';

    if (t.type === '{') {
      const inner = this.parseSequence((tok) => tok.type === '}');
      if (this.peek()?.type === '}') this.next();
      return `<span class="m-group">${inner}</span>`;
    }

    if (t.type === 'num') {
      return `<span class="m-num-lit">${escapeHtml(t.value)}</span>`;
    }

    if (t.type === 'nl') {
      return '<br>';
    }

    if (t.type === '&') {
      return '<span class="m-sp-med"></span>';
    }

    if (t.type === 'char') {
      const ch = t.value;
      if (ch === '-') return '<span class="m-op">−</span>';
      if (BINARY_OPS.has(ch)) return `<span class="m-op">${escapeHtml(ch)}</span>`;
      if (ch === ',' || ch === ';') return `<span class="m-punct">${escapeHtml(ch)}</span>`;
      if (/[a-zA-Z]/.test(ch)) return `<i class="m-var">${escapeHtml(ch)}</i>`;
      return `<span class="m-char">${escapeHtml(ch)}</span>`;
    }

    if (t.type === 'cmd') {
      const cmd = t.value;

      if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac' || cmd === 'cfrac') {
        const num = this.readArg(false);
        const den = this.readArg(false);
        const cls = cmd === 'tfrac' ? 'm-frac is-compact' : 'm-frac';
        return `<span class="${cls}"><span class="m-fnum">${num}</span><span class="m-fden">${den}</span></span>`;
      }

      if (cmd === 'binom' || cmd === 'dbinom' || cmd === 'tbinom') {
        const top = this.readArg(false);
        const bot = this.readArg(false);
        return `<span class="m-delim-wrap"><span class="m-delim-l">(</span><span class="m-frac is-noline"><span class="m-fnum">${top}</span><span class="m-fden">${bot}</span></span><span class="m-delim-r">)</span></span>`;
      }

      if (cmd === 'sqrt') {
        const deg = this.readOptionalBracket();
        const body = this.readArg(false);
        return (
          `<span class="m-sqrt">` +
          (deg ? `<sup class="m-root-deg">${deg}</sup>` : '') +
          `<span class="m-rad" aria-hidden="true">√</span>` +
          `<span class="m-radicand">${body}</span>` +
          `</span>`
        );
      }

      if (cmd === 'text' || cmd === 'textrm' || cmd === 'mbox' || cmd === 'hbox') {
        return `<span class="m-text">${escapeHtml(this.readTextGroup())}</span>`;
      }

      if (cmd === 'mathrm' || cmd === 'operatorname') {
        return `<span class="m-rm">${this.readArg(false)}</span>`;
      }

      if (cmd === 'mathbf' || cmd === 'boldsymbol' || cmd === 'bm') {
        return `<span class="m-bf">${this.readArg(false)}</span>`;
      }

      if (cmd === 'mathbb') {
        const txt = this.readTextGroup();
        const mapped = Array.from(txt).map((c) => BLACKBOARD[c] || c).join('');
        return `<span class="m-bb">${escapeHtml(mapped)}</span>`;
      }

      if (cmd === 'mathcal' || cmd === 'mathscr') {
        return `<span class="m-cal">${escapeHtml(this.readTextGroup())}</span>`;
      }

      if (cmd === 'overline' || cmd === 'bar') {
        return `<span class="m-overline">${this.readArg(false)}</span>`;
      }
      if (cmd === 'underline') {
        return `<span class="m-underline">${this.readArg(false)}</span>`;
      }
      if (cmd === 'vec' || cmd === 'overrightarrow') {
        return `<span class="m-accent" data-acc="→">${this.readArg(false)}</span>`;
      }
      if (cmd === 'hat' || cmd === 'widehat') {
        return `<span class="m-accent" data-acc="^">${this.readArg(false)}</span>`;
      }
      if (cmd === 'tilde' || cmd === 'widetilde') {
        return `<span class="m-accent" data-acc="~">${this.readArg(false)}</span>`;
      }
      if (cmd === 'dot') {
        return `<span class="m-accent" data-acc="·">${this.readArg(false)}</span>`;
      }
      if (cmd === 'ddot') {
        return `<span class="m-accent" data-acc="··">${this.readArg(false)}</span>`;
      }

      if (cmd === 'boxed' || cmd === 'fbox') {
        return `<span class="m-boxed">${this.readArg(this.display)}</span>`;
      }

      if (cmd === 'textbf' || cmd === 'pmb') {
        return `<span class="m-bf">${this.readArg(false)}</span>`;
      }
      if (cmd === 'textit' || cmd === 'mathit') {
        return `<span class="m-it">${this.readArg(false)}</span>`;
      }
      if (cmd === 'texttt' || cmd === 'mathsf' || cmd === 'mathfrak') {
        return `<span class="m-rm">${this.readArg(false)}</span>`;
      }

      if (cmd === 'overset' || cmd === 'stackrel') {
        const top = this.readArg(false);
        const base = this.readArg(false);
        return `<span class="m-op-block"><span class="m-op-sup">${top}</span><span class="m-op-core">${base}</span></span>`;
      }
      if (cmd === 'underset') {
        const bot = this.readArg(false);
        const base = this.readArg(false);
        return `<span class="m-op-block"><span class="m-op-core">${base}</span><span class="m-op-sub">${bot}</span></span>`;
      }
      if (cmd === 'xrightarrow' || cmd === 'xleftarrow') {
        this.readOptionalBracket();
        const top = this.readArg(false);
        const arrow = cmd === 'xrightarrow' ? '⟶' : '⟵';
        return `<span class="m-op-block"><span class="m-op-sup">${top}</span><span class="m-op-core">${arrow}</span></span>`;
      }
      if (cmd === 'underbrace' || cmd === 'overbrace') {
        return `<span class="m-group">${this.readArg(false)}</span>`;
      }
      if (cmd === 'cancel') {
        return `<span class="m-cancel">${this.readArg(false)}</span>`;
      }
      if (cmd === 'substack') {
        const inner = this.readArg(false);
        return `<span class="m-substack">${inner}</span>`;
      }
      if (cmd === 'textcolor') {
        this.readTextGroup(); // consume color name safely
        return this.readArg(false);
      }
      if (cmd === 'color') {
        this.readTextGroup(); // consume color name safely
        return '';
      }
      if (cmd === 'hspace' || cmd === 'vspace' || cmd === 'phantom' || cmd === 'hphantom' || cmd === 'vphantom') {
        this.readTextGroup();
        return '<span class="m-sp-med"></span>';
      }
      if (cmd === 'enspace' || cmd === 'thinspace') {
        return '<span class="m-sp-thin"></span>';
      }
      if (cmd === 'medspace' || cmd === 'thickspace') {
        return '<span class="m-sp-med"></span>';
      }

      if (
        cmd === 'left' || cmd === 'right' || cmd === 'middle' ||
        cmd === 'big' || cmd === 'bigl' || cmd === 'bigr' || cmd === 'bigm' ||
        cmd === 'Big' || cmd === 'Bigl' || cmd === 'Bigr' || cmd === 'Bigm' ||
        cmd === 'bigg' || cmd === 'biggl' || cmd === 'biggr' || cmd === 'biggm' ||
        cmd === 'Bigg' || cmd === 'Biggl' || cmd === 'Biggr' || cmd === 'Biggm'
      ) {
        const delim = this.next();
        if (!delim) return '';
        const val = delim.type === 'cmd' ? (SYMBOLS[delim.value] ?? delim.value) : delim.value;
        if (val === '.') return '';
        const bigCls = /^(Big|bigg|Bigg)/.test(cmd) ? 'm-delim is-big' : 'm-delim';
        return `<span class="${bigCls}">${escapeHtml(val)}</span>`;
      }

      if (cmd === 'begin') {
        const env = this.readTextGroup();
        return this.parseEnvironment(env);
      }

      if (cmd === 'limits' || cmd === 'nolimits' || cmd === 'displaystyle' || cmd === 'textstyle' || cmd === 'scriptstyle') {
        return '';
      }

      if (cmd === 'pmod') {
        return `<span class="m-sp-med"></span><span class="m-func">(mod</span><span class="m-sp-thin"></span>${this.readArg(false)}<span class="m-func">)</span>`;
      }

      if (BIG_OPS[cmd]) {
        return `<span class="m-bigop">${BIG_OPS[cmd]}</span>`;
      }

      if (FUNC_NAMES.has(cmd)) {
        return `<span class="m-func">${escapeHtml(cmd)}</span>`;
      }

      if (Object.prototype.hasOwnProperty.call(SPACES, cmd)) {
        return SPACES[cmd];
      }

      if (Object.prototype.hasOwnProperty.call(SYMBOLS, cmd)) {
        const sym = SYMBOLS[cmd];
        if (BINARY_OPS.has(sym)) return `<span class="m-op">${escapeHtml(sym)}</span>`;
        return `<span class="m-sym">${escapeHtml(sym)}</span>`;
      }

      // Unknown command fallback: show readable text without crashing
      return `<span class="m-func">${escapeHtml(cmd)}</span>`;
    }

    return '';
  }
}

export function renderLatex(expr, display = false) {
  const raw = String(expr ?? '').trim();
  if (!raw) return '';
  try {
    const tokens = tokenize(raw);
    const parser = new MathParser(tokens, display);
    const html = parser.parseSequence();
    return display
      ? `<div class="math-block" role="math"><span class="m-block-inner">${html}</span></div>`
      : `<span class="math-inline" role="math">${html}</span>`;
  } catch {
    return display
      ? `<div class="math-block">${escapeHtml(raw)}</div>`
      : `<span class="math-inline">${escapeHtml(raw)}</span>`;
  }
}
