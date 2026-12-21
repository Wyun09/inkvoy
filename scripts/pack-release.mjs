#!/usr/bin/env node
// Deterministic source release packager.
// Always produces a clean flat-root zip preserving dotfiles (.github/, .gitignore)
// while excluding build/dist/node_modules/.git.

import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const outDir = path.join(root, 'dist');
mkdirSync(outDir, { recursive: true });
const outZip = process.argv[2] ? path.resolve(process.argv[2]) : path.join(outDir, `inkvoy-v${pkg.version}.zip`);

const py = `
import os, sys, zipfile
root, out_zip = sys.argv[1], sys.argv[2]
exclude_dirs = {'.git', 'node_modules', 'build', 'dist', '.gradle', '.idea', '__pycache__'}
exclude_files = {'.DS_Store'}
count = 0
with zipfile.ZipFile(out_zip, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in exclude_dirs)
        for fn in sorted(filenames):
            if fn in exclude_files or fn.endswith('.pyc'):
                continue
            full = os.path.join(dirpath, fn)
            rel = os.path.relpath(full, root).replace(os.sep, '/')
            zf.write(full, arcname=rel)
            count += 1
print(f"Packed {count} files -> {out_zip}")
`;

execFileSync('python3', ['-c', py, root, outZip], { stdio: 'inherit' });
