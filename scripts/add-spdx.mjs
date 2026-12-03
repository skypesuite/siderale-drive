import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const spdx = 'SPDX-License-Identifier: MIT';
const copyright = 'Copyright (c) 2026 Ismaele Ballarin';
const targets = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist' || entry.name === 'release') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(ts|tsx|mjs|cjs|js|css|html)$/.test(entry.name) && !entry.name.endsWith('.min.js') && !entry.name.endsWith('.d.ts')) {
      targets.push(full);
    }
  }
}
for (const dir of ['src', 'tests', 'scripts', 'vendor']) {
  if (fs.existsSync(dir)) walk(dir);
}
let added = 0;
for (const file of targets) {
  const text = fs.readFileSync(file, 'utf8');
  if (text.includes(spdx)) continue;
  const ext = path.extname(file);
  let header;
  if (ext === '.css') header = `/* ${spdx}\n * ${copyright} */\n`;
  else if (ext === '.html') header = `<!-- ${spdx} · ${copyright} -->\n`;
  else header = `// ${spdx}\n// ${copyright}\n`;
  let body = text;
  if (body.startsWith('#!')) {
    const nl = body.indexOf('\n');
    body = `${body.slice(0, nl + 1)}${header}${body.slice(nl + 1)}`;
  } else {
    body = `${header}${body}`;
  }
  fs.writeFileSync(file, body);
  added += 1;
}
console.log(`[spdx] added to ${added}/${targets.length} source files`);
