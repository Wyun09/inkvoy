// Unified Minimalist Liquid-Glass App Shell for Inkvoy 6.0.
// Preserves 100% of original native features (DeepSeek Browser login, Computer surface,
// Local API Bridge, Custom Providers, Extensions/MCP, Host-Direct Terminal, File Manager,
// Permissions & Display settings) inside the clean pale-underwater UI.

import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { svgIcon } from './icons.js';
import { buildSideRailHtml, buildStudioShellHtml } from './studio-template.js';
import { escapeHtml } from './syntax.js';
import { createChatView } from './chat-view.js';
import { createQuestionView } from './questions.js';
import { createFileManager } from './file-manager.js';
import { createSettingsView } from './settings-view.js';
import { initOceanBackground } from './ocean-bg.js';
import { syncHub, getActiveAnnouncement, dismissAnnouncement, getCachedHubData, getHubUrl, resolveHubAssetUrl } from '../hub.js';
import { loadPrefs, savePrefs, getSlashCommands, inferToastTone } from '../preferences.js';

export function initStudio({ client, native, providers, agentTools, extensions, memory, pluginRuntime = null, automations = null }) {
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

  let toastHideTimer = null;
  const toast = (msg, opts = {}) => {
    const el = document.getElementById('toast');
    if (!el || !msg) return;
    const style = opts.style || loadPrefs().toastStyle || 'crisp-white';
    const tone = inferToastTone(msg, opts.type);
    const duration = Number(opts.duration) > 0 ? Number(opts.duration) : 2500;
    clearTimeout(toastTimer);
    clearTimeout(toastHideTimer);
    el.className = `toast toast--${style} toast--${tone}`;
    el.innerHTML = `<span class="toast-dot" aria-hidden="true"></span><span class="toast-msg">${escapeHtml(String(msg))}</span>`;
    el.hidden = false;
    el.classList.remove('is-leaving', 'is-visible');
    void el.offsetWidth;
    requestAnimationFrame(() => el.classList.add('is-visible'));
    toastTimer = setTimeout(() => {
      el.classList.remove('is-visible');
      el.classList.add('is-leaving');
      toastHideTimer = setTimeout(() => {
        el.hidden = true;
        el.classList.remove('is-leaving');
      }, 260);
    }, duration);
  };

  // Mount Spatial Underwater Sidebar Rail outside .app-shell
  let sideRail = document.getElementById('session-drawer');
  if (!sideRail) {
    sideRail = document.createElement('aside');
    sideRail.id = 'session-drawer';
    sideRail.className = 'side-rail';
    sideRail.setAttribute('aria-label', '会话列表');
    sideRail.innerHTML = buildSideRailHtml();
    root.parentNode.insertBefore(sideRail, root);
  }

  root.innerHTML = buildStudioShellHtml(dark);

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
    generateCommitMessage: async (diffText) => {
      const msgs = [
        { role: 'system', content: 'You are a concise Git commit message generator. Output a single-line Conventional Commit message in Chinese (or concise English prefix + Chinese summary, max 60 chars). Output ONLY the commit message, no quotes, no markdown.' },
        { role: 'user', content: `Generate a commit message for these changes:\n${diffText}` }
      ];
      return await providers.quickComplete(msgs);
    },
    native,
    getProject,
    getSessionDir: () => client.current()?.sessionDir || '',
    getSessionTitle: () => client.current()?.title || '当前会话',
    notify: toast,
    onImport: () => uiAct('import-file', { project: getProject() }),
    onExport: (path) => uiAct('export-file', { project: getProject(), path }),
    onReferenceFile: (filePath) => {
      if (!filePath) return;
      if (!pendingReferences.some((x) => x.path === filePath)) {
        pendingReferences.push({ kind: 'file', path: filePath, label: filePath.split('/').pop() || filePath });
        renderComposerChips();
      }
      navigate('chat');
      $('chat-input')?.focus();
      toast(`已引用 @${filePath.split('/').pop() || filePath}`);
    },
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
    onRevertFile: async (cpId, filePath) => {
      if (!confirm(`确定撤回对 ${filePath} 的修改吗？`)) return;
      try {
        const res = await client.revertFile(cpId, filePath);
        toast(res?.deleted ? `已移除新建文件 ${filePath}` : `已撤回 ${filePath} 的修改`);
      } catch (err) {
        toast(err?.message || '撤回失败');
      }
    },
    onRevertCheckpoint: async (cpId) => {
      if (!confirm('确定回退本轮 AI 的全部文件修改吗？')) return;
      try {
        const res = await client.revertCheckpoint(cpId);
        const n = res?.revertedPaths?.length || 0;
        toast(n ? `已回退本轮 ${n} 个文件的修改` : '本轮修改已回退');
      } catch (err) {
        toast(err?.message || '回退失败');
      }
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
    const isConfirm = loadPrefs().commandApprovalMode === 'confirm';
    if ($('pop-approval-tag')) $('pop-approval-tag').textContent = isConfirm ? '审核' : '免审';
    root.querySelectorAll('.approval-opt[data-approval]').forEach((b) => {
      b.classList.toggle('selected', b.dataset.approval === (isConfirm ? 'confirm' : 'auto'));
    });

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
    const isPlanMode = s?.work?.mode === 'plan';
    $('toggle-agent').classList.toggle('selected', s?.settings?.agent !== false);
    $('toggle-plan-mode')?.classList.toggle('selected', isPlanMode);
    const phasePill = $('top-phase-pill');
    if (phasePill) {
      phasePill.textContent = isPlanMode ? 'Plan' : 'Act';
      phasePill.classList.toggle('is-plan', isPlanMode);
    }
    if ($('btn-switch-act')) $('btn-switch-act').hidden = !isPlanMode || isActive;
    $('toggle-thinking').classList.toggle('selected', curEffort !== 'none' && curEffort !== 'off');
    $('sheet-search').classList.toggle('selected', s?.settings?.search !== false);
    const creatorOn = !!(s?.settings?.creator ?? (localStorage.getItem('inkvoy-creator-mode') === '1'));
    $('toggle-creator')?.classList.toggle('selected', creatorOn);
    const searchTag = $('pop-search-tag');
    if (searchTag) searchTag.textContent = providers.searchProviderLabel?.() || (providers.hasDeepSeekSearch?.() ? 'API 原生' : '网页搜索');
    const quickLbl = $('effort-quick-label');
    if (quickLbl) quickLbl.textContent = `思考: ${effortLabels[curEffort] || curEffort}`;
    $('btn-effort-quick')?.classList.toggle('is-active', curEffort !== 'none' && curEffort !== 'off');
    if ($('m-effort-val')) $('m-effort-val').textContent = effortLabels[curEffort] || '关';
    if ($('m-modes-val')) $('m-modes-val').textContent = s?.settings?.agent === false ? '纯对话' : (curEffort !== 'none' && curEffort !== 'off' ? '思考' : 'Agent');
    if ($('m-ctx-root-pct') && $('pop-ctx-pct')) $('m-ctx-root-pct').textContent = $('pop-ctx-pct').textContent;
    root.querySelectorAll('#effort-picker .effort-chip').forEach((chip) => {
      chip.classList.toggle('selected', chip.dataset.effort === curEffort);
    });
    const curProv = providers.current?.();
    const modelPill = $('composer-model-pill');
    if (modelPill) modelPill.textContent = curProv ? (curProv.model || curProv.name || 'API') : 'DeepSeek';

    // Render active composer mode pills (tappable shortcuts)
    const modePillsEl = $('composer-mode-pills');
    if (modePillsEl) {
      const pills = [];
      if (curEffort !== 'none' && curEffort !== 'off') pills.push(`<button type="button" class="c-mode-pill" data-quick-mode="thinking">思考·${effortLabels[curEffort] || curEffort}</button>`);
      if (s?.settings?.search !== false) pills.push(`<button type="button" class="c-mode-pill" data-quick-mode="search">${escapeHtml(providers.searchProviderLabel?.() || '联网')}</button>`);
      if (creatorOn) pills.push(`<button type="button" class="c-mode-pill is-creator" data-quick-mode="creator">创造</button>`);
      modePillsEl.innerHTML = pills.join('');
      modePillsEl.querySelectorAll('[data-quick-mode]').forEach((b) => {
        b.addEventListener('click', () => {
          const m = b.dataset.quickMode;
          if (m === 'thinking') $('toggle-thinking')?.click();
          else if (m === 'search') $('sheet-search')?.click();
          else if (m === 'creator') $('toggle-creator')?.click();
        });
      });
    }

    // Sidebar sessions: search + pinned group + rename / pin / delete actions
    const qStr = ($('session-search')?.value || '').trim().toLowerCase();
    const visibleSessions = state.sessions
      .filter((item) => Array.isArray(item.messages) && item.messages.length > 0)
      .filter((item) => !qStr || String(item.title || '新对话').toLowerCase().includes(qStr))
      .sort((a, b) => {
        if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      });
    const listEl = $('session-list');
    if (!visibleSessions.length) {
      listEl.innerHTML = `<div class="session-empty">${qStr ? '未找到匹配的对话' : '发送消息后自动记录对话'}</div>`;
    } else {
      const nodes = [];
      const pinned = visibleSessions.filter(x => x.pinned);
      const normal = visibleSessions.filter(x => !x.pinned);
      const buildRow = (item) => {
        const wrap = document.createElement('div');
        wrap.className = 'session-row' + (item.id === state.selected ? ' selected' : '') + (openSessionMenuId === item.id ? ' menu-open' : '');
        const mainBtn = document.createElement('button');
        mainBtn.type = 'button';
        mainBtn.className = 'session-item' + (item.id === state.selected ? ' selected' : '');
        mainBtn.innerHTML = `${item.pinned ? '<span class="session-pin-dot" title="已置顶"></span>' : ''}<span class="session-item-title">${escapeHtml(item.title || '新对话')}</span>`;
        mainBtn.onclick = () => { openSessionMenuId = ''; client.select(item.id); document.body.classList.remove('sidebar-open'); navigate('chat'); };
        const moreBtn = document.createElement('button');
        moreBtn.type = 'button';
        moreBtn.className = 'session-more-btn';
        moreBtn.setAttribute('aria-label', '对话操作');
        moreBtn.textContent = '⋯';
        moreBtn.onclick = (ev) => {
          ev.stopPropagation();
          openSessionMenuId = openSessionMenuId === item.id ? '' : item.id;
          render(client.snapshot());
        };
        const head = document.createElement('div');
        head.className = 'session-row-head';
        head.append(mainBtn, moreBtn);
        wrap.append(head);
        if (openSessionMenuId === item.id) {
          const actions = document.createElement('div');
          actions.className = 'session-row-actions';
          const pinBtn = document.createElement('button');
          pinBtn.type = 'button';
          pinBtn.className = 's-pill';
          pinBtn.textContent = item.pinned ? '取消置顶' : '置顶';
          pinBtn.onclick = (ev) => { ev.stopPropagation(); client.update(item.id, { pinned: !item.pinned }); openSessionMenuId = ''; toast(item.pinned ? '已取消置顶' : '已置顶对话'); };
          const renBtn = document.createElement('button');
          renBtn.type = 'button';
          renBtn.className = 's-pill';
          renBtn.textContent = '重命名';
          renBtn.onclick = (ev) => {
            ev.stopPropagation();
            const nextTitle = window.prompt('输入新对话名称', item.title || '');
            if (nextTitle && nextTitle.trim()) {
              client.update(item.id, { title: nextTitle.trim() });
              toast('已重命名对话');
            }
            openSessionMenuId = '';
            render(client.snapshot());
          };
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 's-pill danger';
          delBtn.textContent = '删除';
          delBtn.onclick = (ev) => {
            ev.stopPropagation();
            try { client.remove(item.id); openSessionMenuId = ''; toast('已删除对话'); }
            catch (err) { toast(err?.message || '无法删除当前运行中的会话'); }
          };
          actions.append(pinBtn, renBtn, delBtn);
          wrap.append(actions);
        }
        return wrap;
      };
      if (pinned.length) {
        const lbl = document.createElement('div');
        lbl.className = 'session-group-lbl';
        lbl.textContent = '已置顶';
        nodes.push(lbl, ...pinned.map(buildRow));
      }
      if (normal.length) {
        if (pinned.length) {
          const lbl = document.createElement('div');
          lbl.className = 'session-group-lbl';
          lbl.textContent = '近期对话';
          nodes.push(lbl);
        }
        nodes.push(...normal.map(buildRow));
      }
      listEl.replaceChildren(...nodes);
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
  const wideMq = window.matchMedia('(min-width: 720px) and (orientation: landscape), (min-width: 900px)');
  $('btn-sessions').addEventListener('click', () => {
    if (wideMq.matches) {
      document.body.classList.toggle('desktop-rail-collapsed');
    } else {
      document.body.classList.toggle('sidebar-open');
    }
    syncNativeSurface();
  });
  window.addEventListener('resize', () => {
    if (wideMq.matches && document.body.classList.contains('sidebar-open')) {
      document.body.classList.remove('sidebar-open');
    }
  });

  // Official Website Announcement Banner & Update Sync
  let currentHubAnnouncement = null;
  function renderHubBanner(data) {
    const bar = $('hub-ann-bar');
    if (!bar) return;
    if (!data) { bar.hidden = true; return; }
    if (data.hasUpdate && data.latestVersion && data.latestVersion.version) {
      const updId = 'update-' + data.latestVersion.version;
      const updAnn = {
        id: updId,
        tag: '新版本',
        title: `发现新版本 v${data.latestVersion.version}，点击直接下载 APK`,
        content: data.latestVersion.notes || (data.latestVersion.changelog || []).join('\n') || '官网已发布新版本安装包，建议更新体验。',
        date: data.latestVersion.releasedAt || '',
        actionLabel: '立即下载 APK',
        actionUrl: data.latestVersion.apkUrl || `${getHubUrl()}/downloads/inkvoy-latest.apk`,
      };
      const activeAnn = getActiveAnnouncement([updAnn, ...(data.announcements || [])]);
      currentHubAnnouncement = activeAnn;
    } else {
      currentHubAnnouncement = getActiveAnnouncement(data.announcements || []);
    }
    if (!currentHubAnnouncement) { bar.hidden = true; return; }
    $('hub-ann-badge').textContent = currentHubAnnouncement.tag || '公告';
    $('hub-ann-open').textContent = currentHubAnnouncement.title || '查看官网公告';
    bar.hidden = false;
  }

  function showHubAnnouncementDetail(ann) {
    if (!ann) return;
    const old = document.getElementById('hub-ann-modal');
    if (old) old.remove();
    const modal = document.createElement('div');
    modal.id = 'hub-ann-modal';
    modal.className = 'hub-modal-backdrop';
    const lines = String(ann.content || '').split(/\n+/).map((x) => x.trim()).filter(Boolean);
    const bodyHtml = lines.length > 1
      ? `<ul class="hub-modal-list">${lines.map((ln) => `<li>${escapeHtml(ln.replace(/^\d+[\.、]\s*/, ''))}</li>`).join('')}</ul>`
      : `<p class="hub-modal-p">${escapeHtml(ann.content || '')}</p>`;
    modal.innerHTML = `
      <div class="hub-modal-card" role="dialog" aria-modal="true">
        <div class="hub-modal-head">
          <span class="hub-ann-badge">${escapeHtml(ann.tag || '官网公告')}</span>
          <span class="hub-modal-date">${escapeHtml(ann.date || '')}</span>
        </div>
        <h3 class="hub-modal-title">${escapeHtml(ann.title || '公告详情')}</h3>
        <div class="hub-modal-body">${bodyHtml}</div>
        <div class="hub-modal-actions">
          ${ann.actionUrl ? `<button type="button" class="s-pill primary hub-btn-full" id="hub-modal-act">${escapeHtml(ann.actionLabel || '打开链接')}</button>` : ''}
          <div class="hub-modal-actions-row">
            <button type="button" class="s-pill" id="hub-modal-never">不再提示</button>
            <button type="button" class="s-pill" id="hub-modal-close">我知道了</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(modal);
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
    modal.querySelector('#hub-modal-close')?.addEventListener('click', () => modal.remove());
    modal.querySelector('#hub-modal-never')?.addEventListener('click', () => {
      if (ann.id) dismissAnnouncement(ann.id);
      if ($('hub-ann-bar')) $('hub-ann-bar').hidden = true;
      modal.remove();
    });
    modal.querySelector('#hub-modal-act')?.addEventListener('click', () => {
      if (ann.actionUrl) uiAct('open-url', { url: resolveHubAssetUrl(getHubUrl(), ann.actionUrl) });
      modal.remove();
    });
  }

  $('hub-ann-open')?.addEventListener('click', () => showHubAnnouncementDetail(currentHubAnnouncement));
  $('hub-ann-dismiss')?.addEventListener('click', () => {
    if (currentHubAnnouncement?.id) dismissAnnouncement(currentHubAnnouncement.id);
    $('hub-ann-bar').hidden = true;
  });

  let hubAutoPoppedId = '';
  const nativeHubFetch = (url) => native('hub.fetch', { url });
  window.inkvoyHubSync = async (opts = {}) => {
    const res = await syncHub({ ...opts, nativeFetch: nativeHubFetch });
    const effective = res.ok ? res : getCachedHubData();
    renderHubBanner(effective);
    if (opts.autoPopup && currentHubAnnouncement && currentHubAnnouncement.id !== hubAutoPoppedId) {
      hubAutoPoppedId = currentHubAnnouncement.id;
      showHubAnnouncementDetail(currentHubAnnouncement);
    }
    window.dispatchEvent(new CustomEvent('inkvoy-hub-updated', { detail: res }));
    return res;
  };
  const cachedHub = getCachedHubData();
  if (cachedHub) renderHubBanner(cachedHub);
  setTimeout(() => { void window.inkvoyHubSync({ autoPopup: true }); }, 900);
  $('shell-dismiss').addEventListener('click', () => { document.body.classList.remove('sidebar-open'); syncNativeSurface(); });
    $('btn-drawer-import')?.addEventListener('click', () => {
    if (globalThis.NativeBridge?.uiAction) {
      uiAct('import-chat');
      return;
    }
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json,application/json';
    inp.onchange = async () => {
      const file = inp.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const res = client.importSession(text);
        document.body.classList.remove('sidebar-open');
        navigate('chat');
        toast(res.count > 1 ? `已恢复 ${res.count} 个会话` : `已恢复会话「${res.session.title}」`);
      } catch (e) {
        toast(e?.message || '导入失败：无效的会话 JSON');
      }
    };
    inp.click();
  });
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

  const showToolPane = (paneId, isBack = false) => {
    const sheet = $('tools-sheet');
    if (!sheet) return;
    sheet.querySelectorAll('.menu-pane').forEach((pane) => {
      const active = pane.dataset.mpane === paneId;
      pane.classList.remove('is-in-next', 'is-in-back');
      pane.classList.toggle('active', active);
      if (active) {
        void pane.offsetWidth;
        pane.classList.add(isBack ? 'is-in-back' : 'is-in-next');
      }
    });
  };
  const closeToolPop = () => {
    $('tools-sheet').classList.remove('is-open');
    $('btn-tools-sheet').classList.remove('is-open');
    setTimeout(() => {
      if (!$('tools-sheet').classList.contains('is-open')) showToolPane('root', true);
    }, 180);
  };
  $('tools-sheet')?.addEventListener('click', (e) => {
    const go = e.target.closest('[data-mgo]');
    if (go) { e.stopPropagation(); showToolPane(go.dataset.mgo, false); return; }
    const back = e.target.closest('[data-mback]');
    if (back) { e.stopPropagation(); showToolPane(back.dataset.mback, true); return; }
    const appr = e.target.closest('.approval-opt[data-approval]');
    if (appr) {
      e.stopPropagation();
      const mode = appr.dataset.approval;
      savePrefs({ commandApprovalMode: mode });
      render(client.snapshot());
      toast(mode === 'confirm' ? '已开启高危命令审核模式' : '已切换为免审核极速模式');
      return;
    }
  });
  $('menu-open-slash')?.addEventListener('click', () => {
    closeToolPop();
    renderSlashMenu('');
    chatInputEl?.focus();
  });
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
    if (atMenuOpen && !$('at-menu')?.contains(e.target) && !$('btn-at-trigger')?.contains(e.target)) {
      closeAtMenu();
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
  $('pop-quick-compact')?.addEventListener('click', async () => {
    closeToolPop();
    try {
      toast('正在智能提炼历史上下文…');
      const cp = await client.compact();
      toast(`上下文压缩完成（原约 ${Math.round((cp?.before || 0) / 1000)}k tok）`);
    } catch (e) {
      toast(e?.message || '当前无需压缩或压缩失败');
    }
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

  let openSessionMenuId = '';
  let pendingAttachments = [];
  let pendingReferences = [];
  const attachmentPreviews = new Map();
  let atMenuOpen = false;
  let atWorkspaceFiles = [];

  function renderComposerChips() {
    const box = $('composer-chips');
    if (!box) return;
    if (!pendingAttachments.length && !pendingReferences.length) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    const attHtml = pendingAttachments.map((a, idx) => {
      const thumb = a?.id ? attachmentPreviews.get(a.id) : '';
      return `<div class="c-chip ${a?.image ? 'is-img' : ''}">${thumb ? `<img class="c-chip-thumb" src="${thumb}" alt="">` : svgIcon(a?.image ? 'fileImage' : 'paperclip', 'ic sm')}<span class="c-chip-lbl">${escapeHtml(a?.name || a?.path || '附件')}</span><button type="button" class="c-chip-del" data-rm-att="${idx}" aria-label="移除">${svgIcon('close', 'ic sm')}</button></div>`;
    }).join('');
    const refHtml = pendingReferences.map((r, idx) => {
      const ic = r.kind === 'skill' ? 'puzzle' : r.kind === 'memory' ? 'spark' : 'file';
      return `<div class="c-chip is-ref">${svgIcon(ic, 'ic sm')}<span class="c-chip-lbl">@${escapeHtml(r.label || r.name || r.path)}</span><button type="button" class="c-chip-del" data-rm-ref="${idx}" aria-label="移除">${svgIcon('close', 'ic sm')}</button></div>`;
    }).join('');
    box.innerHTML = attHtml + refHtml;
    box.querySelectorAll('[data-rm-att]').forEach((b) => b.addEventListener('click', () => {
      pendingAttachments.splice(Number(b.dataset.rmAtt), 1);
      renderComposerChips();
    }));
    box.querySelectorAll('[data-rm-ref]').forEach((b) => b.addEventListener('click', () => {
      pendingReferences.splice(Number(b.dataset.rmRef), 1);
      renderComposerChips();
    }));
  }

  async function attachImportedPath(filePath) {
    if (!filePath) return;
    if (pendingAttachments.length + pendingReferences.length >= 8) {
      toast('一次最多附加 8 个文件或引用');
      return;
    }
    try {
      const att = await native('file.attachment', { project: getProject(), path: filePath });
      if (att && !pendingAttachments.some((x) => x.path === att.path)) {
        pendingAttachments.push(att);
        if (att.image && att.id) {
          void native('media.data', { id: att.id }).then((dataUrl) => {
            if (typeof dataUrl === 'string' && dataUrl.startsWith('data:')) {
              attachmentPreviews.set(att.id, dataUrl);
              renderComposerChips();
            }
          }).catch(() => {});
        }
        renderComposerChips();
      }
    } catch {
      const fallback = { path: filePath, name: filePath.split('/').pop() || filePath };
      if (!pendingReferences.some((x) => x.path === filePath)) {
        pendingReferences.push({ kind: 'file', path: filePath, label: fallback.name });
        renderComposerChips();
      }
    }
  }

  function closeAtMenu() {
    atMenuOpen = false;
    const menu = $('at-menu');
    if (menu) menu.hidden = true;
  }

  async function openAtMenu(filterText = '') {
    const menu = $('at-menu');
    if (!menu) return;
    atMenuOpen = true;
    menu.hidden = false;
    const qLower = String(filterText || '').trim().toLowerCase();
    const extSnap = extensions?.snapshot?.() || {};
    const skills = (extSnap.plugins || []).map((pl) => ({
      kind: 'skill',
      plugin: pl.id,
      name: pl.name || pl.id,
      label: pl.name || pl.id,
      sub: pl.enabled ? '已启用 Skill' : '点击启用并加载',
    })).filter((x) => !qLower || x.label.toLowerCase().includes(qLower));

    if (!atWorkspaceFiles.length) {
      try {
        const fl = await native('file.list', { project: getProject(), path: '' });
        const entries = Array.isArray(fl?.entries) ? fl.entries : (Array.isArray(fl) ? fl : []);
        atWorkspaceFiles = entries.filter((e) => !e.directory && !e.isDirectory).slice(0, 30).map((e) => ({
          kind: 'file',
          path: e.path || e.name,
          label: e.name || e.path,
          sub: e.path || '工作区文件',
        }));
      } catch {}
    }
    const files = atWorkspaceFiles.filter((x) => !qLower || x.label.toLowerCase().includes(qLower) || x.path.toLowerCase().includes(qLower)).slice(0, 10);
    const memCount = memory?.snapshot?.().memories?.length || 0;
    const memItems = (!qLower || '记忆memory'.includes(qLower))
      ? [{ kind: 'memory', label: '本机记忆', sub: `已存 ${memCount} 条事实` }]
      : [];

    const sections = [];
    if (skills.length) {
      sections.push(`<div class="at-sec-title">Skill 技能</div>` + skills.slice(0, 8).map((s, i) => `<button type="button" class="at-item" data-at-kind="skill" data-at-idx="${i}">${svgIcon('puzzle', 'ic sm')}<span class="at-item-main"><strong>${escapeHtml(s.label)}</strong><small>${escapeHtml(s.sub)}</small></span></button>`).join(''));
    }
    if (files.length) {
      sections.push(`<div class="at-sec-title">工作区文件</div>` + files.map((f, i) => `<button type="button" class="at-item" data-at-kind="file" data-at-idx="${i}">${svgIcon('file', 'ic sm')}<span class="at-item-main"><strong>${escapeHtml(f.label)}</strong><small>${escapeHtml(f.sub)}</small></span></button>`).join(''));
    }
    if (memItems.length) {
      sections.push(`<div class="at-sec-title">上下文</div>` + memItems.map((m, i) => `<button type="button" class="at-item" data-at-kind="memory" data-at-idx="${i}">${svgIcon('spark', 'ic sm')}<span class="at-item-main"><strong>${escapeHtml(m.label)}</strong><small>${escapeHtml(m.sub)}</small></span></button>`).join(''));
    }
    menu.innerHTML = sections.length ? sections.join('') : `<div class="at-empty">没有匹配的文件或技能</div>`;

    const pickItem = async (item) => {
      const inp = $('chat-input');
      if (inp) {
        inp.value = inp.value.replace(/(?:^|\s)@[^\s@]*$/, (m) => (m.startsWith(' ') ? ' ' : ''));
        inp.focus();
      }
      if (pendingAttachments.length + pendingReferences.length >= 8) {
        toast('一次最多附加 8 个文件或引用');
        closeAtMenu();
        return;
      }
      if (item.kind === 'skill') {
        if (!pendingReferences.some((r) => r.kind === 'skill' && r.plugin === item.plugin)) {
          pendingReferences.push({ kind: 'skill', plugin: item.plugin, name: item.name, label: item.label });
          void extensions?.pluginToggle?.(item.plugin, true).catch(() => {});
          toast(`已引用并加载技能：${item.label}`);
        }
      } else if (item.kind === 'file') {
        if (!pendingReferences.some((r) => r.kind === 'file' && r.path === item.path)) {
          pendingReferences.push({ kind: 'file', path: item.path, label: item.label });
        }
      } else if (item.kind === 'memory') {
        if (!pendingReferences.some((r) => r.kind === 'memory')) {
          pendingReferences.push({ kind: 'memory', label: '本机记忆' });
        }
      }
      renderComposerChips();
      closeAtMenu();
    };

    menu.querySelectorAll('.at-item').forEach((btn) => btn.addEventListener('click', () => {
      const kind = btn.dataset.atKind;
      const idx = Number(btn.dataset.atIdx);
      const target = kind === 'skill' ? skills[idx] : kind === 'file' ? files[idx] : memItems[idx];
      if (target) void pickItem(target);
    }));
  }

  $('session-search')?.addEventListener('input', () => render(client.snapshot()));
  $('btn-at-trigger')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (atMenuOpen) closeAtMenu();
    else { atWorkspaceFiles = []; void openAtMenu(''); }
  });
  $('btn-quick-image')?.addEventListener('click', () => uiAct('import-image', { project: getProject() }));
  $('btn-attach-img')?.addEventListener('click', () => { closeToolPop(); uiAct('import-image', { project: getProject() }); });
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
    const m = input.value.slice(0, input.selectionStart || input.value.length).match(/(?:^|\s)@([^\s@]{0,32})$/);
    if (m) void openAtMenu(m[1] || '');
    else if (atMenuOpen) closeAtMenu();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      $('chat-form').requestSubmit();
    }
  });
  async function executeQuickSlashAction(cmdText) {
    const cmd = String(cmdText || '').trim().toLowerCase();
    if (cmd === '/undo') {
      const res = await client.undoLastTurn();
      const n = res?.revertedPaths?.length || 0;
      if (res?.undoneText && input) {
        input.value = res.undoneText;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      toast(n ? `已撤回上一轮对话并恢复 ${n} 个文件` : '已撤回上一轮对话');
      return true;
    }
    if (cmd === '/plan') {
      await client.setPlanMode(true);
      if (input) { input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); }
      toast('已切换到 Plan 只读规划模式');
      return true;
    }
    if (cmd === '/act') {
      await client.setPlanMode(false);
      if (input) { input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); }
      toast('已切换到 Act 执行模式');
      return true;
    }
    return false;
  }

  $('top-phase-pill')?.addEventListener('click', async () => {
    try {
      const isPlan = client.current()?.work?.mode === 'plan';
      await client.setPlanMode(!isPlan);
      toast(!isPlan ? '已切换到 Plan 只读规划模式' : '已切换到 Act 执行模式');
    } catch (err) {
      toast(err?.message || '切换模式失败');
    }
  });
  $('toggle-plan-mode')?.addEventListener('click', async () => {
    try {
      const isPlan = client.current()?.work?.mode === 'plan';
      await client.setPlanMode(!isPlan);
      closeToolPop();
      toast(!isPlan ? '已切换到 Plan 只读规划模式' : '已切换到 Act 执行模式');
    } catch (err) {
      toast(err?.message || '切换模式失败');
    }
  });
  $('btn-switch-act')?.addEventListener('click', async () => {
    try {
      const s = client.current();
      if (s?.work?.plan?.ready && s.work.plan.steps?.length) {
        await client.approvePlan();
        toast('已批准计划并切换到 Act 模式执行');
      } else {
        await client.setPlanMode(false);
        toast('已切回 Act 执行模式');
      }
    } catch (err) {
      toast(err?.message || '切换失败');
    }
  });

  $('chat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text && !pendingAttachments.length && !pendingReferences.length) return;
    closeAtMenu();
    closeSlashMenu();
    if (/^\/(?:undo|plan|act)$/i.test(text)) {
      try { await executeQuickSlashAction(text); } catch (err) { toast(err?.message || '执行指令失败'); }
      return;
    }
    const atts = [...pendingAttachments];
    const refs = [...pendingReferences];
    try {
      await client.send(text, atts, refs, () => {
        input.value = '';
        input.style.height = 'auto';
        pendingAttachments = [];
        pendingReferences = [];
        renderComposerChips();
      });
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
    setCreatorMode,
    memory,
    pluginRuntime,
    automations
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
  $('btn-comp-3000')?.addEventListener('click', () => openCompUrl('http://127.0.0.1:3000'));
  $('btn-comp-pip')?.addEventListener('click', () => uiAct('enter-pip'));
  $('btn-comp-desktop').addEventListener('click', () => void compAction('desktop', { desktop: !compDesktop }));

  // Built-in Dev Browser Lightweight DevTools (v1.2.7)
  let dtActiveTab = 'console';
  let dtData = { console: [], network: [], url: '', title: '' };
  function renderDevtoolsBody() {
    const body = $('comp-dt-body');
    if (!body) return;
    const cList = Array.isArray(dtData.console) ? dtData.console : [];
    const nList = Array.isArray(dtData.network) ? dtData.network : [];
    if ($('dt-console-cnt')) $('dt-console-cnt').textContent = String(cList.length);
    if ($('dt-net-cnt')) $('dt-net-cnt').textContent = String(nList.length);
    root.querySelectorAll('.comp-dt-tab').forEach((b) => b.classList.toggle('active', b.dataset.dttab === dtActiveTab));
    if (dtActiveTab === 'console') {
      if (!cList.length) {
        body.innerHTML = '<div class="comp-dt-empty">暂无 Console 日志或脚本报错</div>';
        return;
      }
      body.innerHTML = [...cList].reverse().slice(0, 80).map((item) => {
        const lvl = String(item.level || 'LOG').toUpperCase();
        const cls = lvl === 'ERROR' ? 'is-err' : lvl === 'WARNING' || lvl === 'WARN' ? 'is-warn' : '';
        const srcLoc = item.source ? `${item.source.split('/').pop()}${item.line ? ':' + item.line : ''}` : '';
        return `<div class="comp-dt-row ${cls}"><span class="comp-dt-lvl">${escapeHtml(lvl)}</span><span class="comp-dt-msg">${escapeHtml(item.message || '')}</span>${srcLoc ? `<span class="comp-dt-src">${escapeHtml(srcLoc)}</span>` : ''}</div>`;
      }).join('');
    } else {
      if (!nList.length) {
        body.innerHTML = '<div class="comp-dt-empty">暂无 fetch / XHR 请求记录</div>';
        return;
      }
      body.innerHTML = [...nList].reverse().slice(0, 80).map((item) => {
        const st = Number(item.status || 0);
        const fail = !item.ok || st >= 400 || st === 0;
        const dur = item.durationMs ? `${item.durationMs}ms` : '';
        return `<div class="comp-dt-row ${fail ? 'is-err' : ''}"><span class="comp-dt-lvl">${escapeHtml(item.method || 'GET')}</span><span class="comp-dt-status">${st || 'ERR'}</span><span class="comp-dt-msg">${escapeHtml(item.url || '')}${item.error ? ' · ' + escapeHtml(item.error) : ''}</span><span class="comp-dt-src">${escapeHtml(dur)}</span></div>`;
      }).join('');
    }
  }
  async function refreshDevtools() {
    const res = await compAction('devtools');
    if (res) {
      dtData = {
        console: Array.isArray(res.console) ? res.console : [],
        network: Array.isArray(res.network) ? res.network : [],
        url: res.url || '',
        title: res.title || ''
      };
      renderDevtoolsBody();
    }
  }
  const closeCompPanels = (except = '') => {
    if (except !== 'more' && $('comp-more-panel')) {
      $('comp-more-panel').hidden = true;
      $('btn-comp-more')?.classList.remove('active');
    }
    if (except !== 'script' && $('comp-script-box')) {
      $('comp-script-box').classList.remove('is-open');
    }
    if (except !== 'devtools' && $('comp-devtools-drawer')) {
      $('comp-devtools-drawer').hidden = true;
      $('btn-comp-devtools')?.classList.remove('active', 'primary');
    }
  };
  $('btn-comp-more')?.addEventListener('click', () => {
    const panel = $('comp-more-panel');
    if (!panel) return;
    const willOpen = panel.hidden;
    closeCompPanels(willOpen ? 'more' : '');
    panel.hidden = !willOpen;
    $('btn-comp-more')?.classList.toggle('active', willOpen);
    requestAnimationFrame(syncNativeSurface);
  });
  $('btn-comp-ask-ai')?.addEventListener('click', () => {
    const curUrl = ($('comp-url-input')?.value || '').trim();
    closeCompPanels();
    navigate('chat');
    const inp = $('chat-input');
    if (inp) {
      inp.value = curUrl
        ? `请观察当前 AI 浏览器打开的页面（${curUrl}），总结核心内容并告诉我接下来可以做什么。`
        : '请观察当前 AI 浏览器中的页面并帮我分析。';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.focus();
    }
  });
  $('btn-comp-devtools')?.addEventListener('click', () => {
    const drawer = $('comp-devtools-drawer');
    if (!drawer) return;
    const willOpen = drawer.hidden;
    closeCompPanels(willOpen ? 'devtools' : '');
    drawer.hidden = !willOpen;
    $('btn-comp-devtools').classList.toggle('active', willOpen);
    requestAnimationFrame(syncNativeSurface);
    if (willOpen) void refreshDevtools();
  });
  $('dt-close')?.addEventListener('click', () => {
    const drawer = $('comp-devtools-drawer');
    if (drawer) drawer.hidden = true;
    $('btn-comp-devtools')?.classList.remove('active', 'primary');
    requestAnimationFrame(syncNativeSurface);
  });
  $('dt-refresh')?.addEventListener('click', () => void refreshDevtools());
  $('dt-clear')?.addEventListener('click', async () => {
    await compAction('devtools_clear');
    dtData = { ...dtData, console: [], network: [] };
    renderDevtoolsBody();
    toast('已清空 DevTools 记录');
  });
  root.querySelectorAll('.comp-dt-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      dtActiveTab = btn.dataset.dttab || 'console';
      renderDevtoolsBody();
    });
  });
  $('dt-send-ai')?.addEventListener('click', async () => {
    await refreshDevtools();
    const errs = (dtData.console || []).filter((x) => ['ERROR', 'WARNING', 'WARN'].includes(String(x.level || '').toUpperCase())).slice(-12);
    const allLogs = errs.length ? errs : (dtData.console || []).slice(-8);
    const badNets = (dtData.network || []).filter((x) => !x.ok || Number(x.status || 0) >= 400 || Number(x.status || 0) === 0).slice(-12);
    const allNets = badNets.length ? badNets : (dtData.network || []).slice(-8);
    const lines = [
      `请帮我排查内置浏览器中当前页面的问题：`,
      `页面地址：${dtData.url || $('comp-url-input')?.value || '(未知)'}`,
      allLogs.length ? `Console 日志/报错：\n${allLogs.map((x) => `- [${x.level}] ${x.message}${x.source ? ` (${x.source}:${x.line || 0})` : ''}`).join('\n')}` : 'Console：无报错记录',
      allNets.length ? `Network 请求：\n${allNets.map((x) => `- ${x.method} ${x.status || 'ERR'} ${x.url}${x.error ? ` (${x.error})` : ''} ${x.durationMs || 0}ms`).join('\n')}` : 'Network：无异常请求'
    ];
    const drawer = $('comp-devtools-drawer');
    if (drawer) drawer.hidden = true;
    $('btn-comp-devtools')?.classList.remove('primary');
    navigate('chat');
    if (input) {
      input.value = lines.join('\n\n');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      $('chat-form')?.requestSubmit();
    }
  });
  $('btn-comp-script').addEventListener('click', () => {
    const willOpen = !$('comp-script-box').classList.contains('is-open');
    closeCompPanels(willOpen ? 'script' : '');
    $('comp-script-box').classList.toggle('is-open', willOpen);
    if (willOpen) $('comp-script-input')?.focus();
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

  // === v1.2.2 High-Risk Command Approval Modal ===
  function confirmHighRisk(risk) {
    return new Promise((resolve) => {
      const old = document.getElementById('risk-confirm-modal');
      if (old) old.remove();
      const modal = document.createElement('div');
      modal.id = 'risk-confirm-modal';
      modal.className = 'hub-modal-backdrop';
      modal.innerHTML = `
        <div class="hub-modal-card risk-modal-card" role="dialog" aria-modal="true" aria-label="高危命令审核">
          <div class="hub-modal-head">
            <span class="hub-ann-badge risk-badge">高危命令审核</span>
            <span class="hub-modal-date">${escapeHtml(risk?.toolName === 'shizuku_shell' ? 'Shizuku 特权' : '本机终端')}</span>
          </div>
          <h3 class="hub-modal-title">${escapeHtml(risk?.reason || '检测到潜在高危系统操作')}</h3>
          <pre class="risk-cmd-box">${escapeHtml(risk?.command || '')}</pre>
          <div class="hub-modal-actions">
            <button type="button" class="s-pill" id="risk-deny">拒绝</button>
            <button type="button" class="s-pill" id="risk-session">本会话免审</button>
            <button type="button" class="s-pill primary" id="risk-once">允许一次</button>
          </div>
        </div>`;
      document.body.appendChild(modal);
      const finish = (choice) => { modal.remove(); resolve(choice); };
      modal.querySelector('#risk-deny')?.addEventListener('click', () => finish('deny'));
      modal.querySelector('#risk-session')?.addEventListener('click', () => { toast('本会话已切换为免审核执行'); finish('session'); });
      modal.querySelector('#risk-once')?.addEventListener('click', () => finish('once'));
      modal.addEventListener('click', (e) => { if (e.target === modal) finish('deny'); });
    });
  }

  // === v1.2.2 Token Pill -> Context Sheet ===
  $('top-token-pill')?.addEventListener('click', () => {
    $('sheet-compact')?.click();
  });

  // === v1.2.2 Command Approval Mode Quick Toggle ===
  $('toggle-approval')?.addEventListener('click', () => {
    const cur = loadPrefs().commandApprovalMode;
    const next = cur === 'confirm' ? 'auto' : 'confirm';
    savePrefs({ commandApprovalMode: next });
    render(client.snapshot());
    toast(next === 'confirm' ? '已开启高危命令审核模式' : '已切换为免审核极速模式');
  });

  // === v1.2.2 Export Conversation to Markdown ===
  $('sheet-export-md')?.addEventListener('click', async () => {
    closeToolPop();
    const s = client.current();
    if (!s || !Array.isArray(s.messages) || !s.messages.length) {
      toast('当前还没有可导出的对话记录');
      return;
    }
    const title = s.title || 'Inkvoy 对话记录';
    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
    const lines = [`# ${title}`, '', `> 导出时间：${now.toLocaleString()}`, ''];
    for (const m of s.messages) {
      if (!m || m.internal || m.role === 'tool') continue;
      const roleLabel = m.role === 'user' ? '## 用户' : '## Inky';
      const content = typeof m.content === 'string' ? m.content.trim() : '';
      if (!content) continue;
      lines.push(roleLabel, '', content, '');
    }
    const md = lines.join('\n');
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(md); copied = true; }
    } catch {}
    const fileName = `inkvoy-chat-${stamp}.md`;
    try {
      await native('tool.execute', { id: 'export-' + Date.now(), project: getProject(), name: 'write_file', args: { path: fileName, content: md } });
      toast(copied ? `已保存 ${fileName} 并复制到剪贴板` : `已保存至项目：${fileName}`);
    } catch {
      toast(copied ? '已复制 Markdown 到剪贴板' : '导出失败，请检查项目权限');
    }
  });

  // === v1.2.2 Visual Terminal Toolchain Quick Bar ===
  $('term-quick-bar')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('.term-quick-pill[data-cmd]');
    if (!btn) return;
    const cmd = btn.dataset.cmd;
    if (!cmd) return;
    if (!termInstance || !termId) await openTerminal();
    if (termId) {
      void native('terminal.input', { id: termId, data: cmd + '\n' }).catch(() => {});
      toast(`已发送命令：${btn.textContent}`);
    }
  });

  // === v1.2.2 Slash Command Palette (/) ===
  const slashMenu = $('slash-menu');
  const chatInputEl = $('chat-input');
  function closeSlashMenu() {
    if (slashMenu) slashMenu.hidden = true;
  }
  function renderSlashMenu(filter = '') {
    if (!slashMenu) return;
    const q = String(filter || '').toLowerCase();
    const list = getSlashCommands().filter((item) =>
      !q || item.cmd.toLowerCase().includes(q) || item.label.toLowerCase().includes(q)
    );
    if (!list.length) { slashMenu.hidden = true; return; }
    slashMenu.innerHTML = list.map((item, idx) => `
      <button type="button" class="slash-item" data-idx="${idx}" data-cmd="${escapeHtml(item.cmd)}">
        <span class="slash-cmd">${escapeHtml(item.cmd)}</span>
        <span class="slash-meta">
          <strong class="slash-label">${escapeHtml(item.label)}</strong>
          <span class="slash-desc">${escapeHtml(item.desc)}</span>
        </span>
      </button>`).join('');
    slashMenu.hidden = false;
  }
  $('btn-slash-trigger')?.addEventListener('click', () => {
    if (!slashMenu) return;
    if (!slashMenu.hidden) { closeSlashMenu(); return; }
    renderSlashMenu('');
    chatInputEl?.focus();
  });
  const syncComposerHasText = () => {
    const has = Boolean((chatInputEl?.value || '').trim());
    $('chat-form')?.classList.toggle('has-text', has);
  };
  chatInputEl?.addEventListener('input', () => {
    syncComposerHasText();
    const val = chatInputEl.value || '';
    if (val.startsWith('/') && !val.includes(' ') && !val.includes('\n')) {
      renderSlashMenu(val);
    } else {
      closeSlashMenu();
    }
  });
  slashMenu?.addEventListener('click', (e) => {
    const itemBtn = e.target.closest('.slash-item[data-cmd]');
    if (!itemBtn || !chatInputEl) return;
    const found = getSlashCommands().find((x) => x.cmd === itemBtn.dataset.cmd);
    if (found) {
      if (found.action && ['undo', 'plan', 'act'].includes(found.action)) {
        closeSlashMenu();
        void executeQuickSlashAction(found.cmd).catch((err) => toast(err?.message || '执行失败'));
        return;
      }
      chatInputEl.value = found.prompt;
      chatInputEl.dispatchEvent(new Event('input', { bubbles: true }));
      chatInputEl.focus();
    }
    closeSlashMenu();
  });
  document.addEventListener('click', (e) => {
    if (slashMenu && !slashMenu.hidden && !slashMenu.contains(e.target) && e.target !== $('btn-slash-trigger') && e.target !== chatInputEl) {
      closeSlashMenu();
    }
  });

  globalThis.BridgeDashboard = { navigate, toast, layout: () => syncNativeSurface(), render: (val) => globalThis.StudioUI?.platformState?.(val), showResult: (val) => { if (val) toast(String(val)); } };
  globalThis.StudioUI = {
    render,
    confirmHighRisk,
    questionState: (val) => questionView?.render(val),
    providerState: () => { settingsView?.renderProviders(); render(client.snapshot()); },
    extensionState: () => { if (activePage === 'settings') settingsView?.refreshAll(); },
    memoryState: () => { if (activePage === 'settings') settingsView?.renderMemory?.(); },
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
        if (!event.error) {
          if (activePage === 'files') void fileManager.refresh();
          if (activePage === 'chat' && event.path) void attachImportedPath(event.path);
        }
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
