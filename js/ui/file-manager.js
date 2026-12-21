import { svgIcon, fileIconName } from './icons.js';
import { mountGitPanel } from './git-panel.js';
import { escapeHtml } from './chat-view.js';
import { highlightCode } from './syntax.js';

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(ms) {
  const n = Number(ms || 0);
  if (!n) return '';
  const d = new Date(n);
  const pad = (v) => String(v).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function guessLang(filename) {
  const ext = String(filename || '').split('.').pop().toLowerCase();
  const map = {
    js: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', tsx: 'typescript',
    jsx: 'javascript', json: 'json', html: 'html', htm: 'html', css: 'css',
    py: 'python', sh: 'bash', bash: 'bash', java: 'java', kt: 'kotlin',
    xml: 'xml', md: 'markdown', yaml: 'yaml', yml: 'yaml', c: 'c', cpp: 'cpp',
    h: 'c', rs: 'rust', go: 'go', sql: 'sql', gradle: 'groovy'
  };
  return map[ext] || 'text';
}

export function createFileManager({
  pageEl,
  native,
  getProject,
  getSessionDir = () => '', generateCommitMessage = null,
  getSessionTitle = () => '当前会话',
  notify,
  onImport,
  onExport,
  onReferenceFile
}) {
  let activeTab = 'session'; // 'session' | 'root' | 'toolchain'
  let currentDir = '';
  let entries = [];
  let searchQuery = '';
  let openPath = '';
  let openContent = '';
  let openDirty = false;
  let editMode = false;
  let tcRunning = false;
  let tcStatus = '就绪';
  let tcOutput = '';
  let tcSummary = { node: '未检测', python: '未检测', git: '未检测', workspace: '', prefix: '' };
  let tcProbed = false;

  pageEl.innerHTML = `
    <div class="ws-shell">
      <div class="ws-header">
        <div class="ws-header-top">
          <div class="ws-title-group">
            <strong class="ws-title">工作区</strong>
            <span class="ws-session-badge" id="ws-session-badge"></span>
          </div>
          <div class="ws-seg" id="ws-scope-seg" role="tablist" aria-label="工作区视图">
            <button type="button" class="ws-seg-btn active" data-wstab="session" role="tab" aria-selected="true">当前会话</button>
            <button type="button" class="ws-seg-btn" data-wstab="root" role="tab" aria-selected="false">根目录</button>
            <button type="button" class="ws-seg-btn" data-wstab="git" role="tab" aria-selected="false">Git</button>
            <button type="button" class="ws-seg-btn" data-wstab="toolchain" role="tab" aria-selected="false">工具链</button>
          </div>
        </div>
      </div>

      <!-- FILE BROWSER PANE -->
      <div class="ws-pane" id="ws-pane-files">
        <div class="ws-subbar">
          <div class="ws-breadcrumbs" id="ws-breadcrumbs" aria-label="目录路径"></div>
          <div class="ws-quick-actions">
            <button type="button" class="ws-icon-pill" id="fm-new-file" title="新建文件">${svgIcon('plus', 'ic xs')}<span>文件</span></button>
            <button type="button" class="ws-icon-pill" id="fm-new-dir" title="新建目录">${svgIcon('folder', 'ic xs')}<span>目录</span></button>
            <button type="button" class="ws-icon-pill" id="fm-import" title="导入文件">${svgIcon('upload', 'ic xs')}<span>导入</span></button>
            <button type="button" class="ws-icon-pill" id="fm-refresh" aria-label="刷新">${svgIcon('refresh', 'ic xs')}</button>
          </div>
        </div>
        <div class="ws-search-row">
          <span class="ws-search-ic">${svgIcon('search', 'ic xs')}</span>
          <input type="search" id="ws-search-input" class="ws-search-input" placeholder="筛选当前目录文件或文件夹…">
        </div>
        <div class="ws-list" id="fm-list"></div>
      </div>

      <!-- FILE VIEWER / EDITOR PANE -->
      <div class="ws-editor-pane" id="fm-editor" hidden>
        <div class="ws-editor-head">
          <button type="button" class="ws-icon-pill" id="fm-close-edit">${svgIcon('arrowLeft', 'ic xs')}<span>返回</span></button>
          <span class="ws-editor-path" id="fm-edit-name"></span>
          <span class="grow"></span>
          <button type="button" class="ws-icon-pill" id="fm-edit-ref" title="在对话中引用此文件">@引用</button>
          <button type="button" class="ws-icon-pill" id="fm-toggle-edit">编辑</button>
          <button type="button" class="ws-icon-pill is-primary" id="fm-save" hidden>保存</button>
          <button type="button" class="ws-icon-pill" id="fm-export">导出</button>
          <button type="button" class="ws-icon-pill is-danger" id="fm-delete">删除</button>
        </div>
        <div class="ws-code-viewer" id="fm-code-viewer"></div>
        <textarea class="ws-code-editor" id="fm-textarea" spellcheck="false" hidden></textarea>
      </div>

      <!-- GIT PANEL PANE -->
      <div class="ws-pane ws-git-pane" id="ws-pane-git" hidden></div>

      <!-- TOOLCHAIN MANAGEMENT PANE -->
      <div class="ws-pane ws-toolchain-pane" id="ws-pane-toolchain" hidden>
        <div class="ws-tc-summary" id="ws-tc-summary">
          <div class="ws-tc-head">
            <div>
              <div class="ws-tc-title">Android 本机直连运行环境</div>
              <div class="ws-tc-sub" id="ws-tc-paths">点击「环境体检」探测 Node / Python / Git 与工具链路径</div>
            </div>
            <span class="ws-tc-status" id="ws-tc-status">就绪</span>
          </div>
          <div class="ws-tc-metrics" id="ws-tc-metrics">
            <div class="ws-tc-metric"><span>Node.js</span><strong id="tc-m-node">未检测</strong></div>
            <div class="ws-tc-metric"><span>Python</span><strong id="tc-m-python">未检测</strong></div>
            <div class="ws-tc-metric"><span>Git</span><strong id="tc-m-git">未检测</strong></div>
          </div>
        </div>

        <div class="ws-tc-grid">
          <button type="button" class="ws-tc-card" data-tccmd="inkvoy_env">
            <span class="ws-tc-card-ic">${svgIcon('check', 'ic sm')}</span>
            <span class="ws-tc-card-body"><strong>环境体检</strong><small>检测工具链、路径与 TLS 证书</small></span>
          </button>
          <button type="button" class="ws-tc-card" data-tccmd="inkvoy_install_python">
            <span class="ws-tc-card-ic">${svgIcon('download', 'ic sm')}</span>
            <span class="ws-tc-card-body"><strong>安装 Python</strong><small>自动安装 Python 3 与 pip</small></span>
          </button>
          <button type="button" class="ws-tc-card" data-tccmd="inkvoy_clean">
            <span class="ws-tc-card-ic">${svgIcon('trash', 'ic sm')}</span>
            <span class="ws-tc-card-body"><strong>清理缓存</strong><small>释放临时构建与包缓存空间</small></span>
          </button>
          <button type="button" class="ws-tc-card" data-tccmd="inkvoy_migrate_toolchain">
            <span class="ws-tc-card-ic">${svgIcon('refresh', 'ic sm')}</span>
            <span class="ws-tc-card-body"><strong>迁移工具链</strong><small>复用或迁移已有 .termux 工具链</small></span>
          </button>
        </div>

        <div class="ws-tc-pkg-bar">
          <input type="text" id="ws-tc-pkg-input" class="ws-search-input" placeholder="输入 Termux 扩展包名，如 jq / ripgrep / ffmpeg">
          <button type="button" class="ws-icon-pill is-primary" id="ws-tc-pkg-install">安装扩展包</button>
        </div>

        <div class="ws-tc-console-card">
          <div class="ws-tc-console-head">
            <span>执行输出</span>
            <button type="button" class="ws-link-btn" id="ws-tc-clear">清空</button>
          </div>
          <pre class="ws-tc-console" id="ws-tc-console">尚未执行工具链命令。</pre>
        </div>
      </div>
    </div>
  `;

  const $ = (id) => pageEl.querySelector('#' + id);
  const listEl = $('fm-list');
  const paneFilesEl = $('ws-pane-files');
  const editorEl = $('fm-editor');
  const paneTcEl = $('ws-pane-toolchain');
  const paneGitEl = $('ws-pane-git');
  const gitPanel = mountGitPanel(paneGitEl, { native, getProject, getSessionDir, generateCommitMessage, notify });
  const viewerEl = $('fm-code-viewer');
  const textareaEl = $('fm-textarea');

  function getBaseDir() {
    if (activeTab === 'session') {
      return String(getSessionDir() || '').replace(/^\/+|\/+$/g, '');
    }
    return '';
  }

  function syncScopeUI() {
    const sDir = String(getSessionDir() || '').replace(/^\/+|\/+$/g, '');
    const badgeEl = $('ws-session-badge');
    if (badgeEl) {
      badgeEl.textContent = sDir ? sDir.replace(/^sessions\//, '') : '根目录';
      badgeEl.title = sDir ? `当前会话子目录: /workspace/${sDir}` : '工作区根目录';
    }
    pageEl.querySelectorAll('#ws-scope-seg .ws-seg-btn').forEach((btn) => {
      const active = btn.dataset.wstab === activeTab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    const inEditor = Boolean(openPath);
    paneFilesEl.hidden = activeTab === 'toolchain' || activeTab === 'git' || inEditor;
    editorEl.hidden = !inEditor;
    paneGitEl.hidden = activeTab !== 'git' || inEditor;
    paneTcEl.hidden = activeTab !== 'toolchain' || inEditor;
  }

  function renderBreadcrumbs() {
    const bcEl = $('ws-breadcrumbs');
    if (!bcEl) return;
    const baseDir = getBaseDir();
    const rootLabel = activeTab === 'session' ? '当前会话' : '工作区根目录';
    const rel = baseDir && currentDir.startsWith(baseDir)
      ? currentDir.slice(baseDir.length).replace(/^\/+/, '')
      : currentDir;
    const segs = rel ? rel.split('/').filter(Boolean) : [];
    const crumbs = [`<button type="button" class="ws-crumb${segs.length === 0 ? ' is-current' : ''}" data-crumb="${encodeURIComponent(baseDir)}">${escapeHtml(rootLabel)}</button>`];
    let acc = baseDir;
    segs.forEach((seg, idx) => {
      acc = acc ? `${acc}/${seg}` : seg;
      const isLast = idx === segs.length - 1;
      crumbs.push(`<span class="ws-crumb-sep">/</span><button type="button" class="ws-crumb${isLast ? ' is-current' : ''}" data-crumb="${encodeURIComponent(acc)}">${escapeHtml(seg)}</button>`);
    });
    bcEl.innerHTML = crumbs.join('');
    bcEl.querySelectorAll('[data-crumb]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = decodeURIComponent(btn.dataset.crumb || '');
        void refresh(target);
      });
    });
  }

  function renderList() {
    renderBreadcrumbs();
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? entries.filter((e) => String(e.name || '').toLowerCase().includes(q))
      : entries;

    if (!filtered.length) {
      const emptyHint = q
        ? `当前目录没有匹配「${escapeHtml(searchQuery)}」的文件`
        : activeTab === 'session'
          ? '当前会话目录为空。AI 写出的文件会自动存放在这里，你也可以切到「根目录」访问其他会话的文件。'
          : '工作区根目录暂无文件，点击上方「导入」或新建文件开始。';
      listEl.innerHTML = `<div class="ws-empty">${emptyHint}</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((item) => {
      const fullPath = currentDir ? `${currentDir}/${item.name}` : item.name;
      const encPath = encodeURIComponent(fullPath);
      const isDir = Boolean(item.directory);
      const meta = isDir
        ? `文件夹${item.modifiedAt ? ' · ' + formatTime(item.modifiedAt) : ''}`
        : `${formatBytes(item.bytes)}${item.modifiedAt ? ' · ' + formatTime(item.modifiedAt) : ''}`;
      return (
        `<div class="ws-card${isDir ? ' is-dir' : ''}" data-open="${encPath}" data-dir="${isDir ? '1' : '0'}">` +
        `<span class="ws-card-ic">${svgIcon(isDir ? 'folder' : fileIconName(item.name), 'ic sm')}</span>` +
        `<div class="ws-card-main">` +
        `<div class="ws-card-name">${escapeHtml(item.name)}</div>` +
        `<div class="ws-card-meta">${escapeHtml(meta)}</div>` +
        `</div>` +
        `<div class="ws-card-actions">` +
        (!isDir && onReferenceFile ? `<button type="button" class="ws-mini-btn" data-ref="${encPath}" title="在对话中 @引用">@引用</button>` : '') +
        (!isDir ? `<button type="button" class="ws-mini-btn" data-exp="${encPath}" aria-label="导出">${svgIcon('download', 'ic xs')}</button>` : '') +
        `<button type="button" class="ws-mini-btn is-del" data-del="${encPath}" aria-label="删除">${svgIcon('trash', 'ic xs')}</button>` +
        `</div>` +
        `</div>`
      );
    }).join('');
  }

  async function refresh(dir) {
    const baseDir = getBaseDir();
    if (typeof dir === 'string') {
      currentDir = dir;
    } else if (activeTab === 'session') {
      if (!currentDir || (baseDir && !currentDir.startsWith(baseDir))) {
        currentDir = baseDir;
      }
    }
    syncScopeUI();
    if (activeTab === 'toolchain') {
      if (!tcProbed) void runToolchainCmd('inkvoy_env', true);
      return;
    }
    try {
      const project = getProject();
      if (activeTab === 'session' && baseDir && currentDir === baseDir) {
        try { await native('file.mkdir', { project, path: baseDir }); } catch {}
      }
      const res = await native('file.list', { project, path: currentDir });
      entries = Array.isArray(res?.entries) ? res.entries : [];
      renderList();
    } catch (e) {
      entries = [];
      renderBreadcrumbs();
      listEl.innerHTML = `<div class="ws-empty">${escapeHtml(e?.message || '无法读取目录')}</div>`;
    }
  }

  function renderEditorView() {
    $('fm-edit-name').textContent = openPath;
    $('fm-toggle-edit').textContent = editMode ? '预览' : '编辑';
    $('fm-save').hidden = !editMode;
    viewerEl.hidden = editMode;
    textareaEl.hidden = !editMode;
    if (editMode) {
      textareaEl.value = openContent;
    } else {
      const lang = guessLang(openPath);
      const html = highlightCode(openContent, lang);
      const lines = html.split('\n');
      viewerEl.innerHTML = `<pre class="ws-code-pre">${lines.map((ln, idx) => `<div class="ws-code-line"><span class="ws-ln">${idx + 1}</span><span class="ws-lc">${ln || ' '}</span></div>`).join('')}</pre>`;
    }
  }

  async function openFile(path) {
    try {
      const cleanPath = String(path || '').replace(/^\/+/, '');
      const res = await native('file.read', { project: getProject(), path: cleanPath, offset: 0, limit: 262144 });
      openPath = cleanPath;
      openContent = String(res?.content ?? '');
      openDirty = false;
      editMode = false;
      syncScopeUI();
      renderEditorView();
      if (res?.truncated) notify?.('文件较大，当前仅加载前 256 KB');
    } catch (e) {
      notify?.(e?.message || '无法读取该文件（可能为二进制文件）');
    }
  }

  function closeEditor() {
    openPath = '';
    openContent = '';
    openDirty = false;
    editMode = false;
    syncScopeUI();
  }

  function parseToolchainSummary(out) {
    const text = String(out || '');
    const matchVal = (re) => {
      const m = re.exec(text);
      return m ? m[1].trim() : '';
    };
    const node = matchVal(/node(?:\.js)?[^:\n]*:\s*([^\n]+)/i) || (/\bv\d+\.\d+\.\d+/.exec(text)?.[0] || '');
    const python = matchVal(/python3?[^:\n]*:\s*([^\n]+)/i);
    const git = matchVal(/git[^:\n]*:\s*([^\n]+)/i);
    const ws = matchVal(/WORKSPACE[^:=\n]*[:=]\s*([^\n]+)/i);
    const pref = matchVal(/PREFIX[^:=\n]*[:=]\s*([^\n]+)/i);
    if (node) tcSummary.node = node.slice(0, 32);
    if (python) tcSummary.python = python.slice(0, 32);
    if (git) tcSummary.git = git.slice(0, 32);
    if (ws) tcSummary.workspace = ws.slice(0, 80);
    if (pref) tcSummary.prefix = pref.slice(0, 80);
    if ($('tc-m-node')) $('tc-m-node').textContent = tcSummary.node;
    if ($('tc-m-python')) $('tc-m-python').textContent = tcSummary.python;
    if ($('tc-m-git')) $('tc-m-git').textContent = tcSummary.git;
    if ($('ws-tc-paths') && (tcSummary.workspace || tcSummary.prefix)) {
      $('ws-tc-paths').textContent = [tcSummary.workspace ? `工作区: ${tcSummary.workspace}` : '', tcSummary.prefix ? `工具链: ${tcSummary.prefix}` : ''].filter(Boolean).join(' · ');
    }
  }

  async function runToolchainCmd(cmd, silent = false) {
    if (tcRunning) {
      if (!silent) notify?.('已有工具链命令正在执行，请稍候');
      return;
    }
    tcRunning = true;
    tcStatus = '运行中…';
    if ($('ws-tc-status')) $('ws-tc-status').textContent = tcStatus;
    if ($('ws-tc-console')) $('ws-tc-console').textContent = `$ ${cmd}\n正在执行，请稍候…`;
    pageEl.querySelectorAll('.ws-tc-card, #ws-tc-pkg-install').forEach((b) => { b.disabled = true; });
    try {
      const res = await native('tool.execute', {
        id: 'tc-' + Date.now(),
        project: getProject(),
        name: 'terminal',
        args: { command: cmd, timeout_seconds: 180 }
      });
      const out = [res?.stdout, res?.stderr].filter(Boolean).join('\n').trim() || '(命令已执行，无输出)';
      tcOutput = `$ ${cmd}\n${out}`;
      const ok = res?.ok !== false && Number(res?.exitCode ?? 0) === 0;
      tcStatus = ok ? '已完成' : `退出码 ${res?.exitCode ?? '错误'}`;
      if (cmd === 'inkvoy_env') {
        tcProbed = true;
        parseToolchainSummary(out);
      }
      if (!silent) notify?.(ok ? '工具链操作已完成' : '工具链命令返回异常，请查看输出');
    } catch (e) {
      tcOutput = `$ ${cmd}\n错误：${e?.message || e}`;
      tcStatus = '执行失败';
      if (!silent) notify?.(e?.message || '工具链执行失败');
    } finally {
      tcRunning = false;
      if ($('ws-tc-status')) $('ws-tc-status').textContent = tcStatus;
      if ($('ws-tc-console')) $('ws-tc-console').textContent = tcOutput;
      pageEl.querySelectorAll('.ws-tc-card, #ws-tc-pkg-install').forEach((b) => { b.disabled = false; });
    }
  }

  // Event bindings
  pageEl.querySelectorAll('#ws-scope-seg .ws-seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.wstab || 'session';
      if (openPath) closeEditor();
      activeTab = next;
      searchQuery = '';
      if ($('ws-search-input')) $('ws-search-input').value = '';
      if (activeTab === 'git') {
        syncScopeUI();
        void gitPanel.refresh(true);
        return;
      }
      currentDir = getBaseDir();
      void refresh(currentDir);
    });
  });

  $('ws-search-input')?.addEventListener('input', (e) => {
    searchQuery = e.target.value || '';
    renderList();
  });

  listEl.addEventListener('click', async (e) => {
    const refBtn = e.target.closest('[data-ref]');
    if (refBtn) {
      e.stopPropagation();
      const target = decodeURIComponent(refBtn.dataset.ref || '');
      if (target) onReferenceFile?.(target);
      return;
    }
    const expBtn = e.target.closest('[data-exp]');
    if (expBtn) {
      e.stopPropagation();
      const target = decodeURIComponent(expBtn.dataset.exp || '');
      if (target) onExport?.(target);
      return;
    }
    const delBtn = e.target.closest('[data-del]');
    if (delBtn) {
      e.stopPropagation();
      const target = decodeURIComponent(delBtn.dataset.del || '');
      if (!target || !confirm(`确定删除 ${target} 吗？此操作不可撤销。`)) return;
      try {
        await native('file.delete', { project: getProject(), path: target });
        notify?.('已删除');
        await refresh(currentDir);
      } catch (err) {
        notify?.(err?.message || '删除失败');
      }
      return;
    }
    const card = e.target.closest('.ws-card[data-open]');
    if (!card) return;
    const target = decodeURIComponent(card.dataset.open || '');
    if (card.dataset.dir === '1') {
      await refresh(target);
    } else {
      await openFile(target);
    }
  });

  $('fm-refresh').addEventListener('click', () => void refresh(currentDir));
  $('fm-import').addEventListener('click', () => onImport?.());
  $('fm-new-file').addEventListener('click', async () => {
    const name = prompt('新建文件名（例如 notes.md 或 src/app.js）：');
    if (!name || !name.trim()) return;
    const target = currentDir ? `${currentDir}/${name.trim()}` : name.trim();
    try {
      await native('file.write', { project: getProject(), path: target, content: '' });
      await refresh(currentDir);
      await openFile(target);
      editMode = true;
      renderEditorView();
      textareaEl.focus();
    } catch (e) {
      notify?.(e?.message || '新建文件失败');
    }
  });
  $('fm-new-dir').addEventListener('click', async () => {
    const name = prompt('新建文件夹名称：');
    if (!name || !name.trim()) return;
    const target = currentDir ? `${currentDir}/${name.trim()}` : name.trim();
    try {
      await native('file.mkdir', { project: getProject(), path: target });
      notify?.('目录已创建');
      await refresh(currentDir);
    } catch (e) {
      notify?.(e?.message || '新建目录失败');
    }
  });

  $('fm-close-edit').addEventListener('click', () => {
    if (openDirty && !confirm('有未保存的更改，确定离开编辑吗？')) return;
    closeEditor();
    void refresh(currentDir);
  });
  $('fm-edit-ref').addEventListener('click', () => {
    if (openPath) onReferenceFile?.(openPath);
  });
  $('fm-toggle-edit').addEventListener('click', () => {
    if (editMode) openContent = textareaEl.value;
    editMode = !editMode;
    renderEditorView();
    if (editMode) textareaEl.focus();
  });
  textareaEl.addEventListener('input', () => { openDirty = true; });
  $('fm-save').addEventListener('click', async () => {
    if (!openPath) return;
    try {
      openContent = textareaEl.value;
      await native('file.write', { project: getProject(), path: openPath, content: openContent });
      openDirty = false;
      notify?.('文件已保存');
    } catch (e) {
      notify?.(e?.message || '保存失败');
    }
  });
  $('fm-export').addEventListener('click', () => { if (openPath) onExport?.(openPath); });
  $('fm-delete').addEventListener('click', async () => {
    if (!openPath || !confirm(`确定删除 ${openPath} 吗？`)) return;
    try {
      await native('file.delete', { project: getProject(), path: openPath });
      notify?.('文件已删除');
      closeEditor();
      await refresh(currentDir);
    } catch (e) {
      notify?.(e?.message || '删除失败');
    }
  });

  pageEl.querySelectorAll('.ws-tc-card[data-tccmd]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cmd = btn.dataset.tccmd;
      if (cmd) void runToolchainCmd(cmd);
    });
  });
  $('ws-tc-pkg-install')?.addEventListener('click', () => {
    const pkg = String($('ws-tc-pkg-input')?.value || '').trim();
    if (!pkg) { notify?.('请先输入扩展包名，如 jq 或 ripgrep'); return; }
    if (!/^[a-zA-Z0-9._+-]{1,64}$/.test(pkg)) { notify?.('包名格式不合法'); return; }
    void runToolchainCmd(`inkvoy_install_pkg ${pkg}`);
  });
  $('ws-tc-clear')?.addEventListener('click', () => {
    tcOutput = '';
    if ($('ws-tc-console')) $('ws-tc-console').textContent = '已清空输出。';
  });

  return {
    refresh: () => refresh(activeTab === 'session' ? getBaseDir() : currentDir),
    openFile,
    openScope: (scope) => {
      if (openPath) closeEditor();
      activeTab = scope || 'session';
      currentDir = getBaseDir();
      void refresh(currentDir);
    }
  };
}
