// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const releaseDir = path.join(root, 'release');
const outFile = path.join(root, 'artifacts', 'SHA256SUMS.txt');
fs.mkdirSync(path.dirname(outFile), { recursive: true });

const artifacts = fs.existsSync(releaseDir)
  ? fs
      .readdirSync(releaseDir)
      .filter((name) => /^Siderale-Drive-(Setup|Portable)-.*\.exe$/.test(name))
      .sort()
  : [];

if (artifacts.length === 0) {
  console.error('No release artifacts found. Run `npm run dist` first.');
  process.exit(1);
}

const lines = [];
for (const name of artifacts) {
  const file = path.join(releaseDir, name);
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(file));
  const digest = hash.digest('hex');
  const size = fs.statSync(file).size;
  lines.push(`${digest}  ${name}`);
  console.log(`${name}\n  SHA-256: ${digest}\n  Size:    ${(size / 1024 / 1024).toFixed(1)} MB`);
}
fs.writeFileSync(outFile, `${lines.join('\n')}\n`, 'utf8');
console.log(`\nHashes written to ${path.relative(root, outFile)}`);
