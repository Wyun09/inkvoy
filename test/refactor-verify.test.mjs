import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createClient } from '../js/client.js';
import { parseGitStatusPorcelain } from '../js/ui/git-panel.js';
import { createAgentTools } from '../js/agent-tools.js';
import { highlightCode } from '../js/ui/syntax.js';
import { extractLinks, extractArtifacts, renderMarkdown } from '../js/ui/chat-view.js';
import { parseKeyPool } from '../js/key-pool.js';
import { createPluginRuntime } from '../js/plugin-runtime.js';
import { createAutomationEngine } from '../js/automations.js';
import { sortFileEntries } from '../js/ui/file-manager.js';
import { distillHtmlToMarkdown, distillTextNoise, distillToolResult } from '../js/web-distill.js';

test('stop() immediately unlocks chat during a hanging tool and allows sending a new message right away', async () => {
  let nativeCancelCalled = false;
  let step = 0;
  const client = createClient({
    request: async () => {
      step++;
      if (step === 1) {
        return {
          choices: [{
            finish_reason: 'tool_calls',
            message: {
              role: 'assistant',
              content: '',
              tool_calls: [{ id: 'tc-hang-1', type: 'function', function: { name: 'terminal', arguments: JSON.stringify({ command: 'sleep 999' }) } }],
            },
          }],
        };
      }
      return {
        choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '已继续处理新消息' } }],
      };
    },
    cancel: () => {},
    native: async (op) => {
      if (op === 'project.ensure') return true;
      if (op === 'command.cancel') { nativeCancelCalled = true; return { cancelled: true }; }
      if (op === 'tool.execute') {
        // Simulate a tool that never returns on its own
        return new Promise(() => {});
      }
      return {};
    },
  });

  // Start first message (triggers hanging tool)
  const runPromise = client.send('运行一个耗时很长的命令');
  // Wait briefly for tool execution to start
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(client.current().status, 'tools');

  // Stop immediately!
  const t0 = Date.now();
  await client.stop();
  const elapsed = Date.now() - t0;

  assert.ok(elapsed < 100, `stop() should unlock immediately, took ${elapsed}ms`);
  assert.equal(client.snapshot().active, null);
  assert.equal(client.current().status, 'cancelled');
  assert.equal(nativeCancelCalled, true);

  // Immediately send a follow-up message without waiting for the hanging tool!
  await client.send('换个方案，直接总结一下');
  assert.equal(client.current().status, 'completed');
  const lastMsg = client.current().messages.at(-1);
  assert.equal(lastMsg.content, '已继续处理新消息');
  await runPromise.catch(() => {});
});

test('ask_user interactive Q&A triggers callback and resolves with user answers', async () => {
  let shownQuestion = null;
  const tools = createAgentTools({
    search: { run: async () => ({}), cancel: () => false },
    onQuestion: (q) => { shownQuestion = q; },
  });

  const pending = tools.run('q-1', 'ask_user', {
    questions: [{ question: '选择构建模式？', options: ['Release', 'Debug'], multiSelect: false }],
  });
  assert.ok(shownQuestion && shownQuestion.id === 'q-1');
  tools.answer('q-1', [{ selected: ['Release'], custom: '', skipped: false }]);
  const result = await pending;
  assert.equal(result.ok, true);
  assert.deepEqual(result.answers[0].selected, ['Release']);
  assert.equal(shownQuestion, null);
});

test('extractLinks, extractArtifacts, highlightCode, and renderMarkdown work cleanly', () => {
  const md = '请查看 [Android 文档](https://developer.android.com/guide) 和 https://github.com/Wyun09/inkvoy\n\n```js\nconst x = 42;\n```';
  const links = extractLinks(md);
  assert.equal(links.length, 2);
  assert.equal(links[0].url, 'https://developer.android.com/guide');

  const html = renderMarkdown(md);
  assert.ok(html.includes('tok-kw'));
  assert.ok(html.includes('tok-num'));

  const hi = highlightCode('def hello(): return "ok"', 'py');
  assert.ok(hi.includes('tok-kw') && hi.includes('tok-str'));

  const artifacts = extractArtifacts({
    tools: [
      { call: { id: '1', function: { name: 'write_file' } }, args: { path: 'src/app.js' }, status: 'completed', result: { ok: true, bytes: 120 } },
      { call: { id: '2', function: { name: 'terminal' } }, args: { command: 'npm test' }, status: 'completed', result: { ok: true, exitCode: 0 } },
    ],
  });
  assert.equal(artifacts.length, 1);
  assert.equal(artifacts[0].label, 'app.js');
});

test('new UI files contain zero emojis', async () => {
  const emojiRegex = /\p{Extended_Pictographic}/u;
  const files = [
    'js/ui/icons.js', 'js/ui/syntax.js', 'js/ui/ocean.css',
    'js/ui/app.html', 'js/ui/chat-view.js', 'js/ui/questions.js',
    'js/ui/file-manager.js', 'js/ui/studio.js', 'js/ui/settings-template.js', 'js/ui/settings-view.js',
  ];
  for (const file of files) {
    const content = await readFile(file, 'utf8');
    assert.equal(emojiRegex.test(content), false, `Found emoji in ${file}`);
  }
});

