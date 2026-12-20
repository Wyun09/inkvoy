// Unified Minimalist Liquid-Glass App Shell for Inkvoy 6.0.
// Preserves 100% of original native features (DeepSeek Browser login, Computer surface,
// Local API Bridge, Custom Providers, Extensions/MCP, Host-Direct Terminal, File Manager,
// Permissions & Display settings) inside the clean pale-underwater UI.

import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { svgIcon } from './icons.js';
import { escapeHtml } from './syntax.js';
import { createChatView } from './chat-view.js';
import { createQuestionView } from './questions.js';
import { createFileManager } from './file-manager.js';
import { createSettingsView } from './settings-view.js';
import { initOceanBackground } from './ocean-bg.js';

export function initStudio({ client, native, providers, agentTools, extensions }) {
  const root = document.getElementById('app');
  if (!root) return;

  let activePage = 'chat';
  let dark = false;
  let toastTimer = null;
  let termInstance = null;
  let termId = null;
  let bridgeRunning = false;
  let fullscreenOn = Boolean(globalThis.NativeBridge?.fullscreen?.());

  try {
    dark = localStorage.getItem('inkvoy-theme') === 'dark';
  } catch {}
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  initOceanBackground(document.getElementById('ocean-canvas'));
  requestAnimationFrame(() => {
    const splash = document.getElementById('app-splash');
    root.classList.add('is-ready');
    if (splash) {
      setTimeout(() => {
        splash.classList.add('is-leaving');
        setTimeout(() => splash.remove(), 520);
      }, 420);
    }
  });

  const uiAct = (action, arg = {}) => globalThis.NativeBridge?.uiAction?.(action, JSON.stringify(arg));

  const toast = (msg) => {
    const el = document.getElementById('toast');
    if (!el || !msg) return;
    el.textContent = String(msg);
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
  };

  // Mount Spatial Underwater Sidebar Rail outside .app-shell
  let sideRail = document.getElementById('session-drawer');
  if (!sideRail) {
    sideRail = document.createElement('aside');
    sideRail.id = 'session-drawer';
    sideRail.className = 'side-rail';
    sideRail.setAttribute('aria-label', '会话列表');
    sideRail.innerHTML = `
      <div class="side-top-action">
        <button type="button" class="side-new-pill" id="btn-drawer-new">${svgIcon('plus', 'ic sm')}<span>新对话</span></button>
      </div>
      <div class="session-list" id="session-list"></div>
    `;
    root.parentNode.insertBefore(sideRail, root);
  }

  root.innerHTML = `
    <header class="topbar">
      <div class="top-left">
        <button type="button" class="icon-btn" id="btn-sessions" aria-label="会话列表">${svgIcon('menu', 'ic sm')}</button>
      </div>
      <div class="topbar-title">
        <strong id="top-title">Inkvoy</strong>
      </div>
      <div class="top-right">
        <button type="button" class="icon-btn" id="btn-browser-quick" aria-label="专用浏览器">${svgIcon('globe', 'ic sm')}</button>
        <button type="button" class="icon-btn" id="btn-new-chat" aria-label="新建对话">${svgIcon('plus', 'ic sm')}</button>
        <button type="button" class="icon-btn" id="btn-theme" aria-label="切换浅色或深色主题">${svgIcon(dark ? 'sun' : 'moon', 'ic sm')}</button>
      </div>
    </header>

    <main class="pages">
      <section class="page active" id="page-chat">
        <div class="qa-pager-bar" id="qa-pager" hidden>
          <div class="qa-pager">
            <button type="button" class="pager-btn" id="pager-prev" aria-label="上一页">${svgIcon('chevronUp', 'ic sm')}</button>
            <span class="pager-count" id="pager-count">1 / 1</span>
            <button type="button" class="pager-btn" id="pager-next" aria-label="下一页">${svgIcon('chevronDown', 'ic sm')}</button>
          </div>
        </div>
        <div class="chat-scroll" id="chat-scroll"><div class="chat-thread" id="chat-thread"></div></div>
        <div class="notice-bar" id="chat-notice" hidden>
          ${svgIcon('alert', 'ic sm')}<span class="grow" id="chat-notice-text"></span>
          <button type="button" class="btn" id="btn-notice-browser" hidden>${svgIcon('globe', 'ic sm')}<span>打开登录</span></button>
          <button type="button" class="btn" id="btn-retry">${svgIcon('refresh', 'ic sm')}<span>重试</span></button>
        </div>
        <div class="composer-wrap" id="composer-wrap">
          <button type="button" class="scroll-bottom-btn" id="btn-scroll-bottom" hidden aria-label="回到底部">${svgIcon('arrowDown', 'ic sm')}</button>
          <div class="tool-popover" id="tools-sheet" role="menu">
            <button type="button" class="tool-pop-item selected" id="toggle-agent">${svgIcon('layers', 'ic sm')}<span>Agent 模式</span><span class="micro-switch"></span></button>
            <button type="button" class="tool-pop-item" id="toggle-thinking">${svgIcon('wave', 'ic sm')}<span>深度思考</span><span class="micro-switch"></span></button>
            <div class="effort-row" id="effort-picker" role="group" aria-label="思考强度">
              <span class="effort-label">思考强度</span>
              <div class="effort-pills">
                <button type="button" class="effort-chip" data-effort="none">关</button>
                <button type="button" class="effort-chip" data-effort="low">低</button>
                <button type="button" class="effort-chip" data-effort="medium">中</button>
                <button type="button" class="effort-chip" data-effort="high">高</button>
              </div>
            </div>
            <button type="button" class="tool-pop-item" id="sheet-search">${svgIcon('search', 'ic sm')}<span>联网搜索</span><span class="ctx-badge-pct" id="pop-search-tag">原生</span><span class="micro-switch"></span></button>
            <button type="button" class="tool-pop-item" id="toggle-creator">${svgIcon('spark', 'ic sm')}<span>创造模式</span><span class="ctx-badge-pct">MCP/Skill</span><span class="micro-switch"></span></button>
            <div class="tool-pop-sep"></div>
            <button type="button" class="tool-pop-item" id="btn-attach">${svgIcon('paperclip', 'ic sm')}<span>导入文件</span></button>
            <button type="button" class="tool-pop-item" id="sheet-browser">${svgIcon('globe', 'ic sm')}<span>DeepSeek 浏览器</span></button>
            <button type="button" class="tool-pop-item" id="sheet-computer">${svgIcon('eye', 'ic sm')}<span>虚拟桌面 / 预览</span></button>
            <button type="button" class="tool-pop-item" id="sheet-compact">${svgIcon('refresh', 'ic sm')}<span>上下文管理</span><span class="ctx-badge-pct" id="pop-ctx-pct">0%</span></button>
            <button type="button" class="tool-pop-item" id="sheet-files">${svgIcon('folder', 'ic sm')}<span>文件管理</span></button>
            <button type="button" class="tool-pop-item" id="sheet-terminal">${svgIcon('terminal', 'ic sm')}<span>本机终端</span></button>
          </div>
          <form class="composer-box" id="chat-form">
            <button type="button" class="composer-lead-btn" id="btn-tools-sheet" aria-label="工具与模式">${svgIcon('plus', 'ic sm')}</button>
            <textarea class="composer-input" id="chat-input" rows="1" placeholder="" aria-label="输入消息"></textarea>
            <button type="submit" class="send-btn" id="btn-send" aria-label="发送">${svgIcon('send', 'ic sm')}</button>
          </form>
        </div>
      </section>

      <section class="page" id="page-files"></section>

      <section class="page" id="page-terminal">
        <div class="fm-toolbar">
          <strong style="font-size:14px">本机终端</strong>
          <span class="grow"></span>
          <button type="button" class="btn primary" id="btn-term-start">${svgIcon('terminal', 'ic sm')}<span>启动本机 Shell</span></button>
          <button type="button" class="btn" id="btn-term-paste">粘贴</button>
          <button type="button" class="btn" id="btn-term-clear">清屏</button>
        </div>
        <div class="term-host" id="term-host"></div>
      </section>

      <section class="page" id="page-browser">
        <div class="fm-toolbar">
          <button type="button" class="btn" id="btn-browser-back">${svgIcon('arrowLeft', 'ic sm')}<span>返回对话</span></button>
          <strong style="font-size:13.5px" id="browser-page-title">DeepSeek 专用浏览器</strong>
          <span class="grow"></span>
          <button type="button" class="btn primary" id="btn-browser-inspect">${svgIcon('check', 'ic sm')}<span>检测登录</span></button>
        </div>
        <div id="browser-slot" style="flex:1;min-height:0;position:relative;background:transparent"></div>
      </section>

      <section class="page" id="page-computer">
        <div class="comp-bar">
          <div class="comp-bar-row">
            <button type="button" class="comp-nav-btn" id="btn-computer-back" aria-label="返回对话">${svgIcon('arrowLeft', 'ic sm')}</button>
            <input id="comp-url-input" class="comp-url" type="url" inputmode="url" placeholder="输入网址、:5173 或搜索关键词">
            <button type="button" class="s-pill primary" id="btn-comp-go">前往</button>
          </div>
          <div class="comp-bar-row">
            <button type="button" class="s-pill" id="btn-comp-hist-back">后退</button>
            <button type="button" class="s-pill" id="btn-comp-hist-fwd">前进</button>
            <button type="button" class="s-pill" id="btn-comp-reload">刷新</button>
            <button type="button" class="s-pill" id="btn-comp-5173">:5173</button>
            <button type="button" class="s-pill" id="btn-comp-desktop">桌面版</button>
            <button type="button" class="s-pill" id="btn-comp-script">脚本</button>
            <span class="grow"></span>
            <button type="button" class="s-pill danger" id="btn-comp-takeover">接管</button>
          </div>
        </div>
        <div class="comp-script-box" id="comp-script-box">
          <textarea id="comp-script-input" class="s-textarea" rows="3" placeholder="输入要在当前网页执行的 JavaScript…"></textarea>
          <div style="display:flex;justify-content:flex-end;gap:6px">
            <button type="button" class="s-pill" id="btn-comp-script-close">关闭</button>
            <button type="button" class="s-pill primary" id="btn-comp-script-run">运行脚本</button>
          </div>
        </div>
        <div id="computer-slot" style="flex:1;min-height:0;position:relative;background:transparent"></div>
      </section>

      <section class="page" id="page-settings"></section>
    </main>

    <nav class="bottom-nav" aria-label="主导航">
      <button type="button" data-nav="chat" class="active">${svgIcon('chat', 'ic sm')}<span>对话</span></button>
      <button type="button" data-nav="files">${svgIcon('folder', 'ic sm')}<span>文件</span></button>
      <button type="button" data-nav="terminal">${svgIcon('terminal', 'ic sm')}<span>终端</span></button>
      <button type="button" data-nav="settings">${svgIcon('settings', 'ic sm')}<span>设置</span></button>
    </nav>

        <div class="shell-dismiss" id="shell-dismiss" aria-hidden="true"></div>
    <div class="ctx-scrim" id="context-sheet" aria-hidden="true">
      <div class="ctx-sheet" role="dialog" aria-modal="true" aria-label="上下文管理">
        <div class="sheet-handle"></div>
        <div class="ctx-head">
          <h3>上下文管理</h3>
          <button type="button" class="icon-btn" id="ctx-close" aria-label="关闭">${svgIcon('close', 'ic sm')}</button>
        </div>
        <p class="ctx-model" id="ctx-model-line">当前模型 · 本机估算基准</p>
        <div class="ctx-meter-row">
          <span class="ctx-pct" id="ctx-pct">0%</span>
          <span class="ctx-tok" id="ctx-tok">0 / 1,000,000 tokens</span>
        </div>
        <div class="ctx-bar-track"><div class="ctx-bar-fill" id="ctx-bar-fill" style="width:0%"></div></div>
        <div class="ctx-grid" id="ctx-grid"></div>
        <div class="s-group">
          <div class="s-row">
            <div class="s-row-info">
              <div class="s-row-title">上下文容量基准</div>
              <div class="s-row-sub">按当前模型窗口校正估算上限</div>
            </div>
          </div>
          <div class="ctx-limits" id="ctx-limits">
            <button type="button" class="s-chip" data-limit="16384">16K</button>
            <button type="button" class="s-chip" data-limit="32768">32K</button>
            <button type="button" class="s-chip" data-limit="65536">64K</button>
            <button type="button" class="s-chip" data-limit="131072">128K</button>
            <button type="button" class="s-chip" data-limit="262144">256K</button>
            <button type="button" class="s-chip" data-limit="1000000">1M</button>
          </div>
          <div class="s-row">
            <div class="s-row-info">
              <div class="s-row-title">接近 78% 时自动压缩</div>
              <div class="s-row-sub">保留近期三轮，完整历史随时可恢复</div>
            </div>
            <button type="button" class="micro-switch on" id="ctx-auto-sw" role="switch" aria-checked="true"></button>
          </div>
        </div>
        <details class="ctx-summary" id="ctx-summary" hidden>
          <summary>查看当前压缩摘要</summary>
          <pre id="ctx-summary-text"></pre>
        </details>
        <div class="ctx-foot">
          <button type="button" class="s-pill" id="ctx-restore">恢复完整上下文</button>
          <button type="button" class="s-pill primary" id="ctx-compact">压缩历史</button>
        </div>
      </div>
    </div>
  `;

  const $ = (id) => document.getElementById(id);
  const getProject = () => client.current()?.project || client.create().project;

  // Sync native WebView / Computer slot coordinates with MainActivity.applyBrowserLayout()
  function syncNativeSurface() {
    if (!globalThis.NativeBridge?.uiLayout) return;
    const isBrowser = activePage === 'browser';
    const isComputer = activePage === 'computer';
    const blocked = document.body.classList.contains('sidebar-open') || $('context-sheet')?.classList.contains('is-open');
    if ((!isBrowser && !isComputer) || blocked) {
      globalThis.NativeBridge.uiLayout(JSON.stringify({ visible: false, surface: 'browser' }));
      return;
    }
    const slot = $(isComputer ? 'computer-slot' : 'browser-slot');
    if (!slot) return;
    const rect = slot.getBoundingClientRect();
    globalThis.NativeBridge.uiLayout(JSON.stringify({
      visible: rect.width > 10 && rect.height > 10,
      surface: isComputer ? 'computer' : 'browser',
      left: Math.max(0, Math.round(rect.left)),
      top: Math.max(0, Math.round(rect.top)),
      width: Math.max(1, Math.round(rect.width)),
      height: Math.max(1, Math.round(rect.height)),
      viewportWidth: window.innerWidth || 390,
    }));
  }

  window.addEventListener('resize', () => {
    if (activePage === 'browser' || activePage === 'computer') requestAnimationFrame(syncNativeSurface);
  });

  function navigate(page) {
    activePage = page;
    root.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.id === 'page-' + page));
    root.querySelectorAll('[data-nav]').forEach((b) => b.classList.toggle('active', b.dataset.nav === page));
    if (page === 'files') void fileManager.refresh();
    if (page === 'settings') { settingsView?.refreshAll(); }
    requestAnimationFrame(() => {
      syncNativeSurface();
      if (page === 'browser' || page === 'computer') setTimeout(syncNativeSurface, 120);
    });
  }

  const fileManager = createFileManager({
    pageEl: $('page-files'),
    native,
    getProject,
    notify: toast,
    onImport: () => uiAct('import-file', { project: getProject() }),
    onExport: (path) => uiAct('export-file', { project: getProject(), path }),
  });

  const chatView = createChatView({
    scrollEl: $('chat-scroll'),
    threadEl: $('chat-thread'),
    scrollBtn: $('btn-scroll-bottom'),
    pagerEl: $('qa-pager'),
    onCopy: (text) => {
      if (globalThis.NativeBridge?.uiAction) uiAct('copy-text', { text });
      else navigator.clipboard?.writeText(text).catch(() => {});
      toast('已复制到剪贴板');
    },
    onOpenFile: (path) => {
      navigate('files');
      void fileManager.openFile(path);
    },
    onStarter: (promptText) => {
      const inp = $('chat-input');
      if (!inp) return;
      inp.value = promptText;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    },
    onOpenLink: (url) => {
      if (globalThis.NativeBridge?.uiAction) uiAct('open-link', { url });
      else window.open(url, '_blank', 'noopener,noreferrer');
    },
    onStarter: (promptText) => {
      $('chat-input').value = promptText;
      $('chat-form').requestSubmit();
    },
  });

  const questionView = agentTools
    ? createQuestionView({
        hostEl: $('composer-wrap'),
        composerEl: $('chat-form'),
        tools: agentTools,
        client,
        notify: toast,
        onShow: () => navigate('chat'),
      })
    : null;

  async function refreshRuntime() {
    try {
      const st = await native('runtime.status', {});
      $('env-status').textContent = st?.message || '本机直连运行环境已就绪';
    } catch (e) {
      $('env-status').textContent = e?.message || '无法获取运行环境状态';
    }
  }

  function renderProviders() {
    if (!providers) return;
    const cur = providers.current();
    $('model-summary').textContent = cur ? `当前接口：${cur.name} (${cur.model})` : '当前使用内置 DeepSeek 网页通道';
    const listEl = $('provider-list');
    if (!listEl) return;
    const items = providers.list?.() || [];
    if (!items.length) { listEl.replaceChildren(); return; }
    listEl.replaceChildren(...items.map((p) => {
      const row = document.createElement('div');
      row.className = 'fm-row';
      const active = cur?.id === p.id;
      row.innerHTML = `<div class="fm-row-main"><span class="fm-row-name">${escapeHtml(p.name || p.model)}</span><span class="grow"></span><span class="fm-row-meta">${escapeHtml(p.model || '')}</span></div>`;
      const useBtn = document.createElement('button');
      useBtn.type = 'button';
      useBtn.className = 'btn' + (active ? ' primary' : '');
      useBtn.textContent = active ? '使用中' : '切换';
      useBtn.onclick = async () => { await providers.select?.(p.id); toast('已切换至 ' + (p.name || p.model)); renderProviders(); };
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn';
      delBtn.textContent = '删除';
      delBtn.onclick = async () => { await providers.remove?.(p.id); toast('已删除配置'); renderProviders(); };
      row.append(useBtn, delBtn);
      return row;
    }));
  }

  function renderExtensions(state) {
    const listEl = $('ext-list');
    if (!listEl) return;
    const snap = state || extensions?.snapshot?.() || {};
    const items = snap.items || snap.plugins || [];
    if (!items.length) {
      $('ext-summary').textContent = '暂未安装第三方 MCP 或技能扩展，可点击下方导入。';
      listEl.replaceChildren();
      return;
    }
    $('ext-summary').textContent = `已加载 ${items.length} 项扩展与 MCP 工具。`;
    listEl.replaceChildren(...items.map((item) => {
      const row = document.createElement('div');
      row.className = 'fm-row';
      row.innerHTML = `<div class="fm-row-main"><span class="fm-row-name">${escapeHtml(item.name || item.id)}</span><span class="grow"></span><span class="fm-row-meta">${escapeHtml(item.status || (item.enabled ? '已启用' : '已停用'))}</span></div>`;
      return row;
    }));
  }

  async function openTerminal() {
    const host = $('term-host');
    if (termInstance) { try { termInstance.fit.fit(); termInstance.term.focus(); } catch {} return; }
    try {
      const term = new Terminal({
        fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 13, cursorBlink: true,
        theme: dark
          ? { background: '#101b24', foreground: '#e7f0f5', cursor: '#68accb' }
          : { background: '#ffffff', foreground: '#162936', cursor: '#276e8c' },
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(host);
      try { fit.fit(); } catch {}
      const res = await native('terminal.open', { project: getProject(), rows: term.rows, cols: term.cols });
      termId = res.id;
      termInstance = { term, fit };
      term.onData((data) => void native('terminal.input', { id: termId, data }).catch(() => {}));
      term.onResize(({ rows, cols }) => void native('terminal.resize', { id: termId, rows, cols }).catch(() => {}));
      const attached = await native('terminal.attach', { id: termId });
      if (attached?.buffer) term.write(Uint8Array.from(atob(attached.buffer), (c) => c.charCodeAt(0)));
      toast('本机终端已连接');
    } catch (err) {
      toast(err?.message || '启动终端失败');
    }
  }

  function render(state) {
    const s = client.current();
    const isActive = Boolean(state.active && state.active === s?.id);

    $('top-title').textContent = (s?.messages?.length && s?.title) ? s.title : 'Inkvoy';

    const sendBtn = $('btn-send');
    sendBtn.classList.toggle('is-stop', isActive);
    sendBtn.type = isActive ? 'button' : 'submit';
    sendBtn.setAttribute('aria-label', isActive ? '立即停止' : '发送');
    sendBtn.innerHTML = svgIcon(isActive ? 'stop' : 'send', 'ic sm');
    $('chat-form').classList.toggle('is-streaming', isActive);

    const notice = s?.notice || state.storage?.error || '';
    $('chat-notice').hidden = !notice;
    if (notice && $('btn-scroll-bottom')) $('btn-scroll-bottom').hidden = true;
    $('chat-notice').classList.toggle('is-error', s?.status === 'failed');
    $('chat-notice-text').textContent = notice;
    $('btn-notice-browser').hidden = !/登录|浏览器|DeepSeek/i.test(notice);
    $('btn-retry').hidden = isActive || s?.status === 'completed';

    const curEffort = s?.settings?.reasoningEffort && s.settings.reasoningEffort !== 'auto'
      ? s.settings.reasoningEffort
      : (s?.settings?.thinking ? 'high' : 'none');
    const effortLabels = { none: '关', off: '关', low: '低', medium: '中', high: '高' };
    $('toggle-agent').classList.toggle('selected', s?.settings?.agent !== false);
    $('toggle-thinking').classList.toggle('selected', curEffort !== 'none' && curEffort !== 'off');
    $('sheet-search').classList.toggle('selected', s?.settings?.search !== false);
    const creatorOn = !!(s?.settings?.creator ?? (localStorage.getItem('inkvoy-creator-mode') === '1'));
    $('toggle-creator')?.classList.toggle('selected', creatorOn);
    const searchTag = $('pop-search-tag');
    if (searchTag) searchTag.textContent = providers.hasDeepSeekSearch?.() ? 'API 原生' : '网页搜索';
    const quickLbl = $('effort-quick-label');
    if (quickLbl) quickLbl.textContent = `思考: ${effortLabels[curEffort] || curEffort}`;
    $('btn-effort-quick')?.classList.toggle('is-active', curEffort !== 'none' && curEffort !== 'off');
    root.querySelectorAll('#effort-picker .effort-chip').forEach((chip) => {
      chip.classList.toggle('selected', chip.dataset.effort === curEffort);
    });
    const curProv = providers.current?.();
    const modelPill = $('composer-model-pill');
    if (modelPill) modelPill.textContent = curProv ? (curProv.model || curProv.name || 'API') : 'DeepSeek';

    // Only show sessions with at least 1 sent message in the sidebar history!
    const visibleSessions = state.sessions.filter((item) => Array.isArray(item.messages) && item.messages.length > 0);
    const listEl = $('session-list');
    if (!visibleSessions.length) {
      listEl.innerHTML = '<div class="session-empty">发送消息后自动记录对话</div>';
    } else {
      listEl.replaceChildren(...visibleSessions.map((item) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'session-item' + (item.id === state.selected ? ' selected' : '');
        btn.innerHTML = `<span>${escapeHtml(item.title || '新对话')}</span>`;
        btn.onclick = () => { client.select(item.id); document.body.classList.remove('sidebar-open'); navigate('chat'); };
        return btn;
      }));
    }

    if (activePage === 'chat') {
      chatView.render(s, isActive, state.draft, state.toolOutput, {
        model: curProv ? (curProv.model || curProv.name || 'API') : 'DeepSeek',
        effort: effortLabels[curEffort] || curEffort,
        search: s?.settings?.search !== false,
      });
    }
  }

  // Event bindings
  root.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => navigate(b.dataset.nav)));
  $('btn-sessions').addEventListener('click', () => { document.body.classList.toggle('sidebar-open'); syncNativeSurface(); });
  $('shell-dismiss').addEventListener('click', () => { document.body.classList.remove('sidebar-open'); syncNativeSurface(); });
  $('btn-drawer-new').addEventListener('click', () => { client.create(); document.body.classList.remove('sidebar-open'); navigate('chat'); });
  $('btn-new-chat').addEventListener('click', () => { client.create(); navigate('chat'); });
  $('btn-browser-quick').addEventListener('click', () => navigate('browser'));
  $('btn-notice-browser').addEventListener('click', () => navigate('browser'));
  $('btn-browser-back').addEventListener('click', () => navigate('chat'));
  $('btn-computer-back').addEventListener('click', () => navigate('chat'));
  $('btn-browser-inspect').addEventListener('click', () => { uiAct('inspect'); toast('正在检测 DeepSeek 登录状态…'); });

  $('btn-theme').addEventListener('click', () => {
    dark = !dark;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    $('btn-theme').innerHTML = svgIcon(dark ? 'sun' : 'moon', 'ic sm');
    try { localStorage.setItem('inkvoy-theme', dark ? 'dark' : 'light'); } catch {}
    uiAct('theme', { dark });
  });

  const closeToolPop = () => {
    $('tools-sheet').classList.remove('is-open');
    $('btn-tools-sheet').classList.remove('is-open');
  };
  $('btn-tools-sheet').addEventListener('click', (e) => {
    e.stopPropagation();
    const open = !$('tools-sheet').classList.contains('is-open');
    $('tools-sheet').classList.toggle('is-open', open);
    $('btn-tools-sheet').classList.toggle('is-open', open);
  });
  document.addEventListener('click', (e) => {
    if ($('tools-sheet').classList.contains('is-open') && !$('tools-sheet').contains(e.target) && !$('btn-tools-sheet').contains(e.target)) {
      closeToolPop();
    }
  });
  $('sheet-browser').addEventListener('click', () => { closeToolPop(); navigate('browser'); });
  $('sheet-computer').addEventListener('click', () => { closeToolPop(); navigate('computer'); });
  $('sheet-search').addEventListener('click', () => {
    const s = client.current() || client.create();
    client.settings({ search: !s.settings.search });
    toast(s.settings.search ? '已开启联网搜索' : '已关闭联网搜索');
    closeToolPop();
  });
  $('sheet-compact').addEventListener('click', () => {
    openContextSheet();
  });
  $('sheet-files').addEventListener('click', () => { closeToolPop(); navigate('files'); });
  $('sheet-terminal').addEventListener('click', () => { closeToolPop(); navigate('terminal'); });

  $('toggle-agent').addEventListener('click', () => { const s = client.current() || client.create(); client.settings({ agent: !s.settings.agent }); });
  function getCreatorMode() {
    const s = client.current();
    if (s && typeof s.settings?.creator === 'boolean') return s.settings.creator;
    try { return localStorage.getItem('inkvoy-creator-mode') === '1'; } catch { return false; }
  }
  function setCreatorMode(next) {
    const on = !!next;
    try { localStorage.setItem('inkvoy-creator-mode', on ? '1' : '0'); } catch {}
    const s = client.current() || client.create();
    client.settings({ creator: on, ...(on ? { agent: true } : {}) });
    settingsView?.syncCreatorMode?.();
  }
  $('toggle-creator').addEventListener('click', () => {
    const next = !getCreatorMode();
    setCreatorMode(next);
    toast(next ? '已开启创造模式：AI 可直接制作并启用 Skill 或 MCP 插件' : '已关闭创造模式');
  });
  const setEffort = (level) => {
    const s = client.current() || client.create();
    const on = level !== 'none' && level !== 'off';
    client.settings({ thinking: on, reasoningEffort: level });
  };
  $('toggle-thinking').addEventListener('click', () => {
    const s = client.current() || client.create();
    const nextOn = !s.settings.thinking;
    setEffort(nextOn ? (s.settings.reasoningEffort && s.settings.reasoningEffort !== 'none' && s.settings.reasoningEffort !== 'auto' ? s.settings.reasoningEffort : 'high') : 'none');
  });
  root.querySelectorAll('#effort-picker .effort-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      setEffort(chip.dataset.effort || 'none');
      toast(`思考强度：${chip.textContent}`);
    });
  });

  $('btn-attach').addEventListener('click', () => { closeToolPop(); uiAct('import-file', { project: getProject() }); });
  $('btn-retry').addEventListener('click', () => void client.resume().catch((e) => toast(e.message)));

  $('btn-send').addEventListener('click', (e) => {
    if ($('btn-send').classList.contains('is-stop')) {
      e.preventDefault();
      void client.stop();
    }
  });

  const input = $('chat-input');
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(112, Math.max(22, input.scrollHeight)) + 'px';
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      $('chat-form').requestSubmit();
    }
  });
  $('chat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    try {
      await client.send(text, [], [], () => { input.value = ''; input.style.height = 'auto'; });
    } catch (err) {
      toast(err?.message || '发送失败');
    }
  });

  // Terminal & Settings actions
  $('btn-term-start').addEventListener('click', () => void openTerminal());
  $('btn-term-paste').addEventListener('click', () => uiAct('paste-terminal'));
  $('btn-term-clear').addEventListener('click', () => termInstance?.term?.clear());

  

  function renderContextSheet() {
    const u = client.contextUsage($('chat-input')?.value || '');
    const pctEl = $('pop-ctx-pct');
    if (pctEl) pctEl.textContent = `${u.percent}%`;
    if (!$('context-sheet')?.classList.contains('is-open')) return;
    $('ctx-model-line').textContent = `${u.name || u.model || '当前连接'} · ${u.capacitySource === 'manual' ? '手动容量基准' : u.capacitySource === 'model' ? '模型标称容量' : '本机估算基准'}`;
    $('ctx-pct').textContent = `${u.percent}%`;
    $('ctx-tok').textContent = `${u.used.toLocaleString()} / ${u.limit.toLocaleString()} tokens`;
    const fill = $('ctx-bar-fill');
    fill.style.width = `${Math.min(100, u.percent)}%`;
    fill.classList.toggle('warn', u.percent >= 75 && u.percent < 90);
    fill.classList.toggle('high', u.percent >= 90);
    const items = [['系统', u.system], ['工具', u.tools], ['历史', u.history], ['草稿', u.draft], ['已省', u.saved]];
    $('ctx-grid').innerHTML = items.map(([k, v]) => `<div class="ctx-cell"><strong>${v.toLocaleString()}</strong><span>${k}</span></div>`).join('');
    root.querySelectorAll('#ctx-limits .s-chip').forEach((b) => {
      const active = Number(b.dataset.limit) === u.limit;
      b.style.background = active ? 'var(--accent)' : '';
      b.style.color = active ? 'var(--accent-ink)' : '';
    });
    const sw = $('ctx-auto-sw');
    sw.classList.toggle('on', !!u.auto);
    sw.setAttribute('aria-checked', String(!!u.auto));
    const busy = !!client.snapshot().active;
    $('ctx-compact').disabled = busy || !u.canCompact;
    $('ctx-restore').disabled = busy || !u.checkpoint;
    $('ctx-summary').hidden = !u.checkpoint;
    $('ctx-summary-text').textContent = u.checkpoint?.summary || '';
  }
  function openContextSheet() {
    closeToolPop();
    $('context-sheet').classList.add('is-open');
    $('context-sheet').setAttribute('aria-hidden', 'false');
    renderContextSheet();
  }
  function closeContextSheet() {
    if (!$('context-sheet')?.classList.contains('is-open')) return false;
    $('context-sheet').classList.remove('is-open');
    $('context-sheet').setAttribute('aria-hidden', 'true');
    return true;
  }
  $('ctx-close').addEventListener('click', closeContextSheet);
  $('context-sheet').addEventListener('click', (e) => { if (e.target === $('context-sheet')) closeContextSheet(); });
  root.querySelectorAll('#ctx-limits .s-chip').forEach((b) => b.addEventListener('click', () => {
    client.contextSettings({ limit: Number(b.dataset.limit) });
    renderContextSheet();
    toast(`上下文容量已设为 ${b.textContent}`);
  }));
  $('ctx-auto-sw').addEventListener('click', () => {
    const u = client.contextUsage('');
    client.contextSettings({ auto: !u.auto });
    renderContextSheet();
    toast(!u.auto ? '已开启接近 78% 自动压缩' : '已关闭自动压缩');
  });
  $('ctx-compact').addEventListener('click', async () => {
    toast('正在压缩上下文…');
    try { await client.compact(); toast('上下文已压缩，原始历史可随时恢复'); }
    catch (err) { toast(err?.message || '无法压缩上下文'); }
    renderContextSheet();
  });
  $('ctx-restore').addEventListener('click', async () => {
    try { await client.restoreContext(); toast('已恢复完整上下文'); }
    catch (err) { toast(err?.message || '恢复失败'); }
    renderContextSheet();
  });

  let bridgeStateObj = {};
  const settingsView = createSettingsView($('page-settings'), {
    providers,
    extensions,
    native,
    uiAction: uiAct,
    getBridgeState: () => bridgeStateObj,
    getTheme: () => document.documentElement.dataset.theme || 'light',
    setTheme: (next) => {
      dark = next === 'dark';
      document.documentElement.dataset.theme = next;
      ocean?.setTheme(next);
      try { localStorage.setItem('inkvoy-theme', next); } catch {}
      uiAct('theme', { dark: next === 'dark' });
      $('btn-theme').innerHTML = svgIcon(dark ? 'sun' : 'moon', 'ic sm');
    },
    openSurface: (surf) => navigate(surf),
    showToast: toast,
    getProject: () => client.current()?.project || 'p-workspace',
    getSessionId: () => client.current()?.id || '',
    openContext: openContextSheet,
    getCreatorMode,
    setCreatorMode
  });

  // Computer browser controls (via native 'browser.ui')
  let compDesktop = false;
  function normalizeBrowserUrl(value) {
    const text = String(value || '').trim();
    if (!text) throw new Error('请输入网址或搜索内容');
    if (/^:\d+/.test(text)) return 'http://127.0.0.1' + text;
    if (/^[a-z][a-z\d+.-]*:\/\//i.test(text)) {
      const u = new URL(text);
      if (!['http:', 'https:'].includes(u.protocol)) throw new Error('仅支持 HTTP(S) 网页');
      return u.href;
    }
    if (/^(javascript|data|file|content|intent|about):/i.test(text)) throw new Error('此地址不能在浏览器打开');
    if (!/\s/.test(text) && (/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(text) || text.includes('.'))) {
      return new URL((/^(localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(text) ? 'http://' : 'https://') + text).href;
    }
    return 'https://www.bing.com/search?q=' + encodeURIComponent(text);
  }
  async function compAction(action, extra = {}) {
    try {
      const res = await native('browser.ui', { action, ...extra });
      if (res?.url && $('comp-url-input') && document.activeElement !== $('comp-url-input')) {
        $('comp-url-input').value = res.url;
      }
      if (typeof res?.desktop === 'boolean') {
        compDesktop = res.desktop;
        $('btn-comp-desktop')?.classList.toggle('primary', compDesktop);
      }
      requestAnimationFrame(syncNativeSurface);
      return res;
    } catch (e) {
      toast(e?.message || '浏览器操作失败');
      return null;
    }
  }
  const openCompUrl = (raw) => {
    try {
      const url = normalizeBrowserUrl(raw);
      $('comp-url-input').value = url;
      $('comp-url-input').blur();
      void compAction('open', { url });
    } catch (e) {
      toast(e?.message || '网址格式无效');
    }
  };
  $('btn-comp-go').addEventListener('click', () => openCompUrl($('comp-url-input').value));
  $('comp-url-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); openCompUrl($('comp-url-input').value); } });
  $('btn-comp-hist-back').addEventListener('click', () => void compAction('back'));
  $('btn-comp-hist-fwd').addEventListener('click', () => void compAction('forward'));
  $('btn-comp-reload').addEventListener('click', () => void compAction('reload'));
  $('btn-comp-5173').addEventListener('click', () => openCompUrl('http://127.0.0.1:5173'));
  $('btn-comp-desktop').addEventListener('click', () => void compAction('desktop', { desktop: !compDesktop }));
  $('btn-comp-script').addEventListener('click', () => {
    $('comp-script-box').classList.toggle('is-open');
    requestAnimationFrame(syncNativeSurface);
  });
  $('btn-comp-script-close').addEventListener('click', () => {
    $('comp-script-box').classList.remove('is-open');
    requestAnimationFrame(syncNativeSurface);
  });
  $('btn-comp-script-run').addEventListener('click', async () => {
    const code = $('comp-script-input').value.trim();
    if (!code) { toast('请先输入脚本代码'); return; }
    const res = await compAction('script', { code });
    if (res) toast('脚本已执行');
  });
  $('btn-comp-takeover').addEventListener('click', async () => {
    const res = await compAction('takeover');
    if (res) toast('已接管并停止 AI 操作');
  });

  globalThis.BridgeDashboard = { navigate, toast, layout: () => syncNativeSurface(), render: (val) => globalThis.StudioUI?.platformState?.(val), showResult: (val) => { if (val) toast(String(val)); } };
  globalThis.StudioUI = {
    render,
    questionState: (val) => questionView?.render(val),
    providerState: () => { settingsView?.renderProviders(); render(client.snapshot()); },
    extensionState: () => { if (activePage === 'settings') settingsView?.refreshAll(); },
    platformState: (val) => {
      if (val && typeof val === 'object') {
        bridgeStateObj = { ...bridgeStateObj, ...val };
        bridgeRunning = Boolean(val.running || val.serverRunning);
        settingsView?.renderBridge();
      }
    },
    closeDrawer: () => {
      if (closeContextSheet()) return true;
      if (activePage === 'browser' || activePage === 'computer') { navigate('chat'); return true; }
      if (document.body.classList.contains('sidebar-open')) { document.body.classList.remove('sidebar-open'); return true; }
      if ($('tools-sheet').classList.contains('is-open')) { closeToolPop(); return true; }
      return false;
    },
    nativeEvent: (event) => {
      if (event?.type === 'terminal' && termInstance && event.id === termId) {
        if (event.data) termInstance.term.write(Uint8Array.from(atob(event.data), (c) => c.charCodeAt(0)));
      } else if (event?.type === 'clipboard' && termInstance && termId && event.text) {
        void native('terminal.input', { id: termId, data: event.text }).catch(() => {});
      } else if (event?.type === 'import') {
        toast(event.error || '已导入 ' + event.path);
        if (!event.error && activePage === 'files') void fileManager.refresh();
      }
    },
  };

  uiAct('theme', { dark });
  try {
    if (localStorage.getItem('inkvoy-creator-mode') === '1') {
      const cur = client.current();
      if (cur && !cur.settings?.creator) client.settings({ creator: true });
    }
  } catch {}
  client.publish();
  settingsView?.refreshAll();
}
