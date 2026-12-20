import { build, transform } from 'esbuild';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { OBSERVE_SCRIPT } from '../js/browser-observation.js';
import { ACTION_SCRIPT } from '../js/browser-actions.js';
import { SCRIPT_TEMPLATE } from '../js/browser-script.js';

const root = new URL('../', import.meta.url);
const production = !process.argv.includes('--debug');
const assets = new URL('app/src/main/assets/', root);
await mkdir(assets, { recursive: true });

const toPath = (rel) => new URL(rel, root).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const toOut = (name) => new URL(name, assets).pathname.replace(/^\/([A-Za-z]:)/, '$1');

// 1. Bundle engine + ocean UI (zero highlight.js, zero motion, zero radix-ui)
await build({
  entryPoints: [toPath('js/entry.js')],
  outfile: toOut('engine.bundle.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome120',
  minify: production,
  legalComments: 'eof',
  plugins: [{
    name: 'android-platform',
    setup(b) {
      b.onResolve({ filter: /^(?:node:crypto|node:fs\/promises|node:path|playwright)$/ }, () => ({
        path: toPath('js/platform.js'),
      }));
    },
  }],
});

await build({
  entryPoints: [toPath('js/compute-worker.js')],
  outfile: toOut('compute.worker.js'),
  bundle: true, format: 'iife', platform: 'browser', target: 'chrome120', minify: true, legalComments: 'eof',
});

await build({
  entryPoints: [toPath('js/mcp-worker.js')],
  outfile: toOut('mcp.worker.js'),
  bundle: true, format: 'iife', platform: 'browser', target: 'chrome120', minify: true, legalComments: 'eof',
});

// 2. Copy lean HTML shell & browser helper scripts
await writeFile(new URL('engine.html', assets), await readFile(new URL('js/ui/app.html', root)));
await writeFile(new URL('browser-observation.js', assets), OBSERVE_SCRIPT);
await writeFile(new URL('browser-actions.js', assets), ACTION_SCRIPT);
await writeFile(new URL('browser-script.js', assets), SCRIPT_TEMPLATE);

// 3. Compile single unified ocean.css + xterm.css (~20 KB total instead of 280 KB)
const xtermCss = await readFile(new URL('node_modules/@xterm/xterm/css/xterm.css', root), 'utf8').catch(() => '');
const oceanCss = await readFile(new URL('js/ui/ocean.css', root), 'utf8');
const compiledCss = await transform(`${xtermCss}\n${oceanCss}`, {
  loader: 'css', target: 'chrome120', minify: production, legalComments: 'eof',
});
await writeFile(new URL('app.css', assets), compiledCss.code);

console.log(`Built slim Android assets (app.css: ${Buffer.byteLength(compiledCss.code)} bytes).`);
