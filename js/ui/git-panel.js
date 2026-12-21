// Lightweight Git visual panel inside Inkvoy Workspace.
// Supports status, inline diff, stage/unstage, AI commit message generation, commit, push/pull, and branch switching.

import { svgIcon } from './icons.js';
import { escapeHtml } from './sanitize.js';
import { renderCodeLines } from './chat-markdown.js';

function shQuote(str) {
  return "'" + String(str ?? '').replace(/'/g, "'\\''") + "'";
}

export function parseGitStatusPorcelain(raw) {
  const lines = String(raw || '').replace(/\r\n/g, '\n').split('\n').filter(Boolean);
  let branch = '';
  let ahead = 0;
  let behind = 0;
  const files = [];
  for (const line of lines) {
    if (line.startsWith('## ')) {
      const head = line.slice(3).trim();
      const bMatch = /^([^\s.]+)/.exec(head);
      if (bMatch) branch = bMatch[1];
      const aMatch = /ahead (\d+)/.exec(head);
      const bhMatch = /behind (\d+)/.exec(head);
      if (aMatch) ahead = Number(aMatch[1]) || 0;
      if (bhMatch) behind = Number(bhMatch[1]) || 0;
      continue;
    }
    if (line.length < 4) continue;
    const x = line[0];
    const y = line[1];
    let filePath = line.slice(3).trim();
    if (filePath.includes(' -> ')) filePath = filePath.split(' -> ').pop().trim();
    if (filePath.startsWith('"') && filePath.endsWith('"')) filePath = filePath.slice(1, -1);
    const untracked = x === '?' && y === '?';
    const staged = !untracked && x !== ' ';
    const unstaged = untracked || y !== ' ';
    const code = untracked ? '?' : (x !== ' ' ? x : y);
    files.push({ path: filePath, x, y, code, staged, unstaged, untracked });
  }
  return { branch, ahead, behind, files };
}

export function mountGitPanel(container, { native, getProject, getSessionDir, generateCommitMessage, notify }) {
  let busy = false;
  let scope = 'root'; // 'root' | 'session'
  let isRepo = true;
  let state = { branch: '', ahead: 0, behind: 0, files: [] };
  let branches = [];
  let expandedPath = '';
  let expandedDiff = '';
  let consoleOut = '';

  container.innerHTML = `
    <div class="ws-git-shell">
      <div class="ws-git-head">
        <div class="ws-git-branch-row">
          <span class="ws-git-branch-pill" id="git-branch-pill">${svgIcon('layers', 'ic xs')}<strong id="git-branch-name">检测中…</strong></span>
          <span class="ws-git-sync-meta" id="git-sync-meta"></span>
          <span class="grow"></span>
          <button type="button" class="ws-icon-pill" id="git-btn-refresh" aria-label="刷新状态">${svgIcon('refresh', 'ic xs')}</button>
        </div>
        <div class="ws-git-actions-row">
          <button type="button" class="ws-icon-pill" id="git-btn-pull">拉取 Pull</button>
          <button type="button" class="ws-icon-pill" id="git-btn-push">推送 Push</button>
          <button type="button" class="ws-icon-pill" id="git-btn-stage-all">全部暂存</button>
          <select id="git-branch-select" class="ws-git-select" aria-label="切换分支"></select>
        </div>
      </div>

      <div class="ws-git-empty" id="git-no-repo" hidden>
        <div class="ws-git-empty-title">当前工作区还不是 Git 仓库</div>
        <div class="ws-git-empty-sub">初始化后可查看改动 Diff、暂存文件、AI 生成提交说明并推送到远程。</div>
        <button type="button" class="ws-icon-pill is-primary" id="git-btn-init">初始化 Git 仓库 (git init)</button>
      </div>

      <div class="ws-git-body" id="git-repo-body">
        <div class="ws-git-commit-card">
          <textarea id="git-commit-msg" class="ws-git-textarea" rows="2" placeholder="输入提交说明，或点击下方 AI 自动生成…"></textarea>
          <div class="ws-git-commit-bar">
            <button type="button" class="ws-icon-pill" id="git-btn-ai-msg">${svgIcon('spark', 'ic xs')}<span>AI 生成提交说明</span></button>
            <span class="grow"></span>
            <button type="button" class="ws-icon-pill is-primary" id="git-btn-commit">提交 Commit</button>
          </div>
        </div>

        <div class="ws-git-section-head">
          <span>变更文件</span>
          <span id="git-change-count">0</span>
        </div>
        <div class="ws-git-file-list" id="git-file-list"></div>

        <div class="ws-tc-console-card" id="git-console-wrap" hidden>
          <div class="ws-tc-console-head">
            <span>Git 输出</span>
            <button type="button" class="ws-link-btn" id="git-console-clear">收起</button>
          </div>
          <pre class="ws-tc-console" id="git-console"></pre>
        </div>
      </div>
    </div>
  `;

  const $ = (id) => container.querySelector('#' + id);

  async function runGit(cmd, timeout = 60) {
    const cwd = scope === 'session' ? (getSessionDir?.() || '') : '';
    const res = await native('tool.execute', {
      id: 'git-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      project: getProject(),
      name: 'terminal',
      args: { command: cmd, ...(cwd ? { cwd } : {}), timeout_seconds: timeout },
    });
    const stdout = String(res?.stdout || '');
    const stderr = String(res?.stderr || '');
    const ok = res?.ok !== false && Number(res?.exitCode ?? 0) === 0;
    return { ok, stdout, stderr, out: [stdout, stderr].filter(Boolean).join('\n').trim() };
  }

  function setBusy(v) {
    busy = v;
    container.querySelectorAll('button, select').forEach((el) => { el.disabled = v; });
  }

  function showConsole(text) {
    consoleOut = text;
    if ($('git-console')) $('git-console').textContent = text;
    if ($('git-console-wrap')) $('git-console-wrap').hidden = !text;
  }

  function render() {
    $('git-no-repo').hidden = isRepo;
    $('git-repo-body').hidden = !isRepo;
    $('git-branch-name').textContent = isRepo ? (state.branch || 'HEAD') : '未初始化';
    const meta = [];
    if (state.ahead > 0) meta.push(`领先 ${state.ahead}`);
    if (state.behind > 0) meta.push(`落后 ${state.behind}`);
    $('git-sync-meta').textContent = meta.join(' · ');

    const sel = $('git-branch-select');
    if (sel) {
      sel.hidden = !isRepo || !branches.length;
      sel.innerHTML = branches.map((b) =>
        `<option value="${escapeHtml(b)}"${b === state.branch ? ' selected' : ''}>${escapeHtml(b)}</option>`
      ).join('');
    }

    $('git-change-count').textContent = String(state.files.length);
    const listEl = $('git-file-list');
    if (!state.files.length) {
      listEl.innerHTML = '<div class="ws-empty">工作区干净，暂无未提交改动</div>';
      return;
    }

    listEl.innerHTML = state.files.map((f) => {
      const badgeCls = f.code === 'A' || f.code === '?' ? 'is-add' : f.code === 'D' ? 'is-del' : 'is-mod';
      const isOpen = expandedPath === f.path;
      const diffHtml = isOpen
        ? `<div class="ws-git-diff-box">${expandedDiff ? `<div class="code-pre">${renderCodeLines(expandedDiff, 'diff')}</div>` : '<div class="ws-git-diff-empty">（新文件或无文本 Diff）</div>'}</div>`
        : '';
      return `
        <div class="ws-git-file-card${isOpen ? ' is-open' : ''}">
          <div class="ws-git-file-row">
            <span class="ws-git-badge ${badgeCls}">${escapeHtml(f.code)}</span>
            <button type="button" class="ws-git-file-btn" data-git-diff="${encodeURIComponent(f.path)}">
              <span class="ws-git-file-path">${escapeHtml(f.path)}</span>
              <span class="ws-git-file-state">${f.staged ? '已暂存' : '未暂存'}</span>
            </button>
            <button type="button" class="ws-icon-pill" data-git-stage="${encodeURIComponent(f.path)}" data-staged="${f.staged ? '1' : '0'}">${f.staged ? '撤暂存' : '暂存'}</button>
          </div>
          ${diffHtml}
        </div>
      `;
    }).join('');
  }

  async function refresh(silent = false) {
    if (busy) return;
    setBusy(true);
    try {
      const check = await runGit('git rev-parse --is-inside-work-tree 2>/dev/null');
      if (!check.ok || !check.stdout.trim().includes('true')) {
        isRepo = false;
        state = { branch: '', ahead: 0, behind: 0, files: [] };
        branches = [];
        render();
        return;
      }
      isRepo = true;
      const st = await runGit('git status --porcelain=v1 -b');
      state = parseGitStatusPorcelain(st.stdout);
      const br = await runGit("git branch --format='%(refname:short)'");
      branches = br.ok ? br.stdout.split('\n').map((x) => x.trim()).filter(Boolean) : [];
      if (expandedPath && !state.files.some((f) => f.path === expandedPath)) {
        expandedPath = '';
        expandedDiff = '';
      }
      render();
      if (!silent) notify?.('Git 状态已刷新');
    } catch (e) {
      if (!silent) notify?.(e?.message || '读取 Git 状态失败');
    } finally {
      setBusy(false);
    }
  }

  $('git-btn-refresh').addEventListener('click', () => void refresh(false));
  $('git-console-clear').addEventListener('click', () => showConsole(''));

  $('git-btn-init').addEventListener('click', async () => {
    setBusy(true);
    try {
      const r = await runGit('git init');
      showConsole(`$ git init\n${r.out || '已初始化'}`);
      notify?.(r.ok ? '已初始化 Git 仓库' : '初始化失败');
    } finally {
      setBusy(false);
      void refresh(true);
    }
  });

  $('git-btn-stage-all').addEventListener('click', async () => {
    setBusy(true);
    try {
      const r = await runGit('git add -A');
      if (!r.ok) showConsole(`$ git add -A\n${r.out}`);
      notify?.(r.ok ? '已暂存全部改动' : '暂存失败');
    } finally {
      setBusy(false);
      void refresh(true);
    }
  });

  $('git-btn-pull').addEventListener('click', async () => {
    setBusy(true);
    try {
      const r = await runGit('git pull --ff-only', 90);
      showConsole(`$ git pull --ff-only\n${r.out || '完成'}`);
      notify?.(r.ok ? '已拉取最新代码' : 'Pull 失败，请查看输出');
    } finally {
      setBusy(false);
      void refresh(true);
    }
  });

  $('git-btn-push').addEventListener('click', async () => {
    setBusy(true);
    try {
      const r = await runGit('git push', 90);
      showConsole(`$ git push\n${r.out || '已推送'}`);
      notify?.(r.ok ? '推送成功' : 'Push 失败，请查看输出');
    } finally {
      setBusy(false);
      void refresh(true);
    }
  });

  $('git-branch-select').addEventListener('change', async (e) => {
    const target = e.target.value;
    if (!target || target === state.branch) return;
    setBusy(true);
    try {
      const r = await runGit(`git checkout ${shQuote(target)}`);
      showConsole(`$ git checkout ${target}\n${r.out || '已切换'}`);
      notify?.(r.ok ? `已切换到分支 ${target}` : '切换分支失败');
    } finally {
      setBusy(false);
      void refresh(true);
    }
  });

  $('git-btn-ai-msg').addEventListener('click', async () => {
    if (!generateCommitMessage) {
      notify?.('当前未配置可用模型');
      return;
    }
    setBusy(true);
    try {
      let d = await runGit('git diff --cached --stat && git diff --cached');
      if (!d.stdout.trim()) d = await runGit('git status --short && git diff');
      const snippet = d.stdout.trim().slice(0, 6000);
      if (!snippet) {
        notify?.('当前没有可分析的代码改动');
        return;
      }
      notify?.('正在让 AI 生成提交说明…');
      const msg = await generateCommitMessage(snippet);
      if (msg && msg.trim()) {
        $('git-commit-msg').value = msg.trim().replace(/^["'`]+|["'`]+$/g, '');
        notify?.('已生成提交说明');
      } else {
        notify?.('未能生成提交说明，请手动输入');
      }
    } catch (e) {
      notify?.(e?.message || '生成提交说明失败');
    } finally {
      setBusy(false);
    }
  });

  $('git-btn-commit').addEventListener('click', async () => {
    const msg = ($('git-commit-msg')?.value || '').trim();
    if (!msg) {
      notify?.('请先输入提交说明或点击 AI 生成');
      return;
    }
    setBusy(true);
    try {
      const hasStaged = state.files.some((f) => f.staged);
      if (!hasStaged) await runGit('git add -A');
      const r = await runGit(`git commit -m ${shQuote(msg)}`);
      showConsole(`$ git commit\n${r.out || '已提交'}`);
      if (r.ok) {
        $('git-commit-msg').value = '';
        notify?.('提交成功');
      } else {
        notify?.('提交失败，请查看输出');
      }
    } finally {
      setBusy(false);
      void refresh(true);
    }
  });

  $('git-file-list').addEventListener('click', async (e) => {
    const stageBtn = e.target.closest('[data-git-stage]');
    if (stageBtn) {
      const p = decodeURIComponent(stageBtn.dataset.gitStage || '');
      const isStaged = stageBtn.dataset.staged === '1';
      setBusy(true);
      try {
        const cmd = isStaged ? `git reset HEAD -- ${shQuote(p)}` : `git add -- ${shQuote(p)}`;
        const r = await runGit(cmd);
        if (!r.ok) showConsole(`$ ${cmd}\n${r.out}`);
      } finally {
        setBusy(false);
        void refresh(true);
      }
      return;
    }
    const diffBtn = e.target.closest('[data-git-diff]');
    if (diffBtn) {
      const p = decodeURIComponent(diffBtn.dataset.gitDiff || '');
      if (expandedPath === p) {
        expandedPath = '';
        expandedDiff = '';
        render();
        return;
      }
      setBusy(true);
      try {
        let r = await runGit(`git diff -- ${shQuote(p)}`);
        if (!r.stdout.trim()) r = await runGit(`git diff --cached -- ${shQuote(p)}`);
        expandedPath = p;
        expandedDiff = r.stdout.trim().slice(0, 12000);
        render();
      } finally {
        setBusy(false);
      }
    }
  });

  return {
    refresh,
    setScope(nextScope) {
      scope = nextScope === 'session' ? 'session' : 'root';
    },
  };
}
