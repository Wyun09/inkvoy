import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, safeUrl, sanitizeHtml } from '../js/ui/sanitize.js';
import { renderMarkdown } from '../js/ui/chat-markdown.js';

test('escapeHtml neutralizes HTML tags and attribute quotes', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  assert.equal(escapeHtml("a&b'c"), 'a&amp;b&#39;c');
});

test('safeUrl blocks javascript:, vbscript:, data:text/html, and control-char obfuscation', () => {
  assert.equal(safeUrl('javascript:alert(1)'), '');
  assert.equal(safeUrl('  JaVaScRiPt:alert(1)'), '');
  assert.equal(safeUrl('java\u0000script:alert(1)'), '');
  assert.equal(safeUrl('vbscript:msgbox(1)'), '');
  assert.equal(safeUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(safeUrl('https://example.com/a?x=1&y=2'), 'https://example.com/a?x=1&y=2');
  assert.equal(safeUrl('http://127.0.0.1:8080/preview'), 'http://127.0.0.1:8080/preview');
  assert.equal(safeUrl('/local/path'), '/local/path');
});

test('sanitizeHtml strips script/iframe tags, inline on* handlers, and dangerous href/src', () => {
  const dirty = '<div onclick="alert(1)">ok</div><script>evil()</script><iframe src="https://evil.test"></iframe><img src="x" onerror="alert(2)"><a href="javascript:alert(3)">link</a>';
  const clean = sanitizeHtml(dirty);
  assert.ok(!/<script/i.test(clean));
  assert.ok(!/<iframe/i.test(clean));
  assert.ok(!/onclick=/i.test(clean));
  assert.ok(!/onerror=/i.test(clean));
  assert.ok(!/javascript:/i.test(clean));
  assert.ok(clean.includes('ok'));
});

test('renderMarkdown neutralizes raw HTML and blocks javascript: markdown links', () => {
  const md = 'Hello <img src=x onerror=alert(1)> [click me](javascript:alert(2)) and [safe](https://example.com/docs?a=1&b=2)';
  const html = renderMarkdown(md, false);
  assert.ok(!/<img/i.test(html));
  assert.ok(!/onerror=/i.test(html));
  assert.ok(!/javascript:/i.test(html));
  assert.ok(html.includes('click me'));
  assert.ok(html.includes('href="https://example.com/docs?a=1&amp;b=2"'));
  assert.ok(html.includes('rel="noopener noreferrer"'));
});
