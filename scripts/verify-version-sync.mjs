#!/usr/bin/env node
// Verifies that version numbers and versionCodes stay synchronized across
// package.json, AndroidManifest.xml, js/hub.js, release-notes.json, README.md, README.en.md, and CHANGELOG.md.

import { readFile } from 'node:fs/promises';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const version = pkg.version;
const manifest = await readFile(new URL('../app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
const vcMatch = /android:versionCode="(\d+)"/.exec(manifest);
const vnMatch = /android:versionName="([^"]+)"/.exec(manifest);
const versionCode = vcMatch ? Number(vcMatch[1]) : null;
const versionName = vnMatch ? vnMatch[1] : null;

const errors = [];
if (!versionCode) errors.push('AndroidManifest.xml missing android:versionCode');
if (versionName !== version) errors.push(`AndroidManifest.xml versionName (${versionName}) !== package.json (${version})`);

const hub = await readFile(new URL('../js/hub.js', import.meta.url), 'utf8');
if (!hub.includes(`'${version}'`) && !hub.includes(`"${version}"`)) {
  errors.push(`js/hub.js does not contain CURRENT_APP_VERSION = ${version}`);
}
if (versionCode && !new RegExp(`CURRENT_VERSION_CODE\\s*=\\s*${versionCode}\\b`).test(hub)) {
  errors.push(`js/hub.js does not contain CURRENT_VERSION_CODE = ${versionCode}`);
}

const rn = JSON.parse(await readFile(new URL('../app/src/main/assets/release-notes.json', import.meta.url), 'utf8'));
if (rn.version !== version) errors.push(`release-notes.json version (${rn.version}) !== ${version}`);
if (rn.versionCode !== versionCode) errors.push(`release-notes.json versionCode (${rn.versionCode}) !== ${versionCode}`);

const readmeZh = await readFile(new URL('../README.md', import.meta.url), 'utf8');
if (!readmeZh.includes(`v${version}`)) errors.push(`README.md does not mention v${version}`);
if (versionCode && !readmeZh.includes(`versionCode ${versionCode}`)) errors.push(`README.md does not mention versionCode ${versionCode}`);

const readmeEn = await readFile(new URL('../README.en.md', import.meta.url), 'utf8');
if (!readmeEn.includes(`v${version}`)) errors.push(`README.en.md does not mention v${version}`);
if (versionCode && !readmeEn.includes(`versionCode ${versionCode}`)) errors.push(`README.en.md does not mention versionCode ${versionCode}`);

const changelog = await readFile(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
if (!changelog.includes(`v${version}`)) errors.push(`CHANGELOG.md does not contain v${version}`);

if (errors.length) {
  console.error('Version consistency check FAILED:');
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}
console.log(`Version consistency check PASSED: v${version} (versionCode ${versionCode})`);
