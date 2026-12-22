import { svgIcon } from './icons.js';
import { escapeHtml as esc } from './sanitize.js';
import { buildSettingsShellHtml } from './settings-template.js';
import { CURRENT_APP_VERSION, CURRENT_VERSION_CODE, getHubUrl, setHubUrl, getCachedHubData, clearDismissedAnnouncements } from '../hub.js';
import { loadPrefs, savePrefs, PROMPT_PRESETS, TOAST_STYLES } from '../preferences.js';
import { parseMcpInput } from '../extension-input.js';

const PRESETS = [
  { label: 'DeepSeek', name: 'DeepSeek API', endpoint: 'https://api.deepseek.com/v1', model: 'deepseek-chat', reasoning: true, vision: false },
  { label: 'OpenAI', name: 'OpenAI', endpoint: 'https://api.openai.com/v1', model: 'gpt-4o', reasoning: true, vision: true },
  { label: 'Anthropic', name: 'Anthropic', endpoint: 'https://api.anthropic.com/v1', model: 'claude-3-7-sonnet-latest', reasoning: true, vision: true },
  { label: 'OpenRouter', name: 'OpenRouter', endpoint: 'https://openrouter.ai/api/v1', model: 'deepseek/deepseek-r1', reasoning: true, vision: true },
  { label: 'Ollama', name: 'Ollama', endpoint: 'http://127.0.0.1:11434/v1', model: 'qwen2.5-coder:7b', reasoning: false, vision: false }
];

const BUILTIN_SKILLS = [
  { id: 'debug', label: '排错与修复' },
  { id: 'review', label: '代码审查' },
  { id: 'research', label: '网页调研' },
  { id: 'security', label: '安全审计' },
  { id: 'reverse', label: '逆向分析' },
  { id: 'pentest', label: '授权渗透测试' }
];

const VIEW_ALIASES = {
  connect: 'models',
  prefs: 'display'
};