test('importSession restores exported single session, multi-session backup, and raw message arrays', () => {
  const saved = [];
  const client = createClient({
    saveState: (raw) => { saved.push(JSON.parse(raw)); return true; },
    native: async () => ({ ok: true }),
    request: async () => ({ choices: [{ message: { role: 'assistant', content: 'ok' } }] }),
    cancel: () => {},
  });
  const exported = JSON.stringify({
    id: 'old-id',
    title: '恢复的会话',
    messages: [
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '世界' },
    ],
  });
  const r1 = client.importSession(exported);
  assert.equal(r1.count, 1);
  assert.equal(r1.session.title, '恢复的会话');
  assert.notEqual(r1.session.id, 'old-id');
  assert.equal(client.current().id, r1.session.id);
  assert.equal(client.current().messages.length, 2);

  const r2 = client.importSession(JSON.stringify([{ role: 'user', content: '数组导入测试' }]));
  assert.equal(r2.count, 1);
  assert.equal(r2.session.title, '数组导入测试');

  assert.throws(() => client.importSession('{bad json'), /JSON 格式无效/);
});

test('parseGitStatusPorcelain accurately parses branch, ahead/behind, staged/unstaged and untracked files', () => {
  const sample = [
    '## main...origin/main [ahead 2, behind 1]',
    'M  js/client.js',
    ' M js/ui/studio.js',
    '?? js/ui/git-panel.js',
    'D  old.txt',
  ].join('\n');
  const parsed = parseGitStatusPorcelain(sample);
  assert.equal(parsed.branch, 'main');
  assert.equal(parsed.ahead, 2);
  assert.equal(parsed.behind, 1);
  assert.equal(parsed.files.length, 4);
  assert.equal(parsed.files[0].staged, true);
  assert.equal(parsed.files[1].staged, false);
  assert.equal(parsed.files[2].untracked, true);
  assert.equal(parsed.files[3].code, 'D');
});

test('renderMarkdown renders inline/block LaTeX math structurally and tables without preceding blank line', () => {
  const md = [
    '例 1：满足 \\(\\sqrt{x^2+y^2}=3\\)，化简得 \\(x^2+y^2=9\\)。',
    '因为 \\(2a=4>2c=\\lvert AB\\rvert=2\\)，可得',
    '\\[',
    '\\frac{x^2}{4}+\\frac{y^2}{3}=1.',
    '\\]',
    '常用求法及对应情况：',
    '| 方法 | 适用场景 |',
    '|---|---|',
    '| 直接法 | 距离与斜率 |',
  ].join('\n');
  const html = renderMarkdown(md);
  assert.ok(html.includes('class="math-inline"'), 'inline math should render');
  assert.ok(html.includes('class="m-sqrt"'), 'sqrt should render structurally');
  assert.ok(html.includes('class="math-block"'), 'display math should render');
  assert.ok(html.includes('class="m-frac"'), 'frac should render structurally');
  assert.ok(!html.includes('\\sqrt'), 'raw \\sqrt should not leak');
  assert.ok(!html.includes('\\frac'), 'raw \\frac should not leak');
  assert.ok(html.includes('<table>') && html.includes('>方法</th>'), 'table immediately after text should render as <table>');
});

test('renderMarkdown renders boxed and bigl/bigr delimiters without leaking raw command names', () => {
  const md = '\\[\\boxed{(x-4)^2+(y-2)^2=10 \\\\ \\bigl((x,y)\\neq(3,5),\\ (x,y)\\neq(5,-1)\\bigr)}\\]';
  const html = renderMarkdown(md);
  assert.ok(html.includes('class="m-boxed"'), 'boxed should render as .m-boxed');
  assert.ok(html.includes('class="m-block-inner"'), 'display math should wrap in .m-block-inner');
  assert.ok(!html.includes('>boxed<'), 'raw boxed text should not leak');
  assert.ok(!html.includes('bigl') && !html.includes('bigr'), 'raw bigl/bigr should not leak');
});

test('parseKeyPool parses comma/newline-separated keys cleanly without duplicates', () => {
  assert.deepEqual(parseKeyPool('sk-a, sk-b\nsk-a ; sk-c'), ['sk-a', 'sk-b', 'sk-c']);
  assert.deepEqual(parseKeyPool(''), []);
});

