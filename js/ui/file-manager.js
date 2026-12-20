// Upgraded File Manager with breadcrumbs, instant filter, custom SVG icons,
// inline syntax-highlighted preview, and create/edit/delete/mkdir operations.

import { svgIcon, fileIconName } from './icons.js';
import { escapeHtml, renderCodeLines, normalizeLang } from './syntax.js';

const formatBytes = (n) => {
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(2)} MB`;
};

export function createFileManager({ pageEl, native, getProject, notify, onImport, onExport }) {
  let dir = '';
  let entries = [];
  let filter = '';
  let openPath = '';
  let openContent = '';
  let editMode = false;
  let dirty = false;

  pageEl.innerHTML = `
    <div class="fm-toolbar">
      <div class="fm-crumbs" id="fm-crumbs"></div>
      <div class="fm-search">${svgIcon('search', 'ic sm')}<input id="fm-filter" type="search" placeholder="筛选文件…"></div>
      <button type="button" class="icon-btn" id="fm-new-file" title="新建文件">${svgIcon('plus', 'ic')}</button>
      <button type="button" class="icon-btn" id="fm-new-dir" title="新建文件夹">${svgIcon('folderPlus', 'ic')}</button>
      <button type="button" class="icon-btn" id="fm-import" title="导入文件">${svgIcon('download', 'ic')}</button>
      <button type="button" class="icon-btn" id="fm-refresh" title="刷新">${svgIcon('refresh', 'ic')}</button>
    </div>
    <div class="fm-body" id="fm-body"></div>
  `;

  const crumbsEl = pageEl.querySelector('#fm-crumbs');
  const filterEl = pageEl.querySelector('#fm-filter');
  const bodyEl = pageEl.querySelector('#fm-body');

  function renderCrumbs() {
    const parts = dir ? dir.split('/').filter(Boolean) : [];
    const html = [`<button type="button" class="fm-crumb" data-dir="">工作区</button>`];
    let acc = '';
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      html.push(`<span>/</span><button type="button" class="fm-crumb" data-dir="${escapeHtml(acc)}">${escapeHtml(part)}</button>`);
    }
    crumbsEl.innerHTML = html.join('');
  }

  function renderList() {
    renderCrumbs();
    const q = filter.trim().toLowerCase();
    const visible = entries.filter((e) => !q || e.name.toLowerCase().includes(q));
    if (!visible.length) {
      bodyEl.innerHTML = `<div class="card"><p>${q ? '没有匹配的文件' : '当前目录为空，可新建文件或让 AI 创建项目文件。'}</p></div>`;
      return;
    }
    bodyEl.innerHTML = `<div class="fm-list">${visible.map((entry) => {
      const fullPath = dir ? `${dir}/${entry.name}` : entry.name;
      const iconName = fileIconName(entry.name, entry.directory);
      const meta = entry.directory ? '文件夹' : formatBytes(entry.bytes);
      return (
        `<div class="fm-row">` +
        `<button type="button" class="fm-row-main" data-entry-path="${escapeHtml(fullPath)}" data-entry-dir="${entry.directory ? '1' : '0'}">` +
        `${svgIcon(iconName, 'ic')}` +
        `<span class="fm-row-name">${escapeHtml(entry.name)}</span>` +
        `<span class="grow"></span>` +
        `<span class="fm-row-meta">${escapeHtml(meta)}</span>` +
        `</button>` +
        `<button type="button" class="icon-btn" data-delete-path="${escapeHtml(fullPath)}" title="删除">${svgIcon('trash', 'ic sm')}</button>` +
        `</div>`
      );
    }).join('')}</div>`;
  }

  function renderViewer() {
    renderCrumbs();
    const lang = normalizeLang('', openPath);
    bodyEl.innerHTML = `
      <div class="fm-viewer">
        <div class="fm-viewer-head">
          <button type="button" class="btn" id="fm-back">${svgIcon('arrowLeft', 'ic sm')}<span>返回列表</span></button>
          <strong style="font-family:var(--font-mono);font-size:13px">${escapeHtml(openPath)}</strong>
          <span class="grow"></span>
          <button type="button" class="btn" id="fm-toggle-edit">${svgIcon(editMode ? 'eye' : 'edit', 'ic sm')}<span>${editMode ? '高亮预览' : '编辑'}</span></button>
          ${editMode ? `<button type="button" class="btn primary" id="fm-save">${svgIcon('check', 'ic sm')}<span>保存</span></button>` : ''}
          <button type="button" class="btn" id="fm-export">${svgIcon('download', 'ic sm')}<span>导出</span></button>
        </div>
        ${editMode
          ? `<textarea class="fm-editor-area" id="fm-editor">${escapeHtml(openContent)}</textarea>`
          : `<div class="code-card"><div class="code-head">${svgIcon(fileIconName(openPath), 'ic sm')}<span class="code-lang">${escapeHtml(lang)}</span></div><div class="code-pre">${renderCodeLines(openContent, lang, openPath)}</div></div>`
        }
      </div>
    `;

    bodyEl.querySelector('#fm-back')?.addEventListener('click', () => {
      if (dirty && !confirm('有未保存修改，确定放弃吗？')) return;
      openPath = ''; editMode = false; dirty = false;
      renderList();
    });
    bodyEl.querySelector('#fm-toggle-edit')?.addEventListener('click', () => {
      if (editMode) {
        const ta = bodyEl.querySelector('#fm-editor');
        if (ta) openContent = ta.value;
      }
      editMode = !editMode;
      renderViewer();
    });
    bodyEl.querySelector('#fm-editor')?.addEventListener('input', (e) => {
      openContent = e.target.value;
      dirty = true;
    });
    bodyEl.querySelector('#fm-save')?.addEventListener('click', async () => {
      try {
        await native('file.write', { project: getProject(), path: openPath, content: openContent });
        dirty = false;
        notify?.('文件已保存');
        editMode = false;
        renderViewer();
      } catch (err) {
        notify?.(err?.message || '保存失败');
      }
    });
    bodyEl.querySelector('#fm-export')?.addEventListener('click', () => onExport?.(openPath));
  }

  async function refresh() {
    try {
      const res = await native('file.list', { project: getProject(), path: dir });
      entries = Array.isArray(res?.entries) ? res.entries : [];
      if (!openPath) renderList();
    } catch (err) {
      notify?.(err?.message || '读取目录失败');
    }
  }

  async function openFile(path) {
    try {
      const res = await native('file.read', { project: getProject(), path, limit: 1048576 });
      openPath = path;
      openContent = res?.content || '';
      editMode = false;
      dirty = false;
      dir = path.includes('/') ? path.split('/').slice(0, -1).join('/') : '';
      renderViewer();
    } catch (err) {
      notify?.(err?.message || '无法打开该文件');
    }
  }

  crumbsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dir]');
    if (!btn) return;
    dir = btn.dataset.dir || '';
    openPath = '';
    void refresh();
  });

  filterEl.addEventListener('input', () => {
    filter = filterEl.value;
    if (!openPath) renderList();
  });

  bodyEl.addEventListener('click', async (e) => {
    const del = e.target.closest('[data-delete-path]');
    if (del) {
      const target = del.dataset.deletePath;
      try {
        await native('file.delete', { project: getProject(), path: target });
        notify?.('已删除 ' + target);
        await refresh();
      } catch (err) {
        notify?.(err?.message || '删除失败');
      }
      return;
    }
    const row = e.target.closest('[data-entry-path]');
    if (!row) return;
    const p = row.dataset.entryPath;
    if (row.dataset.entryDir === '1') {
      dir = p;
      await refresh();
    } else {
      await openFile(p);
    }
  });

  pageEl.querySelector('#fm-refresh')?.addEventListener('click', () => void refresh());
  pageEl.querySelector('#fm-import')?.addEventListener('click', () => onImport?.());
  pageEl.querySelector('#fm-new-file')?.addEventListener('click', async () => {
    const name = prompt('输入新文件名（如 notes.md 或 src/app.js）');
    if (!name || !name.trim()) return;
    const target = dir ? `${dir}/${name.trim()}` : name.trim();
    try {
      await native('file.write', { project: getProject(), path: target, content: '' });
      await openFile(target);
      editMode = true;
      renderViewer();
    } catch (err) {
      notify?.(err?.message || '创建文件失败');
    }
  });
  pageEl.querySelector('#fm-new-dir')?.addEventListener('click', async () => {
    const name = prompt('输入新文件夹名称');
    if (!name || !name.trim()) return;
    const target = dir ? `${dir}/${name.trim()}` : name.trim();
    try {
      await native('file.mkdir', { project: getProject(), path: target });
      await refresh();
    } catch (err) {
      notify?.(err?.message || '创建目录失败');
    }
  });

  return { refresh, openFile, isDirty: () => dirty };
}
