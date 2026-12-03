// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const py = process.env.SIDERALE_PYTHON || 'python';
const jobs = [];

for (const [lang, source, pdfName] of [
  ['it', 'docs/MANUALE_IT.md', 'docs/MANUALE_IT.pdf'],
  ['en', 'docs/MANUAL_EN.md', 'docs/MANUAL_EN.pdf'],
]) {
  const html = path.join(root, 'docs', `_manual_${lang}.html`);
  const pdf = path.join(root, pdfName);
  fs.mkdirSync(path.dirname(html), { recursive: true });
  const logo = path.join(root, 'assets', 'brand', 'icon.png').replace(/\\/g, '/');
  const result = spawn(py, [path.join(root, 'scripts/manual_to_html.py'), path.join(root, source), html, lang, version, logo], {
    cwd: root,
    stdio: 'inherit',
  });
  const code = await new Promise((resolve) => result.on('close', resolve));
  if (code !== 0) throw new Error(`markdown conversion failed (${lang})`);
  jobs.push({ html, pdf });
}

const electronExe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
const env = { ...process.env, PDF_JOBS: JSON.stringify(jobs) };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electronExe, [path.join(root, 'scripts/print-pdf.cjs')], { cwd: root, stdio: 'inherit', env });
child.on('close', (code) => {
  if (code !== 0) process.exit(code ?? 1);
  for (const job of jobs) {
    if (!fs.existsSync(job.pdf)) {
      console.error(`[pdf] missing ${job.pdf}`);
      process.exit(1);
    }
    fs.rmSync(job.html, { force: true });
  }
  console.log('[pdf] manuals generated');
});
