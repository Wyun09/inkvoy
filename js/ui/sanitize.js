// Centralized HTML escaping & URL/HTML sanitization helpers for Inkvoy UI.
// Zero external dependencies; safe for both Android WebView and Node.js tests.

const ESC_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ESC_MAP[ch]);
}

export function unescapeBasicEntities(value) {
  return String(value ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

const ALLOWED_URL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

/**
 * Validates and normalizes a URL for safe use in href/src attributes.
 * Blocks javascript:, vbscript:, data:text/html, and control-character obfuscation.
 * Returns empty string if unsafe.
 */
export function safeUrl(rawUrl, { allowRelative = true, allowDataImage = false } = {}) {
  const cleaned = unescapeBasicEntities(rawUrl).replace(/[\u0000-\u001f\u007f]+/g, '').trim();
  if (!cleaned) return '';

  if (allowRelative && (/^(\/(?!\/)|\.\/|\.\.\/|#)/.test(cleaned))) {
    return cleaned;
  }

  if (allowDataImage && /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(cleaned)) {
    return cleaned;
  }

  try {
    const parsed = new URL(cleaned);
    if (!ALLOWED_URL_PROTOCOLS.has(parsed.protocol.toLowerCase())) {
      return '';
    }
    return parsed.href;
  } catch {
    return '';
  }
}

/**
 * Defense-in-depth HTML sanitizer for rendered fragments before innerHTML assignment.
 * Strips dangerous executable tags, inline event handler attributes (on*), and unsafe URL schemes.
 */
export function sanitizeHtml(html) {
  let out = String(html ?? '');
  if (!out) return '';

  // Remove dangerous executable/embedded tags and their contents
  out = out.replace(/<\s*(script|iframe|object|embed|applet|style|base|meta|link|form)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  out = out.replace(/<\s*(script|iframe|object|embed|applet|style|base|meta|link|form)\b[^>]*\/?>/gi, '');

  // Strip inline event handler attributes (onclick=, onerror=, onload=, etc.)
  out = out.replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Neutralize unsafe href/src/xlink:href/formaction values
  out = out.replace(
    /\b(href|src|xlink:href|formaction|action)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (match, attr, q1, q2, q3) => {
      const val = q1 ?? q2 ?? q3 ?? '';
      const isSrc = attr.toLowerCase() === 'src';
      const checked = safeUrl(val, { allowRelative: true, allowDataImage: isSrc });
      if (!checked) return `${attr}=""`;
      return `${attr}="${escapeHtml(checked)}"`;
    }
  );

  return out;
}
