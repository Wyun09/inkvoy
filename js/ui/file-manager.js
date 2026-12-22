import { svgIcon, fileIconName } from './icons.js';
import { mountGitPanel } from './git-panel.js';
import { escapeHtml, renderMarkdown } from './chat-view.js';
import { highlightCode } from './syntax.js';

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'heic']);
const MARKDOWN_EXTS = new Set(['md', 'markdown', 'mdx']);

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

function getExt(filename) {
  const name = String(filename || '');
  const idx = name.lastIndexOf('.');
  return idx > 0 ? name.slice(idx + 1).toLowerCase() : '';
}

function guessLang(filename) {
  const ext = getExt(filename);
  const map = {
    js: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', tsx: 'typescript',
    jsx: 'javascript', json: 'json', html: 'html', htm: 'html', css: 'css',
    py: 'python', sh: 'bash', bash: 'bash', java: 'java', kt: 'kotlin',
    xml: 'xml', md: 'markdown', yaml: 'yaml', yml: 'yaml', c: 'c', cpp: 'cpp',
    h: 'c', rs: 'rust', go: 'go', sql: 'sql', gradle: 'groovy'
  };
  return map[ext] || 'text';
}

export function sortFileEntries(list, sortBy = 'name') {
  const arr = Array.isArray(list) ? [...list] : [];
  return arr.sort((a, b) => {
    const dirDiff = (b.directory ? 1 : 0) - (a.directory ? 1 : 0);
    if (dirDiff !== 0) return dirDiff;
    if (sortBy === 'time') {
      const diff = Number(b.modifiedAt || 0) - Number(a.modifiedAt || 0);
      if (diff !== 0) return diff;
    } else if (sortBy === 'size') {
      const diff = Number(b.bytes || 0) - Number(a.bytes || 0);
      if (diff !== 0) return diff;
    }
    return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN', { numeric: true, sensitivity: 'base' });
  });
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(String(text));
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = String(text);
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export function createFileManager({
  pageEl,
  native,
  getProject,
  getSessionDir = () => '',
  generateCommitMessage = null,
  getSessionTitle = () => '当前会话',
  notify,
  onImport,
  onExport,
  onReferenceFile
}) {
  let activeTab = 'session'; // 'session' | 'root' | 'git' | 'toolchain'
  let currentDir = '';
  let entries = [];
  let searchQuery = '';
  let sortBy = 'name'; // 'name' | 'time' | 'size'
  let selectMode = false;
  const selectedPaths = new Set();

  // Open file state
  let openPath = '';
  let openKind = 'text'; // 'text' | 'markdown' | 'image' | 'zip'
  let openContent = '';
  let openDirty = false;
  let viewMode = 'preview'; // 'preview' | 'source' | 'edit'
  let findQuery = '';
  let openImageMeta = null;
  let openZipData = null;

  // Inline ceramic-white dialog state (replaces prompt() & confirm())
  let dialogResolve = null;

  // Toolchain state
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

      <!-- CERAMIC-WHITE INLINE DIALOG (ZERO BROWSER PROMPT/CONFIRM) -->
      <div class="ws-inline-dialog" id="ws-inline-dialog" hidden>
        <div class="ws-dialog-title" id="ws-dialog-title"></div>
        <input type="text" class="ws-dialog-input" id="ws-dialog-input" hidden>
        <div class="ws-dialog-actions">
          <button type="button" class="ws-icon-pill" id="ws-dialog-cancel">取消</button>
          <button type="button" class="ws-icon-pill is-primary" id="ws-dialog-ok">确定</button>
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
            <button type="button" class="ws-icon-pill" id="fm-select-toggle" title="批量多选">多选</button>
            <button type="button" class="ws-icon-pill" id="fm-refresh" aria-label="刷新">${svgIcon('refresh', 'ic xs')}</button>
          </div>
        </div>
        <div class="ws-filter-bar">
          <div class="ws-search-row">
            <span class="ws-search-ic">${svgIcon('search', 'ic xs')}</span>
            <input type="search" id="ws-search-input" class="ws-search-input" placeholder="筛选当前目录…">
          </div>
          <select id="ws-sort-select" class="ws-sort-select" aria-label="排序方式">
            <option value="name">按名称</option>
            <option value="time">按时间</option>
            <option value="size">按大小</option>
          </select>
        </div>
        <div class="ws-dir-stats" id="ws-dir-stats"></div>
        <div class="ws-batch-bar" id="ws-batch-bar" hidden>
          <span class="ws-batch-count" id="ws-batch-count">已选 0 项</span>
          <span class="grow"></span>
          <button type="button" class="ws-icon-pill" id="ws-batch-all">全选</button>
          <button type="button" class="ws-icon-pill is-danger" id="ws-batch-del">删除所选</button>
          <button type="button" class="ws-icon-pill" id="ws-batch-exit">完成</button>
        </div>
        <div class="ws-list" id="fm-list"></div>
      </div>

      <!-- FILE VIEWER / EDITOR PANE -->
      <div class="ws-editor-pane" id="fm-editor" hidden>
        <div class="ws-editor-head">
          <button type="button" class="ws-icon-pill" id="fm-close-edit">${svgIcon('arrowLeft', 'ic xs')}<span>返回</span></button>
          <span class="ws-editor-path" id="fm-edit-name"></span>
          <span class="grow"></span>
          <button type="button" class="ws-icon-pill" id="fm-copy-path" title="复制相对路径">路径</button>
          <button type="button" class="ws-icon-pill" id="fm-copy-content" title="复制全文">复制</button>
          <button type="button" class="ws-icon-pill" id="fm-edit-ref" title="在对话中引用此文件">@引用</button>
          <button type="button" class="ws-icon-pill" id="fm-md-mode" hidden>源码</button>
          <button type="button" class="ws-icon-pill" id="fm-toggle-edit">编辑</button>
          <button type="button" class="ws-icon-pill is-primary" id="fm-save" hidden>保存</button>
          <button type="button" class="ws-icon-pill" id="fm-export">导出</button>
          <button type="button" class="ws-icon-pill is-danger" id="fm-delete">删除</button>
        </div>
        <div class="ws-editor-subbar" id="fm-editor-subbar">
          <span class="ws-editor-meta" id="fm-editor-meta"></span>
          <div class="ws-find-wrap" id="fm-find-wrap">
            <input type="search" id="fm-find-input" class="ws-find-input" placeholder="页内查找…">
            <span class="ws-find-count" id="fm-find-count"></span>
          </div>
        </div>
        <div class="ws-code-viewer" id="fm-code-viewer"></div>
        <div class="ws-md-preview msg-body" id="fm-md-preview" hidden></div>
        <div class="ws-image-preview" id="fm-image-preview" hidden></div>
        <div class="ws-zip-preview" id="fm-zip-preview" hidden></div>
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
  const mdPreviewEl = $('fm-md-preview');
  const imgPreviewEl = $('fm-image-preview');
  const zipPreviewEl = $('fm-zip-preview');
  const textareaEl = $('fm-textarea');

  // Inline ceramic-white dialog helpers
  function closeDialog(val) {
    const box = $('ws-inline-dialog');
    if (box) box.hidden = true;
    const fn = dialogResolve;
    dialogResolve = null;
    fn?.(val);
  }

  function showInlinePrompt(title, defaultValue = '', placeholder = '') {
    if (dialogResolve) closeDialog(null);
    return new Promise((resolve) => {
      dialogResolve = resolve;
      const box = $('ws-inline-dialog');
      const titleEl = $('ws-dialog-title');
      const inputEl = $('ws-dialog-input');
      const okBtn = $('ws-dialog-ok');
      titleEl.textContent = title;
      inputEl.hidden = false;
      inputEl.value = defaultValue;
      inputEl.placeholder = placeholder;
      okBtn.textContent = '确定';
      okBtn.className = 'ws-icon-pill is-primary';
      box.hidden = false;
      requestAnimationFrame(() => {
        inputEl.focus();
        inputEl.select();
      });
    });
  }

  function showInlineConfirm(title, confirmLabel = '确认删除', danger = true) {
    if (dialogResolve) closeDialog(false);
    return new Promise((resolve) => {
      dialogResolve = resolve;
      const box = $('ws-inline-dialog');
      const titleEl = $('ws-dialog-title');
      const inputEl = $('ws-dialog-input');
      const okBtn = $('ws-dialog-ok');
      titleEl.textContent = title;
      inputEl.hidden = true;
      okBtn.textContent = confirmLabel;
      okBtn.className = danger ? 'ws-icon-pill is-danger' : 'ws-icon-pill is-primary';
      box.hidden = false;
    });
  }

  $('ws-dialog-cancel')?.addEventListener('click', () => closeDialog($('ws-dialog-input').hidden ? false : null));
  $('ws-dialog-ok')?.addEventListener('click', () => {
    const inputEl = $('ws-dialog-input');
    closeDialog(inputEl.hidden ? true : inputEl.value);
  });
  $('ws-dialog-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); closeDialog(e.currentTarget.value); }
    if (e.key === 'Escape') { e.preventDefault(); closeDialog(null); }
  });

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

  function syncBatchBar() {
    const bar = $('ws-batch-bar');
    const toggleBtn = $('fm-select-toggle');
    if (bar) bar.hidden = !selectMode;
    if (toggleBtn) toggleBtn.classList.toggle('is-primary', selectMode);
    const cnt = $('ws-batch-count');
    if (cnt) cnt.textContent = `已选 ${selectedPaths.size} 项`;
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
    syncBatchBar();
    const q = searchQuery.trim().toLowerCase();
    const sorted = sortFileEntries(entries, sortBy);
    const filtered = q
      ? sorted.filter((e) => String(e.name || '').toLowerCase().includes(q))
      : sorted;

    const dirCount = filtered.filter((e) => e.directory).length;
    const fileCount = filtered.length - dirCount;
    const totalBytes = filtered.reduce((acc, e) => acc + (e.directory ? 0 : Number(e.bytes || 0)), 0);
    const statsEl = $('ws-dir-stats');
    if (statsEl) {
      statsEl.textContent = filtered.length
        ? `${dirCount} 个文件夹 · ${fileCount} 个文件${totalBytes ? ' · ' + formatBytes(totalBytes) : ''}`
        : '';
    }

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
      const ext = getExt(item.name);
      const isSelected = selectedPaths.has(fullPath);
      const kindTag = isDir
        ? ''
        : (IMAGE_EXTS.has(ext) ? '图片 · ' : (ext === 'zip' ? '压缩包 · ' : (MARKDOWN_EXTS.has(ext) ? 'Markdown · ' : '')));
      const meta = isDir
        ? `文件夹${item.modifiedAt ? ' · ' + formatTime(item.modifiedAt) : ''}`
        : `${kindTag}${formatBytes(item.bytes)}${item.modifiedAt ? ' · ' + formatTime(item.modifiedAt) : ''}`;
      return (
        `<div class="ws-card${isDir ? ' is-dir' : ''}${isSelected ? ' is-selected' : ''}" data-open="${encPath}" data-dir="${isDir ? '1' : '0'}">` +
        (selectMode ? `<span class="ws-check-dot${isSelected ? ' is-on' : ''}" aria-hidden="true"></span>` : '') +
        `<span class="ws-card-ic">${svgIcon(isDir ? 'folder' : fileIconName(item.name), 'ic sm')}</span>` +
        `<div class="ws-card-main">` +
        `<div class="ws-card-name">${escapeHtml(item.name)}</div>` +
        `<div class="ws-card-meta">${escapeHtml(meta)}</div>` +
        `</div>` +
        (selectMode ? '' : (
          `<div class="ws-card-actions">` +
          (!isDir && onReferenceFile ? `<button type="button" class="ws-mini-btn" data-ref="${encPath}" title="在对话中 @引用">@引用</button>` : '') +
          `<button type="button" class="ws-mini-btn" data-ren="${encPath}" title="重命名">改名</button>` +
          (!isDir ? `<button type="button" class="ws-mini-btn" data-exp="${encPath}" aria-label="导出">${svgIcon('download', 'ic xs')}</button>` : '') +
          `<button type="button" class="ws-mini-btn is-del" data-del="${encPath}" aria-label="删除">${svgIcon('trash', 'ic xs')}</button>` +
          `</div>`
        )) +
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

  function updateEditorMeta() {
    const metaEl = $('fm-editor-meta');
    if (!metaEl) return;
    if (openKind === 'image' && openImageMeta) {
      metaEl.textContent = `图片 · ${openImageMeta.width || '?'}×${openImageMeta.height || '?'} · ${formatBytes(openImageMeta.bytes || 0)}`;
      return;
    }
    if (openKind === 'zip' && openZipData) {
      metaEl.textContent = `ZIP 压缩包 · 共 ${openZipData.count || 0} 项 · ${formatBytes(openZipData.totalBytes || 0)}`;
      return;
    }
    const lineCount = openContent ? openContent.split('\n').length : 0;
    const charCount = openContent.length;
    const lang = guessLang(openPath);
    const dirtyTag = openDirty ? ' · 未保存' : '';
    metaEl.textContent = `${lang.toUpperCase()} · ${lineCount} 行 · ${charCount} 字符${dirtyTag}`;
  }

  function renderEditorView() {
    $('fm-edit-name').textContent = openPath;
    const isTextLike = openKind === 'text' || openKind === 'markdown';
    const isMd = openKind === 'markdown';

    $('fm-copy-content').hidden = !isTextLike;
    $('fm-toggle-edit').hidden = !isTextLike;
    $('fm-md-mode').hidden = !isMd || viewMode === 'edit';
    $('fm-find-wrap').hidden = !isTextLike || viewMode === 'edit' || (isMd && viewMode === 'preview');
    $('fm-save').hidden = !isTextLike || viewMode !== 'edit';
    $('fm-toggle-edit').textContent = viewMode === 'edit' ? '完成' : '编辑';
    if (isMd) {
      $('fm-md-mode').textContent = viewMode === 'preview' ? '源码' : '渲染';
    }

    viewerEl.hidden = true;
    mdPreviewEl.hidden = true;
    imgPreviewEl.hidden = true;
    zipPreviewEl.hidden = true;
    textareaEl.hidden = true;

    updateEditorMeta();

    if (openKind === 'image') {
      imgPreviewEl.hidden = false;
      const src = openImageMeta?.src || '';
      imgPreviewEl.innerHTML = src
        ? `<img class="ws-img-stage" src="${escapeHtml(src)}" alt="${escapeHtml(openPath)}">`
        : '<div class="ws-empty">图片加载失败</div>';
      return;
    }

    if (openKind === 'zip') {
      zipPreviewEl.hidden = false;
      const zEntries = Array.isArray(openZipData?.entries) ? openZipData.entries : [];
      zipPreviewEl.innerHTML = `
        <div class="ws-zip-head">
          <div>
            <strong>${escapeHtml(openPath.split('/').pop() || openPath)}</strong>
            <div class="ws-card-meta">包含 ${openZipData?.count || zEntries.length} 个条目（展示前 300 项）</div>
          </div>
          <button type="button" class="ws-icon-pill is-primary" id="fm-unzip-btn">解压到当前目录</button>
        </div>
        <div class="ws-zip-list">
          ${zEntries.map((ze) => `
            <div class="ws-zip-row">
              <span class="ws-zip-name">${escapeHtml(ze.name)}</span>
              <span class="ws-zip-size">${ze.directory ? '目录' : formatBytes(ze.bytes)}</span>
            </div>
          `).join('') || '<div class="ws-empty">压缩包为空</div>'}
        </div>
      `;
      zipPreviewEl.querySelector('#fm-unzip-btn')?.addEventListener('click', async () => {
        try {
          notify?.('正在解压…');
          const res = await native('file.unzip', { project: getProject(), path: openPath });
          notify?.(`已解压 ${res?.extracted || 0} 项到 ${res?.dest || '目标目录'}`);
          const dest = res?.dest || currentDir;
          closeEditor();
          await refresh(dest);
        } catch (err) {
          notify?.(err?.message || '解压失败');
        }
      });
      return;
    }

    if (viewMode === 'edit') {
      textareaEl.hidden = false;
      textareaEl.value = openContent;
      return;
    }

    if (isMd && viewMode === 'preview') {
      mdPreviewEl.hidden = false;
      mdPreviewEl.innerHTML = renderMarkdown(openContent || '_（空文档）_');
      return;
    }

    // Source code view with optional in-file search highlight
    viewerEl.hidden = false;
    const lang = guessLang(openPath);
    const q = findQuery.trim().toLowerCase();
    const rawLines = openContent.split('\n');
    let matchCount = 0;
    const html = highlightCode(openContent, lang);
    const hiLines = html.split('\n');
    viewerEl.innerHTML = `<pre class="ws-code-pre">${hiLines.map((ln, idx) => {
      const hit = q && (rawLines[idx] || '').toLowerCase().includes(q);
      if (hit) matchCount++;
      return `<div class="ws-code-line${hit ? ' is-match' : ''}"><span class="ws-ln">${idx + 1}</span><span class="ws-lc">${ln || ' '}</span></div>`;
    }).join('')}</pre>`;
    const countEl = $('fm-find-count');
    if (countEl) countEl.textContent = q ? `${matchCount} 行` : '';
  }

  async function openFile(path) {
    const cleanPath = String(path || '').replace(/^\/+/, '');
    const ext = getExt(cleanPath);
    openDirty = false;
    findQuery = '';
    if ($('fm-find-input')) $('fm-find-input').value = '';
    openImageMeta = null;
    openZipData = null;

    if (IMAGE_EXTS.has(ext)) {
      try {
        const att = await native('file.attachment', { project: getProject(), path: cleanPath });
        if (!att?.image) throw new Error('无法解码图片文件');
        let src = att.url || '';
        if (!src && att.id) {
          const data = await native('media.data', { id: att.id });
          src = typeof data === 'string' ? data : (data?.dataUrl || '');
        }
        openPath = cleanPath;
        openKind = 'image';
        openContent = '';
        openImageMeta = { src, width: att.width, height: att.height, bytes: att.bytes };
        viewMode = 'preview';
        syncScopeUI();
        renderEditorView();
        return;
      } catch (e) {
        notify?.(e?.message || '无法预览图片');
        return;
      }
    }

    if (ext === 'zip') {
      try {
        const res = await native('file.zip_list', { project: getProject(), path: cleanPath });
        openPath = cleanPath;
        openKind = 'zip';
        openContent = '';
        openZipData = res;
        viewMode = 'preview';
        syncScopeUI();
        renderEditorView();
        return;
      } catch (e) {
        notify?.(e?.message || '无法读取压缩包内容');
        return;
      }
    }

    try {
      const res = await native('file.read', { project: getProject(), path: cleanPath, offset: 0, limit: 262144 });
      openPath = cleanPath;
      openKind = MARKDOWN_EXTS.has(ext) ? 'markdown' : 'text';
      openContent = String(res?.content ?? '');
      viewMode = openKind === 'markdown' ? 'preview' : 'source';
      syncScopeUI();
      renderEditorView();
      if (res?.truncated) notify?.('文件较大，当前仅加载前 256 KB');
    } catch (e) {
      notify?.(e?.message || '无法读取该文件（可能为二进制文件）');
    }
  }

  function closeEditor() {
    openPath = '';
    openKind = 'text';
    openContent = '';
    openDirty = false;
    openImageMeta = null;
    openZipData = null;
    viewMode = 'preview';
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
      selectMode = false;
      selectedPaths.clear();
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

  $('ws-sort-select')?.addEventListener('change', (e) => {
    sortBy = e.target.value || 'name';
    renderList();
  });

  $('fm-select-toggle')?.addEventListener('click', () => {
    selectMode = !selectMode;
    if (!selectMode) selectedPaths.clear();
    renderList();
  });
  $('ws-batch-exit')?.addEventListener('click', () => {
    selectMode = false;
    selectedPaths.clear();
    renderList();
  });
  $('ws-batch-all')?.addEventListener('click', () => {
    const q = searchQuery.trim().toLowerCase();
    const visible = (q ? entries.filter((e) => String(e.name || '').toLowerCase().includes(q)) : entries)
      .map((item) => (currentDir ? `${currentDir}/${item.name}` : item.name));
    const allSelected = visible.length > 0 && visible.every((p) => selectedPaths.has(p));
    if (allSelected) visible.forEach((p) => selectedPaths.delete(p));
    else visible.forEach((p) => selectedPaths.add(p));
    renderList();
  });
  $('ws-batch-del')?.addEventListener('click', async () => {
    const targets = [...selectedPaths];
    if (!targets.length) { notify?.('请先选择要删除的条目'); return; }
    const ok = await showInlineConfirm(`确定删除已选的 ${targets.length} 个项目吗？此操作不可撤销。`);
    if (!ok) return;
    let done = 0;
    for (const t of targets) {
      try {
        await native('file.delete', { project: getProject(), path: t });
        done++;
      } catch {}
    }
    selectedPaths.clear();
    selectMode = false;
    notify?.(`已删除 ${done} 项`);
    await refresh(currentDir);
  });

  listEl.addEventListener('click', async (e) => {
    const refBtn = e.target.closest('[data-ref]');
    if (refBtn) {
      e.stopPropagation();
      const target = decodeURIComponent(refBtn.dataset.ref || '');
      if (target) onReferenceFile?.(target);
      return;
    }
    const renBtn = e.target.closest('[data-ren]');
    if (renBtn) {
      e.stopPropagation();
      const from = decodeURIComponent(renBtn.dataset.ren || '');
      if (!from) return;
      const baseName = from.split('/').pop() || from;
      const parentDir = from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : '';
      const nextName = await showInlinePrompt(`重命名「${baseName}」`, baseName, '输入新名称');
      if (!nextName || !nextName.trim() || nextName.trim() === baseName) return;
      const to = parentDir ? `${parentDir}/${nextName.trim()}` : nextName.trim();
      try {
        await native('file.rename', { project: getProject(), from, to });
        notify?.('已重命名');
        await refresh(currentDir);
      } catch (err) {
        notify?.(err?.message || '重命名失败');
      }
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
      if (!target) return;
      const ok = await showInlineConfirm(`确定删除 ${target} 吗？此操作不可撤销。`);
      if (!ok) return;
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
    if (selectMode) {
      if (selectedPaths.has(target)) selectedPaths.delete(target);
      else selectedPaths.add(target);
      renderList();
      return;
    }
    if (card.dataset.dir === '1') {
      await refresh(target);
    } else {
      await openFile(target);
    }
  });

  $('fm-refresh').addEventListener('click', () => void refresh(currentDir));
  $('fm-import').addEventListener('click', () => onImport?.());
  $('fm-new-file').addEventListener('click', async () => {
    const name = await showInlinePrompt('新建文件', '', '例如 notes.md 或 src/app.js');
    if (!name || !name.trim()) return;
    const target = currentDir ? `${currentDir}/${name.trim()}` : name.trim();
    try {
      await native('file.write', { project: getProject(), path: target, content: '' });
      await refresh(currentDir);
      await openFile(target);
      viewMode = 'edit';
      renderEditorView();
      textareaEl.focus();
    } catch (e) {
      notify?.(e?.message || '新建文件失败');
    }
  });
  $('fm-new-dir').addEventListener('click', async () => {
    const name = await showInlinePrompt('新建文件夹', '', '输入文件夹名称');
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

  $('fm-close-edit').addEventListener('click', async () => {
    if (openDirty) {
      const ok = await showInlineConfirm('当前文件有未保存的更改，确定离开吗？', '放弃更改', true);
      if (!ok) return;
    }
    closeEditor();
    void refresh(currentDir);
  });
  $('fm-copy-path').addEventListener('click', async () => {
    if (!openPath) return;
    const ok = await copyText(openPath);
    notify?.(ok ? '已复制文件路径' : '复制失败');
  });
  $('fm-copy-content').addEventListener('click', async () => {
    const text = viewMode === 'edit' ? textareaEl.value : openContent;
    const ok = await copyText(text);
    notify?.(ok ? '已复制文件内容' : '复制失败');
  });
  $('fm-edit-ref').addEventListener('click', () => {
    if (openPath) onReferenceFile?.(openPath);
  });
  $('fm-md-mode').addEventListener('click', () => {
    if (openKind !== 'markdown') return;
    viewMode = viewMode === 'preview' ? 'source' : 'preview';
    renderEditorView();
  });
  $('fm-toggle-edit').addEventListener('click', () => {
    if (viewMode === 'edit') {
      openContent = textareaEl.value;
      viewMode = openKind === 'markdown' ? 'preview' : 'source';
    } else {
      viewMode = 'edit';
    }
    renderEditorView();
    if (viewMode === 'edit') textareaEl.focus();
  });
  $('fm-find-input')?.addEventListener('input', (e) => {
    findQuery = e.target.value || '';
    renderEditorView();
  });
  textareaEl.addEventListener('input', () => {
    openDirty = true;
    openContent = textareaEl.value;
    updateEditorMeta();
  });
  $('fm-save').addEventListener('click', async () => {
    if (!openPath) return;
    try {
      openContent = textareaEl.value;
      await native('file.write', { project: getProject(), path: openPath, content: openContent });
      openDirty = false;
      updateEditorMeta();
      notify?.('文件已保存');
    } catch (e) {
      notify?.(e?.message || '保存失败');
    }
  });
  $('fm-export').addEventListener('click', () => { if (openPath) onExport?.(openPath); });
  $('fm-delete').addEventListener('click', async () => {
    if (!openPath) return;
    const ok = await showInlineConfirm(`确定删除 ${openPath} 吗？此操作不可撤销。`);
    if (!ok) return;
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
