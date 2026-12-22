#!/usr/bin/env node
// Inkvoy Cross-Platform Desktop Host (Windows / macOS / Linux)
// Zero third-party dependencies: reuses Inkvoy's existing WebView UI + bridges local files, shell, Git, and API proxy.

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(REPO_ROOT, 'app', 'src', 'main', 'assets');
const WORKSPACE_ROOT = path.resolve(process.env.INKVOY_WORKSPACE || process.cwd());
const DATA_DIR = path.join(os.homedir(), '.inkvoy-desktop');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const PORT = Number(process.env.PORT || 8788);
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

function safeResolve(base, rel = '.') {
  const target = path.resolve(base, String(rel || '.'));
  if (!target.startsWith(base)) {
    throw new Error('路径越界：仅允许访问工作区目录内文件');
  }
  return target;
}

async function runShell(command, cwd = WORKSPACE_ROOT, timeout = 30000) {
  const isWin = process.platform === 'win32';
  const bin = isWin ? 'cmd.exe' : '/bin/sh';
  const args = isWin ? ['/d', '/s', '/c', command] : ['-lc', command];
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      cwd,
      timeout,
      maxBuffer: 4 * 1024 * 1024,
    });
    return { ok: true, exitCode: 0, stdout: String(stdout || ''), stderr: String(stderr || '') };
  } catch (err) {
    return {
      ok: false,
      exitCode: typeof err.code === 'number' ? err.code : 1,
      stdout: String(err.stdout || ''),
      stderr: String(err.stderr || err.message || ''),
    };
  }
}

async function handleInvoke(op, arg = {}) {
  switch (op) {
    case 'project.ensure':
      return { ok: true, root: WORKSPACE_ROOT };
    case 'env.status':
      return { ok: true, ready: true, platform: process.platform, workspace: WORKSPACE_ROOT };
    case 'file.list': {
      const dir = safeResolve(WORKSPACE_ROOT, arg.path || '.');
      const entries = await fs.readdir(dir, { withFileTypes: true });
      return {
        ok: true,
        entries: entries.map((e) => ({
          name: e.name,
          type: e.isDirectory() ? 'dir' : 'file',
          path: path.relative(WORKSPACE_ROOT, path.join(dir, e.name)),
        })),
      };
    }
    case 'file.read': {
      const target = safeResolve(WORKSPACE_ROOT, arg.path);
      const content = await fs.readFile(target, 'utf8');
      return { ok: true, path: arg.path, content };
    }
    case 'file.write': {
      const target = safeResolve(WORKSPACE_ROOT, arg.path);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, String(arg.content ?? ''), 'utf8');
      return { ok: true, path: arg.path, bytes: Buffer.byteLength(String(arg.content ?? ''), 'utf8') };
    }
    case 'file.delete': {
      const target = safeResolve(WORKSPACE_ROOT, arg.path);
      await fs.rm(target, { recursive: true, force: true });
      return { ok: true };
    }
    case 'tool.execute': {
      const name = String(arg.name || '');
      const params = arg.arguments || {};
      if (name === 'read_file') return handleInvoke('file.read', { path: params.path });
      if (name === 'write_file') return handleInvoke('file.write', { path: params.path, content: params.content });
      if (name === 'list_files') return handleInvoke('file.list', { path: params.path || '.' });
      if (name === 'terminal') return runShell(String(params.command || ''), WORKSPACE_ROOT);
      return { ok: false, error: `Desktop host 暂未实现工具：${name}` };
    }
    case 'git.status':
      return runShell('git status --porcelain=v1 -b', WORKSPACE_ROOT);
    case 'git.diff':
      return runShell('git diff --stat', WORKSPACE_ROOT);
    default:
      return { ok: false, error: `Desktop host 不支持的原生调用：${op}` };
  }
}

const DESKTOP_BRIDGE_JS = `(() => {
  if (window.NativeBridge) return;
  let cachedState = '';
  try {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', '/api/state', false);
    xhr.send(null);
    if (xhr.status === 200) cachedState = xhr.responseText || '';
  } catch {}

  window.NativeBridge = {
    isDesktopHost: true,
    loadState: () => cachedState,
    saveState: (raw) => {
      cachedState = String(raw || '');
      fetch('/api/state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: cachedState }).catch(() => {});
      return true;
    },
    invoke: (id, op, argJson) => {
      fetch('/api/invoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op, arg: argJson ? JSON.parse(argJson) : {} }),
      })
        .then((r) => r.json())
        .then((data) => window.__inkvoyNativeResult?.(id, true, JSON.stringify(data)))
        .catch((err) => window.__inkvoyNativeResult?.(id, false, String(err?.message || err)));
    },
    uiAction: () => {},
    uiLayout: () => {},
    fullscreen: () => false,
  };
})();`;

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

export function createDesktopServer() {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
      const p = url.pathname;

      if (p === '/__desktop_bridge.js') {
        res.writeHead(200, { 'Content-Type': MIME['.js'] });
        res.end(DESKTOP_BRIDGE_JS);
        return;
      }

      if (p === '/api/state' && req.method === 'GET') {
        let raw = '';
        try { raw = await fs.readFile(STATE_FILE, 'utf8'); } catch {}
        res.writeHead(200, { 'Content-Type': MIME['.json'] });
        res.end(raw);
        return;
      }

      if (p === '/api/state' && req.method === 'POST') {
        const body = await readBody(req);
        await fs.mkdir(DATA_DIR, { recursive: true });
        await fs.writeFile(STATE_FILE, body, 'utf8');
        res.writeHead(200, { 'Content-Type': MIME['.json'] });
        res.end('{"ok":true}');
        return;
      }

      if (p === '/api/invoke' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)) || '{}');
        const result = await handleInvoke(body.op, body.arg || {});
        res.writeHead(200, { 'Content-Type': MIME['.json'] });
        res.end(JSON.stringify(result));
        return;
      }

      if (p === '/' || p === '/index.html') {
        const htmlPath = path.join(ASSETS_DIR, 'studio.html');
        let html = await fs.readFile(htmlPath, 'utf8');
        html = html.replace('<head>', '<head>\n  <script src="/__desktop_bridge.js"></script>');
        res.writeHead(200, { 'Content-Type': MIME['.html'] });
        res.end(html);
        return;
      }

      const rel = p.replace(/^\/+/, '');
      const candidates = [
        path.resolve(ASSETS_DIR, rel),
        path.resolve(REPO_ROOT, rel),
      ];
      for (const file of candidates) {
        if (!file.startsWith(ASSETS_DIR) && !file.startsWith(REPO_ROOT)) continue;
        try {
          const stat = await fs.stat(file);
          if (stat.isFile()) {
            const ext = path.extname(file).toLowerCase();
            res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
            res.end(await fs.readFile(file));
            return;
          }
        } catch {}
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    } catch (err) {
      res.writeHead(500, { 'Content-Type': MIME['.json'] });
      res.end(JSON.stringify({ ok: false, error: err?.message || String(err) }));
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createDesktopServer();
  server.listen(PORT, HOST, () => {
    console.log(`Inkvoy Desktop Host running at http://${HOST}:${PORT}`);
    console.log(`Workspace: ${WORKSPACE_ROOT}`);
  });
}