export function createSettingsView(container, {
  providers,
  extensions,
  native,
  uiAction,
  getBridgeState,
  getTheme,
  setTheme,
  openSurface,
  showToast,
  getProject,
  getSessionId,
  openContext,
  getCreatorMode = () => false,
  setCreatorMode = () => {},
  memory = null,
  pluginRuntime = null,
  automations = null
}) {
  const toast = (...args) => showToast?.(...args);
  let activeView = 'home';
  let accounts = [];
  let processes = [];
  let fileChanges = [];
  let fetchedModels = [];
  let envStatusText = '本机直连模式可用';
  let fullscreenOn = false;
  let searchPolicy = 'on';
  let agentPolicy = 'strict';
  let uiScale = '100';
  let orientation = 'auto';
  let appControlStatus = { connected: false, armed: false, notice: '', allowedPackages: [] };
  let appControlApps = [];
  let appControlQuery = '';
  let appControlConsent = false;
  let appControlLoaded = false;
  let previewOpenKey = '';
  let autoPipOn = (() => { try { return localStorage.getItem('inkvoy-auto-pip') === '1'; } catch { return false; } })();
  let shizukuEnabled = (() => { try { return localStorage.getItem('inkvoy-shizuku-enabled') === '1'; } catch { return false; } })();

  container.innerHTML = buildSettingsShellHtml({
    presets: PRESETS,
    builtinSkills: BUILTIN_SKILLS,
    toastStyles: TOAST_STYLES,
    promptPresets: PROMPT_PRESETS,
    currentAppVersion: CURRENT_APP_VERSION,
    envStatusText,
  });

  const q = sel => container.querySelector(sel);
  const qa = sel => container.querySelectorAll(sel);

  function openView(viewId) {
    const target = VIEW_ALIASES[viewId] || viewId || 'home';
    const isPop = target === 'home' && activeView && activeView !== 'home';
    activeView = target;
    qa('.s-view').forEach(v => {
      const isActive = v.dataset.sview === target;
      v.classList.remove('is-push-in', 'is-pop-in');
      v.classList.toggle('active', isActive);
      if (isActive) {
        void v.offsetWidth;
        v.classList.add(isPop ? 'is-pop-in' : 'is-push-in');
      }
    });
    const body = q('.s-body');
    if (body) body.scrollTop = 0;
    if (target === 'models') void refreshAccounts();
    if (target === 'extensions') { syncCreatorMode(); void refreshExtensions(); void refreshAppControlStatusOnly(); renderJsPlugins(); renderAutomations(); }
    if (target === 'system') void refreshAppControlStatusOnly();
    if (target === 'appcontrol') { syncAutoPip(); void refreshAppControl(); }
    if (target === 'search') renderSearchConfig();
    if (target === 'memory') renderMemory();
    if (target === 'lsp') void refreshLsp();
    if (target === 'shizuku') void refreshShizuku();
    if (target === 'workspace') {
      void refreshEnv();
      void refreshProcesses();
      void refreshChanges();
    }
    if (target === 'display') syncThemeSeg();
    if (target === 'hub') renderHubView(getCachedHubData());
    if (target === 'proxy') void refreshProxyConfig();
  }

  qa('[data-snav]').forEach(btn => btn.addEventListener('click', () => openView(btn.dataset.snav)));
  qa('[data-sback]').forEach(btn => btn.addEventListener('click', () => openView('home')));

  function syncThemeSeg() {
    const t = getTheme();
    qa('#s-theme-seg button').forEach(b => b.classList.toggle('active', b.dataset.val === t));
    const tv = q('#s-home-theme-val');
    if (tv) tv.textContent = t === 'dark' ? '深色' : '浅色';
  }

  function renderBridge() {
    const b = getBridgeState() || {};
    const running = !!(b.running || b.status === 'running' || b.serverRunning);
    const loggedIn = b.loggedIn === true || b.webLoggedIn === true;
    const dsEl = q('#s-ds-status');
    if (dsEl) {
      if (b.inspecting) dsEl.textContent = '正在检测 DeepSeek 网页状态…';
      else if (b.needsVerification) dsEl.textContent = '需要完成人机验证，请点击登录';
      else if (loggedIn) dsEl.textContent = `已登录就绪${b.reasoningMode ? ' · 支持深度思考' : ''}`;
      else if (b.hasInspection) dsEl.textContent = b.lastError || '未登录，请点击登录';
      else dsEl.textContent = '点击检测确认登录状态';
    }
    const gwTitle = q('#s-gw-title');
    const gwSub = q('#s-gw-sub');
    const gwSw = q('#s-gw-toggle');
    if (gwTitle) gwTitle.textContent = running ? '本机接口运行中' : '本机接口已停止';
    if (gwSub) {
      if (b.probeRunning) gwSub.textContent = '正在执行接口自测…';
      else if (b.testStatus) gwSub.textContent = b.testStatus;
      else gwSub.textContent = `免 API Key 直连 · ${b.url || b.endpoint || 'http://127.0.0.1:8787/v1'}`;
    }
    if (gwSw) {
      gwSw.classList.toggle('on', running);
      gwSw.setAttribute('aria-checked', String(running));
    }
    const gwHomeVal = q('#s-home-gw-val');
    if (gwHomeVal) gwHomeVal.textContent = running ? '运行中' : '未启动';

    const reqEl = q('#s-gw-req');
    const contEl = q('#s-gw-cont');
    const ttftEl = q('#s-gw-ttft');
    const totalReq = b.taskboard?.totalRequests ?? b.requestCount ?? b.requests ?? 0;
    const reused = b.conversations?.reused ?? b.continuationCount ?? b.continuations ?? 0;
    const avgMs = b.taskboard?.avgFirstTokenMs ?? b.avgFirstTokenMs ?? 0;
    if (reqEl) reqEl.textContent = String(totalReq);
    if (contEl) contEl.textContent = String(reused);
    if (ttftEl) ttftEl.textContent = avgMs > 0 ? `${Math.round(avgMs)}ms` : '--';

    if (b.orientation && ['auto', 'portrait', 'landscape'].includes(b.orientation)) {
      orientation = b.orientation;
      qa('#s-orient-seg button').forEach(x => x.classList.toggle('active', x.dataset.val === orientation));
    }
    if (typeof b.webSearchDefault === 'boolean') {
      searchPolicy = b.webSearchDefault ? 'on' : 'off';
      qa('#s-search-policy button').forEach(x => x.classList.toggle('active', x.dataset.val === searchPolicy));
      const cv = q('#s-home-chat-val');
      if (cv) cv.textContent = b.webSearchDefault ? '联网开' : '联网关';
    }
    if (typeof b.agentStrict === 'boolean') {
      agentPolicy = b.agentStrict ? 'strict' : 'compat';
      qa('#s-agent-policy button').forEach(x => x.classList.toggle('active', x.dataset.val === agentPolicy));
    }
    if (typeof b.fullscreen === 'boolean') {
      fullscreenOn = b.fullscreen;
      const fsw = q('#s-fullscreen-sw');
      if (fsw) { fsw.classList.toggle('on', fullscreenOn); fsw.setAttribute('aria-checked', String(fullscreenOn)); }
    }
  }

  function renderProviders() {
    const snap = providers.snapshot();
    const cur = providers.current();
    const curEl = q('#s-current-model');
    const label = cur ? `${cur.name} · ${cur.model}` : 'DeepSeek 网页通道（默认）';
    if (curEl) curEl.textContent = label;

    const homeSub = q('#s-home-model-sub');
    const homeBadge = q('#s-home-model-badge');
    const homeProvVal = q('#s-home-providers-val');
    if (homeSub) homeSub.textContent = cur ? `${cur.name} · ${cur.model}` : 'DeepSeek 网页通道';
    if (homeBadge) homeBadge.textContent = cur ? 'API' : '网页';
    if (homeProvVal) homeProvVal.textContent = snap.profiles?.length ? `${snap.profiles.length} 个接口` : '默认';

    const profs = Array.isArray(snap.profiles) ? snap.profiles : [];
    const bindRoleSelect = (selId, role, emptyLabel) => {
      const el = q(selId);
      if (!el) return;
      const curVal = providers.getRoleId?.(role) || '';
      el.innerHTML = `<option value="">${emptyLabel}</option>` + profs.map(p =>
        `<option value="${esc(p.id)}"${p.id === curVal ? ' selected' : ''}>${esc(p.name || p.model)}</option>`
      ).join('');
    };
    bindRoleSelect('#s-fast-select', 'fast', '跟随当前');
    bindRoleSelect('#s-vision-select', 'vision', '跟随当前');
    bindRoleSelect('#s-fallback-select', 'fallback', '关闭');
    const group = q('#s-providers-group');
    const list = q('#s-providers-list');
    if (!group || !list) return;
    if (!snap.profiles?.length) {
      group.style.display = 'none';
      list.innerHTML = '';
      return;
    }
    group.style.display = '';
    list.innerHTML = snap.profiles.map(p => {
      const isCur = snap.activeId === p.id;
      return `
        <div class="s-row">
          <div class="s-row-info">
            <div class="s-row-title">${esc(p.name)} ${isCur ? '<span class="s-badge">当前</span>' : ''}</div>
            <div class="s-row-sub">${esc(p.model)}</div>
          </div>
          <div class="s-row-actions">
            ${isCur ? '' : `<button type="button" class="s-pill" data-p-use="${esc(p.id)}">使用</button>`}
            <button type="button" class="s-pill danger" data-p-del="${esc(p.id)}">删除</button>
          </div>
        </div>
      `;
    }).join('');
    list.querySelectorAll('[data-p-use]').forEach(btn => btn.addEventListener('click', () => {
      providers.select(btn.dataset.pUse);
      renderProviders();
      showToast('已切换模型通道');
    }));
    list.querySelectorAll('[data-p-del]').forEach(btn => btn.addEventListener('click', () => {
      providers.remove(btn.dataset.pDel);
      renderProviders();
      showToast('已删除服务商');
    }));
  }

  async function refreshAccounts() {
    const box = q('#s-accounts-list');
    const cnt = q('#s-acct-count');
    if (!box) return;
    try {
      const res = await native('account.list');
      accounts = Array.isArray(res?.accounts) ? res.accounts : (Array.isArray(res) ? res : []);
      if (cnt) cnt.textContent = accounts.length ? `已授权 ${accounts.length} 个账号` : '通过官方网页授权使用';
      if (!accounts.length) { box.innerHTML = ''; return; }
      box.innerHTML = accounts.map(a => `
        <div class="s-row">
          <div class="s-row-info">
            <div class="s-row-title">${esc(a.email || a.name || 'ChatGPT 账号')}</div>
            <div class="s-row-sub">${esc(a.plan || a.status || '已授权')}</div>
          </div>
          <div class="s-row-actions">
            <button type="button" class="s-pill" data-acct-use="${esc(a.id)}">使用</button>
            <button type="button" class="s-pill danger" data-acct-out="${esc(a.id)}">退出</button>
          </div>
        </div>
      `).join('');
      box.querySelectorAll('[data-acct-use]').forEach(b => b.addEventListener('click', () => {
        try {
          const p = providers.upsert({ kind: 'openai-account', accountId: b.dataset.acctUse, name: 'ChatGPT', model: 'gpt-5' });
          providers.select(p.id);
          renderProviders();
          showToast('已切换到 ChatGPT 账号');
        } catch (err) { showToast(err.message); }
      }));
      box.querySelectorAll('[data-acct-out]').forEach(b => b.addEventListener('click', async () => {
        try {
          await native('account.logout', { id: b.dataset.acctOut });
          showToast('已退出账号');
          await refreshAccounts();
        } catch (err) { showToast(err.message); }
      }));
    } catch {
      box.innerHTML = '';
    }
  }

  function syncCreatorMode() {
    const on = !!getCreatorMode();
    const sw = q('#s-creator-sw');
    if (sw) {
      sw.classList.toggle('on', on);
      sw.setAttribute('aria-checked', String(on));
    }
  }

  function updateAppControlBadges() {
    const st = appControlStatus || {};
    const count = Array.isArray(st.allowedPackages) ? st.allowedPackages.length : 0;
    const shortText = st.armed ? `操控中 (${count})` : st.connected ? (count ? `已连接 · ${count} 应用` : '已连接') : '未开启';
    const sysVal = q('#s-sys-ac-val');
    const extVal = q('#s-ext-ac-val');
    if (sysVal) sysVal.textContent = shortText;
    if (extVal) extVal.textContent = shortText;
  }

  function renderAppControl() {
    const st = appControlStatus || {};
    const allowed = new Set(Array.isArray(st.allowedPackages) ? st.allowedPackages : []);
    const titleEl = q('#s-ac-conn-title');
    const noticeEl = q('#s-ac-notice');
    const pillEl = q('#s-ac-pill');
    const consentSw = q('#s-ac-consent');
    const armBtn = q('#s-ac-arm-btn');
    const cntEl = q('#s-ac-count');
    const listEl = q('#s-ac-list');

    updateAppControlBadges();
    if (titleEl) titleEl.textContent = st.connected ? '无障碍服务已连接' : '无障碍服务未开启';
    if (noticeEl) noticeEl.textContent = st.notice || (st.connected ? '请选择允许操控的应用，确认授权后点击启用本次操控。' : '请先点击下方按钮前往系统无障碍设置开启 Inkvoy 服务。');
    if (pillEl) {
      pillEl.textContent = st.armed ? '操控已启用' : (st.connected ? '已连接' : '未开启');
      pillEl.className = 's-ext-pill ' + (st.armed ? 'ok' : (st.connected ? 'info' : 'muted'));
    }
    if (consentSw) {
      const checked = st.armed || appControlConsent;
      consentSw.classList.toggle('on', checked);
      consentSw.setAttribute('aria-checked', String(checked));
    }
    if (armBtn) {
      if (st.armed) {
        armBtn.textContent = '暂停操控';
        armBtn.className = 's-pill danger full';
        armBtn.disabled = false;
      } else {
        armBtn.textContent = '启用本次操控';
        armBtn.className = 's-pill primary full';
        armBtn.disabled = !st.connected || allowed.size === 0 || !appControlConsent;
      }
    }
    if (cntEl) cntEl.textContent = `${allowed.size} 个已选`;
    if (!listEl) return;

    if (!appControlLoaded) {
      listEl.innerHTML = `<div class="s-empty">正在读取本机应用列表…</div>`;
      return;
    }
    if (!appControlApps.length) {
      listEl.innerHTML = `<div class="s-empty">未读取到可操控应用，请点击上方「重新检测」</div>`;
      return;
    }
    const query = appControlQuery.trim().toLowerCase();
    const filtered = appControlApps
      .filter(a => !query || String(a.label || '').toLowerCase().includes(query) || String(a.package || '').toLowerCase().includes(query))
      .sort((a, b) => {
        const as = allowed.has(a.package) ? 0 : 1;
        const bs = allowed.has(b.package) ? 0 : 1;
        if (as !== bs) return as - bs;
        return String(a.label || a.package).localeCompare(String(b.label || b.package), 'zh-Hans');
      });

    if (!filtered.length) {
      listEl.innerHTML = `<div class="s-empty">没有匹配「${esc(appControlQuery)}」的应用</div>`;
      return;
    }
    listEl.innerHTML = filtered.slice(0, 120).map(a => {
      const on = allowed.has(a.package);
      return `
        <div class="s-row s-ac-app-row">
          <div class="s-row-info">
            <div class="s-row-title">${esc(a.label || a.package)}</div>
            <div class="s-row-sub">${esc(a.package)}</div>
          </div>
          <button type="button" class="micro-switch ${on ? 'on' : ''}" data-ac-pkg="${esc(a.package)}" role="switch" aria-checked="${on}"></button>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-ac-pkg]').forEach(btn => btn.addEventListener('click', async () => {
      const pkg = btn.dataset.acPkg;
      const next = new Set(Array.isArray(appControlStatus?.allowedPackages) ? appControlStatus.allowedPackages : []);
      if (next.has(pkg)) next.delete(pkg);
      else next.add(pkg);
      try {
        const res = await native('device.configure', { packages: [...next] });
        if (res && typeof res === 'object') appControlStatus = res;
        else appControlStatus = { ...appControlStatus, allowedPackages: [...next], armed: false };
        renderAppControl();
      } catch (err) {
        showToast(err?.message || '更新允许应用失败');
      }
    }));
  }

  async function refreshAppControlStatusOnly() {
    try {
      const st = await native('device.status');
      if (st && typeof st === 'object') {
        appControlStatus = st;
        updateAppControlBadges();
      }
    } catch {}
  }

  async function refreshNotificationBridge() {
    const titleEl = q('#s-nl-conn-title');
    const noticeEl = q('#s-nl-notice');
    const pillEl = q('#s-nl-pill');
    if (!titleEl && !pillEl) return;
    try {
      const st = await native('notification.status');
      const connected = !!st?.connected;
      const enabled = !!st?.enabled;
      if (titleEl) titleEl.textContent = connected ? '通知流服务已连接' : (enabled ? '已授权（等待系统绑定）' : '通知使用权未开启');
      if (noticeEl) {
        const extra = st?.latestOtp ? ` · 最近验证码：${st.latestOtp}` : (st?.bufferedCount ? ` · 已缓冲 ${st.bufferedCount} 条通知` : '');
        noticeEl.textContent = (st?.notice || '授权后可自动读取验证码与系统通知') + extra;
      }
      if (pillEl) {
        pillEl.textContent = connected ? '已连接' : (enabled ? '待绑定' : '未开启');
        pillEl.className = 's-ext-pill ' + (connected ? 'ok' : (enabled ? 'info' : 'muted'));
      }
    } catch {
      if (titleEl) titleEl.textContent = '通知流状态不可用';
    }
  }
  async function refreshAppControl() {
    renderAppControl();
    try {
      const res = await native('device.apps');
      appControlLoaded = true;
      if (res?.status) appControlStatus = res.status;
      appControlApps = Array.isArray(res?.apps) ? res.apps : [];
      if (appControlStatus?.armed) appControlConsent = true;
      renderAppControl();
      void refreshNotificationBridge();
    } catch (err) {
      appControlLoaded = true;
      appControlStatus = { ...appControlStatus, notice: err?.message || '仅在 Android 真机上可用' };
      renderAppControl();
    }
  }

  async function refreshExtensions() {
    const mcpBox = q('#s-mcp-list');
    const plugBox = q('#s-plugin-list');
    const mcpCnt = q('#s-mcp-count');
    const plgCnt = q('#s-plugin-count');
    const homeExtVal = q('#s-home-ext-val');
    syncCreatorMode();
    try {
      const snap = await extensions.load();
      const servers = snap.servers || [];
      const plugins = snap.plugins || [];
      const statusMap = new Map((snap.status || []).map(st => [st.id, st]));
      const mcpEnabled = servers.filter(s => s.enabled).length;
      const plgEnabled = plugins.filter(p => p.enabled).length;
      const totalExt = servers.length + plugins.length;
      if (homeExtVal) homeExtVal.textContent = totalExt > 0 ? `${mcpEnabled + plgEnabled}/${totalExt} 启用` : '';
      if (mcpCnt) mcpCnt.textContent = servers.length ? `${mcpEnabled}/${servers.length} 已启用` : '暂无';
      if (plgCnt) plgCnt.textContent = plugins.length ? `${plgEnabled}/${plugins.length} 已主动加载` : '暂无';

      if (mcpBox) {
        mcpBox.innerHTML = servers.length ? servers.map(s => {
          const st = statusMap.get(s.id);
          const isStdio = s.type === 'stdio' || (!s.url && !!s.command);
          const transportLabel = isStdio ? 'STDIO' : 'HTTP';
          const statusLabel = !s.enabled ? '已停用' : st?.error ? '连接异常' : st ? `已连接${st.tools ? ' · ' + st.tools + ' 工具' : ''}` : '已启用';
          const statusCls = !s.enabled ? 'muted' : st?.error ? 'err' : 'ok';
          const detail = s.url || [s.command, ...(s.args || [])].filter(Boolean).join(' ') || 'MCP 服务';
          return `
            <div class="s-ext-card">
              <div class="s-ext-top">
                <div class="s-row-info">
                  <div class="s-ext-title-line">
                    <span class="s-row-title">${esc(s.name || s.id)}</span>
                    <span class="s-ext-tag">${transportLabel}</span>
                    <span class="s-ext-pill ${statusCls}">${esc(statusLabel)}</span>
                  </div>
                  <div class="s-row-sub s-ext-mono">${esc(detail)}</div>
                </div>
                <div class="s-row-actions">
                  <button type="button" class="micro-switch ${s.enabled ? 'on' : ''}" data-mcp-tog="${esc(s.id)}" data-enabled="${s.enabled ? '1' : '0'}" role="switch" aria-checked="${!!s.enabled}"></button>
                  <button type="button" class="s-pill danger" data-mcp-del="${esc(s.id)}">删</button>
                </div>
              </div>
              ${st?.error ? `<div class="s-ext-err">${esc(st.error)}</div>` : ''}
            </div>
          `;
        }).join('') : `<div class="s-empty">暂未添加 MCP 服务，可点击右上角「添加 MCP」或开启创造模式让 AI 编写</div>`;
        mcpBox.querySelectorAll('[data-mcp-tog]').forEach(b => b.addEventListener('click', async () => {
          try { await extensions.toggle(b.dataset.mcpTog, b.dataset.enabled !== '1'); await refreshExtensions(); }
          catch (err) { showToast(err.message); }
        }));
        mcpBox.querySelectorAll('[data-mcp-del]').forEach(b => b.addEventListener('click', async () => {
          try { await extensions.remove(b.dataset.mcpDel); showToast('已移除 MCP 服务'); await refreshExtensions(); }
          catch (err) { showToast(err.message); }
        }));
      }

      if (plugBox) {
        plugBox.innerHTML = plugins.length ? plugins.map(p => {
          const skills = p.skills || [];
          const firstSkill = skills[0];
          const pKey = `${p.id}::${firstSkill?.path || ''}`;
          const isPreview = previewOpenKey === pKey && !!firstSkill;
          const desc = p.description || firstSkill?.description || `${skills.length} 个技能`;
          return `
            <div class="s-ext-card">
              <div class="s-ext-top">
                <div class="s-row-info">
                  <div class="s-ext-title-line">
                    <span class="s-row-title">${esc(p.name || p.id)}</span>
                    <span class="s-ext-pill ${p.enabled ? 'ok' : 'muted'}">${p.enabled ? '已主动加载' : '已停用'}</span>
                  </div>
                  <div class="s-row-sub">${esc(desc)}</div>
                </div>
                <div class="s-row-actions">
                  ${firstSkill && p.enabled ? `<button type="button" class="s-pill" data-plg-preview="${esc(p.id)}" data-skill-path="${esc(firstSkill.path)}">${isPreview ? '收起' : '查看'}</button>` : ''}
                  <button type="button" class="micro-switch ${p.enabled ? 'on' : ''}" data-plg-tog="${esc(p.id)}" data-enabled="${p.enabled ? '1' : '0'}" role="switch" aria-checked="${!!p.enabled}"></button>
                  <button type="button" class="s-pill danger" data-plg-del="${esc(p.id)}">删</button>
                </div>
              </div>
              <pre class="s-skill-preview" data-preview-box="${esc(pKey)}" ${isPreview ? '' : 'hidden'}></pre>
            </div>
          `;
        }).join('') : `<div class="s-empty">暂未安装 Skill，可点击下方内置精选技能一键启用，或开启创造模式让 AI 生成</div>`;

        plugBox.querySelectorAll('[data-plg-preview]').forEach(b => b.addEventListener('click', async () => {
          const pid = b.dataset.plgPreview;
          const spath = b.dataset.skillPath;
          const key = `${pid}::${spath}`;
          if (previewOpenKey === key) {
            previewOpenKey = '';
            await refreshExtensions();
            return;
          }
          previewOpenKey = key;
          await refreshExtensions();
          const pre = plugBox.querySelector(`[data-preview-box="${CSS.escape(key)}"]`);
          if (pre) {
            pre.textContent = '加载中…';
            try {
              const text = await extensions.readSkill(pid, spath);
              pre.textContent = text || '（空技能内容）';
            } catch (err) {
              pre.textContent = '读取失败：' + (err?.message || '');
            }
          }
        }));
        if (previewOpenKey) {
          const [pid, spath] = previewOpenKey.split('::');
          const pre = plugBox.querySelector(`[data-preview-box="${CSS.escape(previewOpenKey)}"]`);
          if (pre && !pre.textContent) {
            void extensions.readSkill(pid, spath).then(t => { pre.textContent = t || '（空技能内容）'; }).catch(e => { pre.textContent = '读取失败：' + (e?.message || ''); });
          }
        }
        plugBox.querySelectorAll('[data-plg-tog]').forEach(b => b.addEventListener('click', async () => {
          try { await extensions.pluginToggle(b.dataset.plgTog, b.dataset.enabled !== '1'); await refreshExtensions(); }
          catch (err) { showToast(err.message); }
        }));
        plugBox.querySelectorAll('[data-plg-del]').forEach(b => b.addEventListener('click', async () => {
          try { await extensions.pluginRemove(b.dataset.plgDel); showToast('已删除技能'); await refreshExtensions(); }
          catch (err) { showToast(err.message); }
        }));
      }

      // Highlight already-installed builtin skills
      const installedBuiltins = new Set(plugins.map(p => p.builtin).filter(Boolean));
      qa('#s-builtin-skills [data-builtin-skill]').forEach(chip => {
        chip.classList.toggle('is-installed', installedBuiltins.has(chip.dataset.builtinSkill));
      });
    } catch {
      if (mcpBox) mcpBox.innerHTML = `<div class="s-empty">扩展服务将在真机连接后加载</div>`;
      if (plugBox) plugBox.innerHTML = `<div class="s-empty">技能库将在真机连接后加载</div>`;
    }
  }

  function syncAutoPip() {
    const sw = q('#s-autopip-sw');
    if (sw) {
      sw.classList.toggle('on', autoPipOn);
      sw.setAttribute('aria-checked', String(autoPipOn));
    }
  }

  function renderSearchConfig() {
    const cfg = providers.getSearchConfig?.() || { provider: 'deepseek', apiKey: '', endpoint: '' };
    const sel = q('#s-search-provider');
    const keyEl = q('#s-search-key');
    const epWrap = q('#s-search-ep-wrap');
    const epEl = q('#s-search-ep');
    if (sel) sel.value = cfg.provider || 'deepseek';
    if (keyEl) keyEl.value = cfg.apiKey || '';
    if (epEl) epEl.value = cfg.endpoint || '';
    if (epWrap) epWrap.hidden = (cfg.provider !== 'custom' && cfg.provider !== 'deepseek');
    const hv = q('#s-home-search-val');
    if (hv) hv.textContent = providers.searchProviderLabel?.() || 'DeepSeek';
  }

  function renderMemory() {
    const snap = memory?.snapshot?.() || { agentProfile: '', memories: [], max: 100 };
    const profEl = q('#s-agent-profile');
    if (profEl && document.activeElement !== profEl) profEl.value = snap.agentProfile || '';
    const cntEl = q('#s-mem-count');
    if (cntEl) cntEl.textContent = `${snap.memories.length}/${snap.max || 100}`;
    const hv = q('#s-home-mem-val');
    if (hv) hv.textContent = `${snap.memories.length}/${snap.max || 100}`;
    const listEl = q('#s-mem-list');
    if (!listEl) return;
    listEl.innerHTML = snap.memories.length ? snap.memories.map(m => {
      const d = new Date(m.createdAt || Date.now());
      const ds = `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
      return `
        <div class="s-ext-card s-mem-card">
          <div class="s-mem-body">
            <div class="s-mem-text">${esc(m.text)}</div>
            <button type="button" class="s-mem-del" data-mem-del="${esc(m.id)}" aria-label="删除记忆">${svgIcon('trash', 'ic sm')}</button>
          </div>
          <div class="s-mem-date">${esc(ds)}</div>
        </div>
      `;
    }).join('') : `<div class="s-empty">暂无保存的记忆，对话中 AI 会自动沉淀或由你手动添加</div>`;
    listEl.querySelectorAll('[data-mem-del]').forEach(btn => btn.addEventListener('click', () => {
      memory?.remove?.(btn.dataset.memDel);
      renderMemory();
      showToast('已删除记忆');
    }));
  }

  async function refreshLsp() {
    const listEl = q('#s-lsp-list');
    const sumEl = q('#s-lsp-summary');
    const wsVal = q('#s-ws-lsp-val');
    const titleEl = q('#s-lsp-title');
    const noticeEl = q('#s-lsp-notice');
    const pillEl = q('#s-lsp-pill');
    if (!listEl) return;
    try {
      const res = await native('lsposed.status');
      const modules = Array.isArray(res?.modules) ? res.modules : [];
      const count = Number(res?.moduleCount ?? modules.length) || 0;
      const modeLabel = res.lsposedInstalled
        ? `LSPosed ${res.lsposedVersion || ''}`.trim()
        : res.lspatchInstalled
        ? `LSPatch ${res.lspatchVersion || ''}`.trim()
        : res.daemonHint
        ? 'LSPosed 运行中'
        : '未检测到框架';
      if (titleEl) titleEl.textContent = modeLabel;
      if (noticeEl) noticeEl.textContent = res.notice || '';
      if (pillEl) {
        pillEl.textContent = res.lsposedInstalled ? 'LSPosed' : (res.lspatchInstalled ? 'LSPatch' : (res.daemonHint ? '已激活' : '未安装'));
        pillEl.className = 's-ext-pill ' + (res.ready ? 'ok' : 'muted');
      }
      if (sumEl) sumEl.textContent = `${count} 个模块`;
      if (wsVal) wsVal.textContent = res.ready ? `${count} 模块` : '未安装';
      if (!modules.length) {
        listEl.innerHTML = `<div class="s-empty">未扫描到已安装的 Xposed / LSPosed 模块</div>`;
      } else {
        listEl.innerHTML = modules.map(m => `
          <div class="s-ext-card">
            <div class="s-ext-top">
              <div class="s-row-info">
                <div class="s-ext-title-line">
                  <span class="s-row-title">${esc(m.name)}</span>
                  <span class="s-ext-pill ok">${esc(m.version || '模块')}</span>
                </div>
                <div class="s-row-sub s-ext-mono">${esc(m.packageName)}${m.minVersion ? ` · API ${esc(m.minVersion)}+` : ''}</div>
                ${m.description ? `<div class="s-row-sub">${esc(m.description)}</div>` : ''}
              </div>
            </div>
          </div>
        `).join('');
      }
    } catch {
      if (titleEl) titleEl.textContent = '仅在 Android 真机可用';
      listEl.innerHTML = `<div class="s-empty">LSPosed / LSPatch 与模块列表将在真机环境中自动扫描</div>`;
    }
  }

  async function refreshShizuku() {
    const tEl = q('#s-shizuku-title');
    const nEl = q('#s-shizuku-notice');
    const pEl = q('#s-shizuku-pill');
    const authBtn = q('#s-shizuku-auth');
    const sw = q('#s-shizuku-sw');
    const sysVal = q('#s-sys-shizuku-val');
    if (sw) { sw.classList.toggle('on', shizukuEnabled); sw.setAttribute('aria-checked', String(shizukuEnabled)); }
    try {
      const st = await native('shizuku.status');
      const titleText = st.granted
        ? `Shizuku 已授权${st.uidLabel ? ' · ' + st.uidLabel : ''}`
        : st.binderAlive
        ? 'Shizuku 服务已连接（待授权）'
        : st.ready
        ? 'Shizuku 备用 rish 已就绪'
        : st.installed
        ? '已安装 Shizuku（未连接服务）'
        : '未检测到 Shizuku';
      const pillText = st.granted ? '原生授权' : (st.binderAlive ? '待授权' : (st.ready ? 'rish 就绪' : (st.installed ? '未连接' : '未安装')));
      if (tEl) tEl.textContent = titleText;
      if (nEl) nEl.textContent = st.notice || '';
      if (pEl) {
        pEl.textContent = pillText;
        pEl.className = 's-ext-pill ' + (st.granted || st.ready ? 'ok' : (st.binderAlive ? 'info' : 'muted'));
      }
      if (authBtn) {
        authBtn.textContent = st.granted ? '已获 Shizuku 授权' : '申请 Shizuku 授权';
      }
      if (sysVal) sysVal.textContent = pillText;
    } catch {
      if (tEl) tEl.textContent = '仅在 Android 真机可用';
    }
  }

  async function refreshEnv() {
    const el = q('#s-env-status');
    const hv = q('#s-home-env-val');
    try {
      const st = await native('runtime.status');
      envStatusText = st.detail || (st.installed ? '本机直连环境已就绪' : '本机直连模式可用');
      if (el) el.textContent = envStatusText;
      if (hv) hv.textContent = st.installed ? '已就绪' : '';
    } catch {
      if (el) el.textContent = '本机直连模式可用';
    }
  }

  async function refreshProcesses() {
    const box = q('#s-proc-list');
    const sub = q('#s-proc-sub');
    if (!box) return;
    try {
      const res = await native('process.list', { project: getProject() });
      processes = Array.isArray(res?.processes) ? res.processes : (Array.isArray(res) ? res : []);
      if (sub) sub.textContent = processes.length ? `${processes.length} 个后台常驻进程` : '无运行中的后台进程';
      box.innerHTML = processes.length ? processes.map(p => `
        <div class="s-row">
          <div class="s-row-info">
            <div class="s-row-title">${esc(p.name || p.command || p.id)}</div>
            <div class="s-row-sub">${esc(p.status || 'running')}</div>
          </div>
          <button type="button" class="s-pill danger" data-proc-stop="${esc(p.id)}">停止</button>
        </div>
      `).join('') : `<div class="s-empty">暂无后台进程</div>`;
      box.querySelectorAll('[data-proc-stop]').forEach(b => b.addEventListener('click', async () => {
        try { await native('process.stop', { id: b.dataset.procStop, project: getProject() }); showToast('已停止进程'); await refreshProcesses(); }
        catch (err) { showToast(err.message); }
      }));
    } catch {
      box.innerHTML = '';
    }
  }

  async function refreshChanges() {
    const box = q('#s-chg-list');
    const sub = q('#s-chg-sub');
    if (!box) return;
    try {
      const res = await native('file.change', { project: getProject() });
      fileChanges = Array.isArray(res?.changes) ? res.changes : (Array.isArray(res) ? res : []);
      if (sub) sub.textContent = fileChanges.length ? `${fileChanges.length} 项文件变更` : '暂无文件修改记录';
      box.innerHTML = fileChanges.length ? fileChanges.slice(0, 20).map(c => `
        <div class="s-row">
          <div class="s-row-info">
            <div class="s-row-title">${esc(c.path || c.file || '未命名文件')}</div>
            <div class="s-row-sub">${esc(c.kind || c.action || '已修改')}</div>
          </div>
          ${c.id ? `<button type="button" class="s-pill" data-chg-rev="${esc(c.id)}">还原</button>` : ''}
        </div>
      `).join('') : `<div class="s-empty">暂无修改记录</div>`;
      box.querySelectorAll('[data-chg-rev]').forEach(b => b.addEventListener('click', async () => {
        try { await native('file.revert', { id: b.dataset.chgRev, project: getProject() }); showToast('已还原文件'); await refreshChanges(); }
        catch (err) { showToast(err.message); }
      }));
    } catch {
      box.innerHTML = '';
    }
  }

  // Event bindings
  q('#s-ds-login').addEventListener('click', () => openSurface('browser'));
  q('#s-ds-check').addEventListener('click', () => { uiAction('inspect'); showToast('正在检测 DeepSeek 登录状态…'); });
  q('#s-fast-select')?.addEventListener('change', (e) => {
    const val = e.target.value || '';
    providers.setRoleId?.('fast', val);
    toast(val ? '已设置快速/压缩模型' : '快速模型已恢复跟随当前');
  });
  q('#s-vision-select')?.addEventListener('change', (e) => {
    const val = e.target.value || '';
    providers.setRoleId?.('vision', val);
    toast(val ? '已设置视觉/控屏模型' : '视觉模型已恢复跟随当前');
  });
  q('#s-fallback-select')?.addEventListener('change', (e) => {
    const val = e.target.value || '';
    providers.setFallbackId?.(val);
    toast(val ? '已设置容灾备用模型' : '已关闭自动容灾切换');
  });
    q('#s-use-web').addEventListener('click', () => { providers.select(''); renderProviders(); showToast('已切回 DeepSeek 网页通道'); });
  q('#s-acct-login').addEventListener('click', async () => {
    try {
      const res = await native('account.begin');
      if (res?.url) uiAction('account-auth', { url: res.url });
      else uiAction('account-auth');
      showToast('已发起 ChatGPT 授权');
    } catch (err) { showToast(err.message || '请检查网络连接'); }
  });
  q('#s-acct-usage').addEventListener('click', () => uiAction('account-usage'));

  qa('#s-presets .s-chip').forEach(chip => chip.addEventListener('click', () => {
    const p = PRESETS[Number(chip.dataset.preset)];
    if (!p) return;
    q('#s-api-name').value = p.name;
    q('#s-api-endpoint').value = p.endpoint;
    q('#s-api-model').value = p.model;
    const sw = q('#s-api-reasoning');
    sw.classList.toggle('on', p.reasoning);
    sw.setAttribute('aria-checked', String(p.reasoning));
    showToast(`已填入 ${p.label} 预设`);
  }));

  q('#s-api-reasoning').addEventListener('click', e => {
    const sw = e.currentTarget;
    const next = !sw.classList.contains('on');
    sw.classList.toggle('on', next);
    sw.setAttribute('aria-checked', String(next));
  });

  q('#s-fetch-models').addEventListener('click', async () => {
    const endpoint = q('#s-api-endpoint').value.trim();
    const key = q('#s-api-key').value.trim();
    if (!endpoint) { showToast('请先填写接口地址'); return; }
    showToast('正在获取模型列表…');
    try {
      const res = await providers.models({ endpoint, key });
      const list = Array.isArray(res?.models) ? res.models : (Array.isArray(res) ? res : []);
      fetchedModels = list.map(m => typeof m === 'string' ? m : (m.id || m.name)).filter(Boolean);
      const box = q('#s-fetched-models');
      if (!fetchedModels.length) { showToast('未拉取到模型，请手动填写'); return; }
      box.style.display = 'flex';
      box.innerHTML = fetchedModels.slice(0, 24).map(m => `<button type="button" class="s-chip" data-pick-m="${esc(m)}">${esc(m)}</button>`).join('');
      box.querySelectorAll('[data-pick-m]').forEach(b => b.addEventListener('click', () => {
        q('#s-api-model').value = b.dataset.pickM;
        showToast(`已选择 ${b.dataset.pickM}`);
      }));
      showToast(`获取到 ${fetchedModels.length} 个模型`);
    } catch (err) {
      showToast('获取失败：' + (err.message || '请检查地址与 Key'));
    }
  });

  q('#s-api-save').addEventListener('click', () => {
    const name = q('#s-api-name').value.trim() || '自定义 API';
    const endpoint = q('#s-api-endpoint').value.trim();
    const model = q('#s-api-model').value.trim();
    const key = q('#s-api-key').value.trim();
    const reasoning = q('#s-api-reasoning').classList.contains('on');
    if (!endpoint || !model) { showToast('请填写接口地址与模型 ID'); return; }
    try {
      const p = providers.upsert({ name, endpoint, model, key, reasoning, vision: reasoning });
      providers.select(p.id);
      renderProviders();
      showToast(`已启用 ${p.name}`);
    } catch (err) { showToast(err.message); }
  });

  q('#s-open-context')?.addEventListener('click', () => openContext?.());
  qa('#s-search-policy button').forEach(b => b.addEventListener('click', () => {
    searchPolicy = b.dataset.val;
    qa('#s-search-policy button').forEach(x => x.classList.toggle('active', x === b));
    uiAction('search-policy', { enabled: searchPolicy === 'on' });
    const cv = q('#s-home-chat-val');
    if (cv) cv.textContent = searchPolicy === 'on' ? '联网开' : '联网关';
    showToast(`搜索策略已设为：${b.textContent}`);
  }));
  qa('#s-agent-policy button').forEach(b => b.addEventListener('click', () => {
    agentPolicy = b.dataset.val;
    qa('#s-agent-policy button').forEach(x => x.classList.toggle('active', x === b));
    uiAction('agent-policy', { enabled: agentPolicy === 'strict' });
    showToast(`Agent 协议已设为：${b.textContent}模式`);
  }));

  q('#s-gw-toggle').addEventListener('click', e => {
    const on = e.currentTarget.classList.contains('on');
    uiAction(on ? 'stop' : 'start');
    showToast(on ? '正在停止本机接口…' : '正在启动本机接口…');
  });
  q('#s-gw-inspect').addEventListener('click', () => { uiAction('inspect'); showToast('正在自检…'); });
  q('#s-gw-test').addEventListener('click', () => { uiAction('test'); showToast('正在执行接口自测…'); });
  qa('[data-copy-field]').forEach(b => b.addEventListener('click', () => {
    uiAction('copy', { field: b.dataset.copyField });
    showToast('已复制到剪贴板');
  }));

  q('#s-creator-sw')?.addEventListener('click', () => {
    const next = !getCreatorMode();
    setCreatorMode(next);
    syncCreatorMode();
    showToast(next ? '已开启创造模式：AI 可直接制作 MCP 插件与 Skill' : '已关闭创造模式');
  });
  q('#s-open-computer').addEventListener('click', () => openSurface('computer'));
  q('#s-open-browser').addEventListener('click', () => openSurface('browser'));
  q('#s-mcp-add-toggle')?.addEventListener('click', () => {
    const box = q('#s-mcp-add-box');
    if (box) { box.hidden = !box.hidden; if (!box.hidden) q('#s-mcp-input')?.focus(); }
  });
  q('#s-skill-add-toggle')?.addEventListener('click', () => {
    const box = q('#s-skill-add-box');
    const imp = q('#s-skill-import-box');
    if (imp) imp.hidden = true;
    if (box) { box.hidden = !box.hidden; if (!box.hidden) q('#s-skill-name')?.focus(); }
  });
  q('#s-skill-cancel')?.addEventListener('click', () => { const box = q('#s-skill-add-box'); if (box) box.hidden = true; });
  q('#s-skill-import-toggle')?.addEventListener('click', () => {
    const box = q('#s-skill-import-box');
    const add = q('#s-skill-add-box');
    if (add) add.hidden = true;
    if (box) box.hidden = !box.hidden;
  });
  q('#s-mcp-add').addEventListener('click', async () => {
    const raw = q('#s-mcp-input').value.trim();
    if (!raw) { showToast('请先输入 MCP 链接或启动命令'); return; }
    try {
      const parsed = parseMcpInput(raw);
      await extensions.save({ ...parsed, enabled: true });
      q('#s-mcp-input').value = '';
      const box = q('#s-mcp-add-box');
      if (box) box.hidden = true;
      showToast('已添加并启用 MCP 服务');
      await refreshExtensions();
    } catch (err) { showToast(err.message || 'MCP 配置格式无效'); }
  });
  q('#s-plugin-zip').addEventListener('click', () => uiAction('import-plugin'));
  q('#s-plugin-url-btn').addEventListener('click', async () => {
    const url = q('#s-plugin-url').value.trim();
    if (!url) { showToast('请输入 GitHub 或插件链接'); return; }
    try {
      await extensions.pluginFromUrl(url);
      q('#s-plugin-url').value = '';
      const box = q('#s-skill-import-box');
      if (box) box.hidden = true;
      showToast('已导入远程插件');
      await refreshExtensions();
    } catch (err) { showToast(err.message); }
  });
  q('#s-skill-save').addEventListener('click', async () => {
    const name = q('#s-skill-name').value.trim();
    const body = q('#s-skill-body').value.trim();
    if (!name || !body) { showToast('请填写技能名称和内容'); return; }
    try {
      await extensions.pluginFromText(name, body, true);
      q('#s-skill-name').value = '';
      q('#s-skill-body').value = '';
      const box = q('#s-skill-add-box');
      if (box) box.hidden = true;
      showToast('已保存并启用技能，对话将主动加载');
      await refreshExtensions();
    } catch (err) { showToast(err.message); }
  });
  qa('#s-builtin-skills [data-builtin-skill]').forEach(btn => btn.addEventListener('click', async () => {
    try {
      await extensions.builtinSkill(btn.dataset.builtinSkill);
      showToast(`已启用内置技能：${btn.textContent}`);
      await refreshExtensions();
    } catch (err) { showToast(err?.message || '启用失败'); }
  }));

  // App Control (Accessibility) bindings
  q('#s-ac-open-sys')?.addEventListener('click', () => uiAction('accessibility-settings'));
  q('#s-nl-open-sys')?.addEventListener('click', () => uiAction('notification-listener-settings'));
  q('#s-nl-refresh')?.addEventListener('click', () => { void refreshNotificationBridge(); showToast('已刷新通知流状态'); });
  q('#s-ac-refresh')?.addEventListener('click', () => { void refreshAppControl(); showToast('已刷新无障碍状态'); });
  q('#s-ac-consent')?.addEventListener('click', () => {
    appControlConsent = !appControlConsent;
    renderAppControl();
  });
  q('#s-ac-arm-btn')?.addEventListener('click', async () => {
    try {
      if (appControlStatus?.armed) {
        const res = await native('device.pause');
        if (res && typeof res === 'object') appControlStatus = res;
        else appControlStatus = { ...appControlStatus, armed: false };
        showToast('已暂停 App 操控');
      } else {
        const res = await native('device.arm');
        if (res && typeof res === 'object') appControlStatus = res;
        else appControlStatus = { ...appControlStatus, armed: true };
        showToast('已启用本次 App 操控');
      }
      renderAppControl();
    } catch (err) { showToast(err?.message || '操作失败'); }
  });
  q('#s-ac-search')?.addEventListener('input', e => {
    appControlQuery = e.currentTarget.value || '';
    renderAppControl();
  });
  q('#s-skill-reload')?.addEventListener('click', async () => {
    try {
      extensions.invalidate?.();
      await extensions.load();
      await refreshExtensions();
      showToast('已手动重载所有 Skill 与扩展');
    } catch (err) { showToast(err?.message || '重载失败'); }
  });
  q('#s-autopip-sw')?.addEventListener('click', () => {
    autoPipOn = !autoPipOn;
    try { localStorage.setItem('inkvoy-auto-pip', autoPipOn ? '1' : '0'); } catch {}
    syncAutoPip();
    uiAction('auto-pip', { enabled: autoPipOn });
    showToast(autoPipOn ? '已开启切出自动小窗' : '已关闭自动小窗');
  });
  q('#s-enter-pip-now')?.addEventListener('click', () => uiAction('enter-pip'));

  // Search API config bindings
  q('#s-search-provider')?.addEventListener('change', e => {
    const val = e.currentTarget.value;
    const epWrap = q('#s-search-ep-wrap');
    if (epWrap) epWrap.hidden = (val !== 'custom' && val !== 'deepseek');
  });
  q('#s-search-save')?.addEventListener('click', () => {
    const provider = q('#s-search-provider')?.value || 'deepseek';
    const apiKey = q('#s-search-key')?.value.trim() || '';
    const endpoint = q('#s-search-ep')?.value.trim() || '';
    providers.setSearchConfig?.({ provider, apiKey, endpoint });
    renderSearchConfig();
    showToast('已保存联网搜索 API 配置');
  });
  q('#s-search-test')?.addEventListener('click', async () => {
    const provider = q('#s-search-provider')?.value || 'deepseek';
    const apiKey = q('#s-search-key')?.value.trim() || '';
    const endpoint = q('#s-search-ep')?.value.trim() || '';
    showToast('正在测试搜索接口…');
    try {
      const res = await providers.search('test-' + Date.now(), 'Inkvoy Android', '', { provider, apiKey, endpoint });
      if (res && Array.isArray(res.results)) showToast(`测试成功：返回 ${res.results.length} 条结果`);
      else showToast('请先填写有效的搜索 API 密钥');
    } catch (err) { showToast('测试失败：' + (err?.message || '请检查密钥或网络')); }
  });

  // Memory bindings
  q('#s-profile-save')?.addEventListener('click', () => {
    memory?.setAgentProfile?.(q('#s-agent-profile')?.value || '');
    showToast('已保存 Agent 指令');
  });
  q('#s-profile-reset')?.addEventListener('click', () => {
    memory?.resetAgentProfile?.();
    renderMemory();
    showToast('已重置为默认模板');
  });
  q('#s-mem-add')?.addEventListener('click', () => {
    const inp = q('#s-mem-input');
    const text = inp?.value.trim() || '';
    if (!text) { showToast('请输入记忆内容'); return; }
    try {
      memory?.add?.(text);
      inp.value = '';
      renderMemory();
      showToast('已添加记忆');
    } catch (err) { showToast(err?.message || '添加失败'); }
  });

  // LSP & Shizuku bindings
  q('#s-lsp-open')?.addEventListener('click', () => uiAction('open-lsposed'));
  q('#s-lsp-patch')?.addEventListener('click', () => uiAction('open-lspatch'));
  q('#s-lsp-refresh')?.addEventListener('click', () => { void refreshLsp(); showToast('正在重新扫描 LSPosed 框架…'); });
  q('#s-shizuku-auth')?.addEventListener('click', async () => {
    try {
      const res = await native('shizuku.request');
      showToast(res?.message || '已发起 Shizuku 授权');
      setTimeout(() => { void refreshShizuku(); }, 1200);
      setTimeout(() => { void refreshShizuku(); }, 3000);
    } catch (e) {
      showToast('申请授权失败：' + (e?.message || '请确认 Shizuku 正在运行'));
    }
  });
  q('#s-shizuku-open')?.addEventListener('click', () => uiAction('open-shizuku'));
  q('#s-shizuku-refresh')?.addEventListener('click', () => { void refreshShizuku(); showToast('已刷新 Shizuku 状态'); });
  q('#s-shizuku-sw')?.addEventListener('click', () => {
    shizukuEnabled = !shizukuEnabled;
    try { localStorage.setItem('inkvoy-shizuku-enabled', shizukuEnabled ? '1' : '0'); } catch {}
    void refreshShizuku();
    showToast(shizukuEnabled ? '已启用 Shizuku Shell 增强' : '已关闭 Shizuku 增强');
  });

  q('#s-ac-clear')?.addEventListener('click', async () => {
    try {
      const res = await native('device.configure', { packages: [] });
      if (res && typeof res === 'object') appControlStatus = res;
      else appControlStatus = { ...appControlStatus, allowedPackages: [], armed: false };
      renderAppControl();
      showToast('已清空允许列表');
    } catch (err) { showToast(err?.message || '清空失败'); }
  });

  q('#s-env-refresh').addEventListener('click', () => void refreshEnv());
  q('#s-env-test').addEventListener('click', async () => {
    try { const r = await native('runtime.test'); showToast(r.ok ? '本机环境测试通过' : (r.error || '测试未通过')); }
    catch (err) { showToast(err.message); }
  });
  q('#s-env-packages').addEventListener('click', () => uiAction('runtime-packages'));
  q('#s-env-import').addEventListener('click', () => uiAction('runtime-import'));
  q('#s-env-download').addEventListener('click', () => uiAction('runtime-download'));
  q('#s-proc-refresh').addEventListener('click', () => void refreshProcesses());
  q('#s-chg-refresh').addEventListener('click', () => void refreshChanges());

  qa('#s-theme-seg button').forEach(b => b.addEventListener('click', () => {
    setTheme(b.dataset.val);
    syncThemeSeg();
  }));
  qa('#s-scale-seg button').forEach(b => b.addEventListener('click', () => {
    uiScale = b.dataset.val;
    qa('#s-scale-seg button').forEach(x => x.classList.toggle('active', x === b));
    uiAction('ui-scale', { value: Number(uiScale) });
    document.documentElement.style.fontSize = `${Number(uiScale)}%`;
    showToast(`显示比例已设为：${b.textContent}`);
  }));
  qa('#s-orient-seg button').forEach(b => b.addEventListener('click', () => {
    orientation = b.dataset.val;
    qa('#s-orient-seg button').forEach(x => x.classList.toggle('active', x === b));
    uiAction('orientation', { mode: orientation });
    showToast(`屏幕方向已设为：${b.textContent}`);
  }));
  q('#s-fullscreen-sw').addEventListener('click', e => {
    fullscreenOn = !fullscreenOn;
    e.currentTarget.classList.toggle('on', fullscreenOn);
    e.currentTarget.setAttribute('aria-checked', String(fullscreenOn));
    uiAction('fullscreen', { enabled: fullscreenOn });
  });
  qa('[data-perm]').forEach(b => b.addEventListener('click', () => uiAction(b.dataset.perm)));
  q('#s-export-chat').addEventListener('click', () => {
    const id = getSessionId?.();
    if (id) uiAction('export-chat', { id });
    else showToast('当前没有可导出的会话');
  });
  q('#s-import-chat')?.addEventListener('click', () => {
    uiAction('import-chat');
  });
  q('#s-reset-conv').addEventListener('click', () => { uiAction('reset-conversations'); showToast('已重置网页会话关联'); });

  renderProviders();
  renderBridge();
  syncThemeSeg();
  renderSearchConfig();
  renderMemory();
  syncAutoPip();


  // === Official Website Hub & Announcements ===
  function renderHubView(data) {
    const urlInput = q('#s-hub-url');
    if (urlInput && !urlInput.value) urlInput.value = getHubUrl();
    const statusPill = q('#s-hub-status');
    const verTitle = q('#s-hub-ver-title');
    const verSub = q('#s-hub-ver-sub');
    const verPill = q('#s-hub-ver-pill');
    const homeVal = q('#s-home-hub-val');
    const listEl = q('#s-hub-ann-list');
    if (statusPill) {
      if (!data) { statusPill.textContent = '未同步'; statusPill.className = 's-ext-pill muted'; }
      else if (data.ok) { statusPill.textContent = '已联动'; statusPill.className = 's-ext-pill ok'; }
      else { statusPill.textContent = '连接失败'; statusPill.className = 's-ext-pill warn'; }
    }
    const lv = data && data.latestVersion;
    if (verTitle && verSub && verPill) {
      if (lv && lv.version) {
        if (data.hasUpdate) {
          verTitle.textContent = `发现新版本 v${lv.version}（当前 v${CURRENT_APP_VERSION}）`;
          verSub.textContent = lv.notes || (lv.changelog || []).slice(0, 2).join(' · ') || '点击下方直接下载新版 APK';
          verPill.textContent = `新版 v${lv.version}`;
          verPill.className = 's-ext-pill ok';
          if (homeVal) homeVal.textContent = `有新版 v${lv.version}`;
        } else {
          verTitle.textContent = `已是最新版本 v${CURRENT_APP_VERSION}`;
          verSub.textContent = lv.releasedAt ? `官网最新构建日期：${lv.releasedAt}` : '当前客户端与官网最新版本一致';
          verPill.textContent = '最新';
          verPill.className = 's-ext-pill ok';
          if (homeVal) homeVal.textContent = `v${CURRENT_APP_VERSION}`;
        }
      } else {
        verTitle.textContent = `当前版本 v${CURRENT_APP_VERSION}`;
        verSub.textContent = (data && data.error) ? `同步失败：${data.error}` : '点击“保存并同步”拉取官网最新版本与公告';
        verPill.textContent = `v${CURRENT_APP_VERSION}`;
        verPill.className = 's-ext-pill muted';
      }
    }
    if (listEl) {
      const anns = (data && Array.isArray(data.announcements)) ? data.announcements : [];
      if (!anns.length) {
        listEl.innerHTML = `<div class="s-empty-hint">${data && !data.ok ? '暂未连接到官网，请检查服务器地址或网络' : '暂无官网公告'}</div>`;
      } else {
        listEl.innerHTML = anns.map(a => {
          const lines = String(a.content || '').split(/\n+/).map(x => x.trim()).filter(Boolean);
          const body = lines.length > 1
            ? `<ul class="s-ann-bullets">${lines.map(ln => `<li>${esc(ln.replace(/^\d+[\.、]\s*/, ''))}</li>`).join('')}</ul>`
            : `<p class="s-ann-para">${esc(a.content || '')}</p>`;
          return `
            <article class="s-hub-ann-card">
              <div class="s-hub-ann-top">
                <span class="s-hub-ann-tag ${a.pinned ? 'is-pin' : ''}">${esc(a.tag || '公告')}</span>
                <span class="s-hub-ann-date">${esc(a.date || '')}</span>
              </div>
              <h4 class="s-hub-ann-title">${esc(a.title || '未命名公告')}</h4>
              <div class="s-hub-ann-body">${body}</div>
            </article>`;
        }).join('');
      }
    }
  }

  q('#s-hub-sync')?.addEventListener('click', async () => {
    const raw = q('#s-hub-url')?.value || '';
    setHubUrl(raw);
    const pill = q('#s-hub-status');
    if (pill) { pill.textContent = '同步中…'; pill.className = 's-ext-pill muted'; }
    const res = window.inkvoyHubSync ? await window.inkvoyHubSync({ url: raw }) : null;
    renderHubView(res);
    toast(res && res.ok ? '已从官网同步公告与版本信息' : `同步失败：${res?.error || '无法连接'}`);
  });
  q('#s-hub-open-site')?.addEventListener('click', () => {
    const u = setHubUrl(q('#s-hub-url')?.value || getHubUrl());
    uiAction('open-url', { url: u });
  });
  q('#s-hub-download-apk')?.addEventListener('click', () => {
    const cached = getCachedHubData();
    const apkUrl = cached?.latestVersion?.apkUrl || `${getHubUrl()}/downloads/inkvoy-latest.apk`;
    uiAction('open-url', { url: apkUrl });
  });
  q('#s-hub-restore-ann')?.addEventListener('click', () => {
    clearDismissedAnnouncements();
    if (window.inkvoyHubSync) void window.inkvoyHubSync();
    toast('已恢复所有公告提示');
  });
  window.addEventListener('inkvoy-hub-updated', (e) => renderHubView(e.detail));

  // === v1.2.2 Preferences Sync (Toast Style, Approval Mode, Presets, Custom Prompt, INKVOY.md) ===
  function renderV122Prefs() {
    const prefs = loadPrefs();
    qa('#s-toast-style-grid .s-toast-option').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.toastStyle === prefs.toastStyle);
    });
    qa('#s-approval-seg button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.val === prefs.commandApprovalMode);
    });
    const gSw = q('#s-guide-sw');
    if (gSw) {
      gSw.classList.toggle('on', !!prefs.autoLoadProjectGuide);
      gSw.setAttribute('aria-checked', String(!!prefs.autoLoadProjectGuide));
    }
    const dsSw = q('#s-data-saver-sw');
    if (dsSw) {
      const dsOn = prefs.dataSaver !== false;
      dsSw.classList.toggle('on', dsOn);
      dsSw.setAttribute('aria-checked', String(dsOn));
    }
    qa('#s-preset-grid .s-preset-chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === prefs.promptPreset);
    });
    const sysTa = q('#s-custom-sys-prompt');
    if (sysTa && document.activeElement !== sysTa) {
      sysTa.value = prefs.customPrompt || '';
    }
    const slBox = q('#s-slash-list');
    if (slBox) {
      const list = Array.isArray(prefs.customSlash) ? prefs.customSlash : [];
      if (!list.length) {
        slBox.innerHTML = '<div class="s-row-sub" style="padding:4px 0">暂无自定义指令，可在上方添加并在对话框输入 / 触发</div>';
      } else {
        slBox.innerHTML = list.map((it, idx) => (
          `<div class="s-slash-row">` +
          `<div class="s-slash-info"><strong>${esc(it.cmd)}</strong><span>${esc(it.label || '')}</span><small>${esc((it.prompt || '').slice(0, 80))}</small></div>` +
          `<button type="button" class="s-pill" data-del-slash="${idx}">删除</button>` +
          `</div>`
        )).join('');
      }
    }
  }
  q('#s-toast-style-grid')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.s-toast-option[data-toast-style]');
    if (!btn) return;
    const style = btn.dataset.toastStyle;
    savePrefs({ toastStyle: style });
    renderV122Prefs();

    const label = btn.querySelector('.s-toast-opt-title')?.textContent || style;
    toast(`已切换 Toast 风格：${label}`, { style, type: 'success' });
  });
  q('#s-approval-seg')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-val]');
    if (!btn) return;
    const mode = btn.dataset.val;
    savePrefs({ commandApprovalMode: mode });
    renderV122Prefs();
    toast(mode === 'confirm' ? '已开启高危命令审核模式' : '已切换为免审核极速模式');
  });
  q('#s-guide-sw')?.addEventListener('click', () => {
    const next = !loadPrefs().autoLoadProjectGuide;
    savePrefs({ autoLoadProjectGuide: next });
    renderV122Prefs();
    toast(next ? '已开启项目 INKVOY.md 自动加载' : '已关闭项目 INKVOY.md 自动加载');
  });
  q('#s-data-saver-sw')?.addEventListener('click', () => {
    const cur = loadPrefs().dataSaver !== false;
    const next = !cur;
    savePrefs({ dataSaver: next });
    renderV122Prefs();
    toast(next ? '已开启省流量与省 Token 引擎' : '已关闭省流量引擎（将传输原始高清截屏与完整网页）');
  });
  q('#s-preset-grid')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.s-preset-chip[data-preset]');
    if (!btn) return;
    const preset = btn.dataset.preset;
    savePrefs({ promptPreset: preset });
    renderV122Prefs();
    const label = btn.querySelector('strong')?.textContent || preset;
    toast(`AI 模式已切换：${label}`);
  });
  q('#s-custom-sys-save')?.addEventListener('click', () => {
    const val = (q('#s-custom-sys-prompt')?.value || '').trim();
    savePrefs({ customPrompt: val });
    toast(val ? '全局附加系统提示词已保存' : '已清空全局附加提示词');
  });
  q('#s-custom-sys-clear')?.addEventListener('click', () => {
    if (q('#s-custom-sys-prompt')) q('#s-custom-sys-prompt').value = '';
    savePrefs({ customPrompt: '' });
    toast('已清空全局附加提示词');
  });
  q('#s-slash-add')?.addEventListener('click', () => {
    let cmd = (q('#s-slash-cmd')?.value || '').trim();
    const label = (q('#s-slash-label')?.value || '').trim();
    const prompt = (q('#s-slash-prompt')?.value || '').trim();
    if (!cmd || !prompt) { toast('请填写指令名和提示词内容'); return; }
    if (!cmd.startsWith('/')) cmd = '/' + cmd;
    cmd = cmd.replace(/\s+/g, '-').slice(0, 24);
    const prefs = loadPrefs();
    const next = [...(prefs.customSlash || []).filter((x) => x.cmd !== cmd), { cmd, label: label || cmd.slice(1), desc: prompt.slice(0, 28), prompt }];
    savePrefs({ customSlash: next });
    if (q('#s-slash-cmd')) q('#s-slash-cmd').value = '';
    if (q('#s-slash-label')) q('#s-slash-label').value = '';
    if (q('#s-slash-prompt')) q('#s-slash-prompt').value = '';
    renderV122Prefs();
    toast(`已添加自定义指令 ${cmd}`);
  });
  q('#s-slash-list')?.addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-del-slash]');
    if (!delBtn) return;
    const idx = Number(delBtn.dataset.delSlash);
    const prefs = loadPrefs();
    const next = (prefs.customSlash || []).filter((_, i) => i !== idx);
    savePrefs({ customSlash: next });
    renderV122Prefs();
    toast('已删除自定义指令');
  });
  window.addEventListener('inkvoy-prefs-changed', renderV122Prefs);
  renderV122Prefs();

  // === v1.2.2 SOCKS5 / HTTP Proxy & Split-Routing Controls ===
  let proxyState = { mode: 'system', host: '127.0.0.1', port: 0, username: '', password: '', aiDirect: true, browserProxy: true };
  function syncProxyUi(cfg) {
    if (cfg && typeof cfg === 'object') proxyState = { ...proxyState, ...cfg };
    qa('#s-proxy-mode-seg button').forEach((b) => b.classList.toggle('active', b.dataset.val === proxyState.mode));
    if (q('#s-proxy-host')) q('#s-proxy-host').value = proxyState.host || '127.0.0.1';
    if (q('#s-proxy-port')) q('#s-proxy-port').value = proxyState.port > 0 ? String(proxyState.port) : '';
    if (q('#s-proxy-user')) q('#s-proxy-user').value = proxyState.username || '';
    if (q('#s-proxy-pass')) q('#s-proxy-pass').value = proxyState.password || '';
    const authWrap = q('#s-proxy-auth-wrap');
    if (authWrap) authWrap.hidden = proxyState.mode !== 'socks5';
    const aiSw = q('#s-proxy-aidirect-sw');
    if (aiSw) { aiSw.classList.toggle('on', !!proxyState.aiDirect); aiSw.setAttribute('aria-checked', String(!!proxyState.aiDirect)); }
    const brSw = q('#s-proxy-browser-sw');
    if (brSw) { brSw.classList.toggle('on', !!proxyState.browserProxy); brSw.setAttribute('aria-checked', String(!!proxyState.browserProxy)); }
    const homeVal = q('#s-home-proxy-val');
    if (homeVal) {
      homeVal.textContent = proxyState.mode === 'socks5'
        ? `S5 :${proxyState.port || ''}`
        : proxyState.mode === 'http_proxy'
          ? `HTTP :${proxyState.port || ''}`
          : '直连';
    }
    const sub = q('#s-proxy-status-sub');
    if (sub) {
      if (proxyState.mode === 'system') sub.textContent = '当前为原生直连模式';
      else sub.textContent = `${proxyState.mode === 'socks5' ? 'SOCKS5' : 'HTTP'} ${proxyState.host}:${proxyState.port} · ${proxyState.aiDirect ? 'AI 直连' : '全局代理'}`;
    }
  }
  async function refreshProxyConfig() {
    try {
      const cfg = await native('network.status', {});
      syncProxyUi(cfg);
    } catch {}
  }
  q('#s-proxy-mode-seg')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-val]');
    if (!btn) return;
    proxyState.mode = btn.dataset.val;
    syncProxyUi(proxyState);
  });
  q('#s-proxy-aidirect-sw')?.addEventListener('click', () => {
    proxyState.aiDirect = !proxyState.aiDirect;
    syncProxyUi(proxyState);
  });
  q('#s-proxy-browser-sw')?.addEventListener('click', () => {
    proxyState.browserProxy = !proxyState.browserProxy;
    syncProxyUi(proxyState);
  });
  q('#s-proxy-save')?.addEventListener('click', async () => {
    const payload = {
      mode: proxyState.mode,
      host: (q('#s-proxy-host')?.value || '127.0.0.1').trim(),
      port: Number(q('#s-proxy-port')?.value || 0),
      username: (q('#s-proxy-user')?.value || '').trim(),
      password: q('#s-proxy-pass')?.value || '',
      aiDirect: !!proxyState.aiDirect,
      browserProxy: !!proxyState.browserProxy
    };
    try {
      const saved = await native('network.save', payload);
      syncProxyUi(saved);
      const msg = saved.mode === 'system'
        ? '已恢复原生直连'
        : `代理已保存并生效（${saved.webViewProxyApplied ? 'Chromium 原生代理已接管' : '拦截代理模式'} · ${saved.aiDirect ? 'AI 直连' : '全局代理'}）`;
      if (q('#s-proxy-diag')) q('#s-proxy-diag').textContent = msg;
      toast(msg);
    } catch (err) {
      const em = err?.message || '保存代理失败';
      if (q('#s-proxy-diag')) q('#s-proxy-diag').textContent = em;
      toast(em);
    }
  });
  q('#s-proxy-test')?.addEventListener('click', async () => {
    const diag = q('#s-proxy-diag');
    if (diag) diag.textContent = '正在测试代理穿透与大陆直连延迟…';
    try {
      const res = await native('network.test', {});
      if (diag) diag.textContent = res?.message || '测试完成';
      toast(res?.ok ? '代理连通性测试通过' : (res?.message || '代理连接失败'));
    } catch (err) {
      if (diag) diag.textContent = err?.message || '测试失败';
      toast(err?.message || '测试失败');
    }
  });

  function renderJsPlugins() {
    const listEl = q('#s-jsplug-list');
    const cntEl = q('#s-jsplug-count');
    if (!listEl) return;
    const items = pluginRuntime?.list?.() || [];
    if (cntEl) cntEl.textContent = `${items.length} 个`;
    if (!items.length) {
      listEl.innerHTML = '<div class="s-empty">暂无原生 JS 插件，点击右上角「示例」或「新建」即可零依赖运行</div>';
      return;
    }
    listEl.innerHTML = items.map((p) => {
      const meta = [
        `v${p.version || '1.0.0'}`,
        `${p.toolCount || 0} 个工具`,
        p.hookNames?.length ? `钩子: ${p.hookNames.join(', ')}` : '',
        p.lastError ? `错误: ${p.lastError}` : ''
      ].filter(Boolean).join(' · ');
      return `
        <div class="s-row">
          <div class="s-row-info">
            <div class="s-row-title">${esc(p.name)}</div>
            <div class="s-row-sub">${esc(meta || p.description || '原生 V8 JS 插件')}</div>
          </div>
          <div class="s-row-actions">
            <button type="button" class="micro-switch ${p.enabled ? 'on' : ''}" data-jsplug-tog="${esc(p.id)}" role="switch" aria-checked="${p.enabled ? 'true' : 'false'}"></button>
            <button type="button" class="s-pill danger" data-jsplug-del="${esc(p.id)}">删除</button>
          </div>
        </div>
      `;
    }).join('');
    listEl.querySelectorAll('[data-jsplug-tog]').forEach((btn) => btn.addEventListener('click', () => {
      const next = !btn.classList.contains('on');
      pluginRuntime?.toggle?.(btn.dataset.jsplugTog, next);
      renderJsPlugins();
      toast(next ? '已启用 JS 插件' : '已停用 JS 插件');
    }));
    listEl.querySelectorAll('[data-jsplug-del]').forEach((btn) => btn.addEventListener('click', () => {
      pluginRuntime?.remove?.(btn.dataset.jsplugDel);
      renderJsPlugins();
      toast('已删除 JS 插件');
    }));
  }

  q('#s-jsplug-add-toggle')?.addEventListener('click', () => {
    const box = q('#s-jsplug-add-box');
    if (box) box.hidden = !box.hidden;
  });
  q('#s-jsplug-cancel')?.addEventListener('click', () => {
    const box = q('#s-jsplug-add-box');
    if (box) box.hidden = true;
  });
  q('#s-jsplug-sample')?.addEventListener('click', () => {
    const box = q('#s-jsplug-add-box');
    if (box) box.hidden = false;
    const nameEl = q('#s-jsplug-name');
    const codeEl = q('#s-jsplug-code');
    if (nameEl) nameEl.value = '时间戳与文本统计';
    if (codeEl) codeEl.value = pluginRuntime?.SAMPLE_PLUGIN_CODE || '';
    toast('已填入示例插件代码');
  });
  q('#s-jsplug-save')?.addEventListener('click', () => {
    if (!pluginRuntime) { toast('插件引擎未初始化'); return; }
    const name = q('#s-jsplug-name')?.value?.trim() || '';
    const code = q('#s-jsplug-code')?.value || '';
    try {
      pluginRuntime.save({ name, code, enabled: true });
      if (q('#s-jsplug-name')) q('#s-jsplug-name').value = '';
      if (q('#s-jsplug-code')) q('#s-jsplug-code').value = '';
      if (q('#s-jsplug-add-box')) q('#s-jsplug-add-box').hidden = true;
      renderJsPlugins();
      toast('JS 插件已保存并生效');
    } catch (err) {
      toast(err?.message || '插件编译失败');
    }
  });

  function syncAutoTriggerFields() {
    const t = q('#s-auto-trigger')?.value || 'manual';
    const intRow = q('#s-auto-interval-row');
    const notifRow = q('#s-auto-notif-row');
    if (intRow) intRow.hidden = t !== 'interval';
    if (notifRow) notifRow.hidden = t !== 'notification';
  }
  q('#s-auto-trigger')?.addEventListener('change', syncAutoTriggerFields);
  q('#s-auto-add-toggle')?.addEventListener('click', () => {
    const box = q('#s-auto-add-box');
    if (box) { box.hidden = !box.hidden; syncAutoTriggerFields(); }
  });
  q('#s-auto-cancel')?.addEventListener('click', () => {
    const box = q('#s-auto-add-box');
    if (box) box.hidden = true;
  });

  function renderAutomations() {
    const listEl = q('#s-auto-list');
    const cntEl = q('#s-auto-count');
    if (!listEl) return;
    const rules = automations?.list?.() || [];
    if (cntEl) cntEl.textContent = `${rules.length} 条`;
    if (!rules.length) {
      listEl.innerHTML = '<div class="s-empty">暂无自动化规则，支持手动、定时周期或通知关键词触发 Agent 执行</div>';
      return;
    }
    listEl.innerHTML = rules.map((r) => {
      const triggerDesc = r.triggerType === 'interval'
        ? `每 ${r.intervalMinutes} 分钟`
        : (r.triggerType === 'notification'
          ? `通知触发${r.notifKeyword ? ' · ' + r.notifKeyword : ''}${r.notifPackage ? ' (' + r.notifPackage + ')' : ''}`
          : '手动触发');
      const status = r.lastStatus ? ` · ${r.lastStatus}` : '';
      return `
        <div class="s-row">
          <div class="s-row-info">
            <div class="s-row-title">${esc(r.name)}</div>
            <div class="s-row-sub">${esc(triggerDesc + status)}</div>
          </div>
          <div class="s-row-actions">
            <button type="button" class="s-pill" data-auto-run="${esc(r.id)}">执行</button>
            <button type="button" class="micro-switch ${r.enabled ? 'on' : ''}" data-auto-tog="${esc(r.id)}" role="switch" aria-checked="${r.enabled ? 'true' : 'false'}"></button>
            <button type="button" class="s-pill danger" data-auto-del="${esc(r.id)}">删除</button>
          </div>
        </div>
      `;
    }).join('');
    listEl.querySelectorAll('[data-auto-run]').forEach((btn) => btn.addEventListener('click', async () => {
      try {
        toast('正在触发自动化规则…');
        await automations?.runNow?.(btn.dataset.autoRun, { trigger: 'manual' });
        renderAutomations();
      } catch (err) {
        toast(err?.message || '触发失败');
      }
    }));
    listEl.querySelectorAll('[data-auto-tog]').forEach((btn) => btn.addEventListener('click', () => {
      const next = !btn.classList.contains('on');
      automations?.toggle?.(btn.dataset.autoTog, next);
      renderAutomations();
      toast(next ? '已启用自动化规则' : '已暂停自动化规则');
    }));
    listEl.querySelectorAll('[data-auto-del]').forEach((btn) => btn.addEventListener('click', () => {
      automations?.remove?.(btn.dataset.autoDel);
      renderAutomations();
      toast('已删除自动化规则');
    }));
  }

  q('#s-auto-save')?.addEventListener('click', () => {
    if (!automations) { toast('自动化引擎未初始化'); return; }
    try {
      automations.save({
        name: q('#s-auto-name')?.value || '',
        triggerType: q('#s-auto-trigger')?.value || 'manual',
        intervalMinutes: Number(q('#s-auto-interval')?.value) || 60,
        notifPackage: q('#s-auto-pkg')?.value || '',
        notifKeyword: q('#s-auto-kw')?.value || '',
        prompt: q('#s-auto-prompt')?.value || '',
        enabled: true,
      });
      if (q('#s-auto-name')) q('#s-auto-name').value = '';
      if (q('#s-auto-prompt')) q('#s-auto-prompt').value = '';
      if (q('#s-auto-add-box')) q('#s-auto-add-box').hidden = true;
      renderAutomations();
      toast('自动化规则已保存');
    } catch (err) {
      toast(err?.message || '保存规则失败');
    }
  });

  void refreshProxyConfig();
  renderHubView(getCachedHubData());
  renderJsPlugins();
  renderAutomations();

  return {
    refreshAll() {
      renderBridge();
      renderProviders();
      syncThemeSeg();
      if (activeView === 'models') void refreshAccounts();
      syncCreatorMode();
      renderSearchConfig();
      renderMemory();
      syncAutoPip();
      if (activeView === 'extensions') { void refreshExtensions(); void refreshAppControlStatusOnly(); renderJsPlugins(); renderAutomations(); }
      if (activeView === 'lsp') void refreshLsp();
      if (activeView === 'shizuku') void refreshShizuku();
      if (activeView === 'system') void refreshAppControlStatusOnly();
      if (activeView === 'appcontrol') void refreshAppControl();
      if (activeView === 'workspace') {
        void refreshEnv();
        void refreshProcesses();
        void refreshChanges();
      }
    },
    renderBridge,
    renderProviders,
    syncCreatorMode,
    renderMemory,
    setTab: openView,
    openView
  };
}