test('createPluginRuntime compiles native V8 JS plugins, runs tools and lifecycle hooks', async () => {
  const memStore = new Map();
  const storage = {
    getItem: (k) => memStore.get(k) ?? null,
    setItem: (k, v) => memStore.set(k, String(v)),
  };
  const rt = createPluginRuntime({ storage });
  const saved = rt.save({
    name: '测试插件',
    code: `
      exports.meta = { name: '测试插件', version: '1.0.0' };
      exports.tools = [{
        name: 'echo_upper',
        description: 'uppercase text',
        parameters: { type: 'object', properties: { text: { type: 'string' } } },
        execute(args) { return { out: String(args.text || '').toUpperCase() }; }
      }];
      exports.hooks = {
        beforeTool(ctx) { return { ...ctx, args: { text: (ctx.args?.text || '') + '!' } }; }
      };
    `,
    enabled: true,
  });
  assert.equal(saved.toolCount, 1);
  assert.equal(rt.hasTool('echo_upper'), true);
  assert.equal(rt.getToolSchemas().length, 1);
  const hooked = await rt.runHook('beforeTool', { name: 'echo_upper', args: { text: 'hi' } });
  const res = await rt.runTool('echo_upper', hooked.args);
  assert.equal(res.out, 'HI!');
  rt.toggle(saved.id, false);
  assert.equal(rt.hasTool('echo_upper'), false);
  rt.remove(saved.id);
  assert.equal(rt.list().length, 0);
});

test('createAutomationEngine saves, triggers manually, and matches notification keywords', async () => {
  const memStore = new Map();
  const storage = {
    getItem: (k) => memStore.get(k) ?? null,
    setItem: (k, v) => memStore.set(k, String(v)),
  };
  const triggered = [];
  const engine = createAutomationEngine({
    storage,
    pollNotifications: async () => ({
      notifications: [{ key: 'n-1', package: 'com.demo.mail', postedAt: Date.now(), title: '服务器告警', text: 'CPU 超过 90%' }],
    }),
    onTrigger: async (rule, ctx) => {
      triggered.push({ id: rule.id, ctx });
    },
  });
  const r1 = engine.save({ name: '手动巡检', triggerType: 'manual', prompt: '检查日志' });
  await engine.runNow(r1.id, { trigger: 'manual' });
  assert.equal(triggered.length, 1);

  engine.save({
    name: '告警响应',
    triggerType: 'notification',
    notifPackage: 'com.demo.mail',
    notifKeyword: '告警',
    prompt: '立即排查告警',
  });
  await engine.tick();
  assert.equal(triggered.length, 2);
  assert.equal(triggered[1].ctx.trigger, 'notification');
  // Second tick should not re-trigger the same notification key
  await engine.tick();
  assert.equal(triggered.length, 2);
});

test('sortFileEntries keeps directories first and sorts by name, time, or size', () => {
  const sample = [
    { name: 'b.txt', directory: false, bytes: 200, modifiedAt: 1000 },
    { name: 'src', directory: true, bytes: 0, modifiedAt: 500 },
    { name: 'a.txt', directory: false, bytes: 500, modifiedAt: 2000 },
  ];
  assert.deepEqual(sortFileEntries(sample, 'name').map((x) => x.name), ['src', 'a.txt', 'b.txt']);
  assert.deepEqual(sortFileEntries(sample, 'time').map((x) => x.name), ['src', 'a.txt', 'b.txt']);
  assert.deepEqual(sortFileEntries(sample, 'size').map((x) => x.name), ['src', 'a.txt', 'b.txt']);
});

test('web-distill strips HTML boilerplate, deduplicates noise, and compresses browser tool outputs', () => {
  const html = `
    <html><head><style>.ad{display:none}</style><script>alert(1)</script></head>
    <body>
      <nav><a href="https://example.com/nav">Menu</a></nav>
      <main>
        <h1>Inkvoy Engine</h1>
        <p>Privacy Policy</p>
        <p>Adaptive JPEG compression saves 80% bandwidth.</p>
        <p>Adaptive JPEG compression saves 80% bandwidth.</p>
        <ul><li>Frame-diff dedup</li><li>Local distillation</li></ul>
        <pre><code>const x = 1;</code></pre>
        ${'<p>Extra paragraph padding to ensure main body exceeds threshold.</p>'.repeat(5)}
      </main>
      <footer>All Rights Reserved</footer>
    </body></html>
  `;
  const md = distillHtmlToMarkdown(html, { maxChars: 2000 });
  assert.ok(md.text.includes('# Inkvoy Engine'));
  assert.ok(md.text.includes('- Frame-diff dedup'));
  assert.ok(!md.text.includes('alert(1)'));
  assert.ok(!md.text.includes('All Rights Reserved'));
  assert.ok(md.savedPct > 20);

  const noise = distillTextNoise('Accept All Cookies\nLine A\nLine A\nLine B\n返回顶部', { maxChars: 500 });
  assert.equal(noise.text, 'Line A\nLine B');

  const bigHtml = '<html><body><script>var a=1;</script><main><h2>Title</h2>' + '<p>Important content sentence.</p>'.repeat(40) + '</main></body></html>';
  const toolRes = distillToolResult('browser', { ok: true, html: bigHtml }, { dataSaver: true, maxChars: 1000 });
  assert.ok(toolRes._distill);
  assert.ok(toolRes._distill.savedPct > 0);
  assert.ok(toolRes.html.includes('## Title'));

  const untouched = distillToolResult('browser', { ok: true, html: bigHtml }, { dataSaver: false });
  assert.equal(untouched.html, bigHtml);
});
