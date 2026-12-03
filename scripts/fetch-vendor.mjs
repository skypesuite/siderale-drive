// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * Downloads the pinned third-party binaries needed to build the Windows drive
 * layer. The repository does not store 90 MB of binaries, but the exact bytes
 * are pinned by SHA-256 so every developer builds the same release.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tools = path.join(root, 'tools');
fs.mkdirSync(tools, { recursive: true });

const RCLONE_VERSION = 'v1.76.0';
const RCLONE_ZIP = `rclone-${RCLONE_VERSION}-windows-amd64.zip`;
const RCLONE_URL = `https://github.com/rclone/rclone/releases/download/${RCLONE_VERSION}/${RCLONE_ZIP}`;
const RCLONE_ZIP_SHA256 = '8b4fd2737ade4e70c057ef4a49deb7cffe94b0fb9d7587c189d149823f21a1dc';
const RCLONE_EXE_SHA256 = 'acd80683e23151e93bbe0d6ffa74d26e542ec510332f630beecb9944f8d1a623';

const WINFSP_VERSION = '2.2.26323';
const WINFSP_MSI = `winfsp-${WINFSP_VERSION}.msi`;
const WINFSP_URL = `https://github.com/winfsp/winfsp/releases/download/v2.2/${WINFSP_MSI}`;
const WINFSP_MSI_SHA256 = '36ce01f9eedbbe6842b7fb4bedc79d7d4f71983e8aceb6877b46a07b331c7e19';

function sha256(file) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(file));
  return hash.digest('hex');
}

async function download(url, dest) {
  if (fs.existsSync(dest)) return dest;
  console.log(`[vendor] downloading ${url}`);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  fs.writeFileSync(dest, buffer);
  console.log(`[vendor] saved ${path.relative(root, dest)} (${buffer.length} bytes)`);
  return dest;
}

function verify(file, expected, label) {
  const actual = sha256(file);
  if (actual !== expected) {
    throw new Error(`${label} SHA-256 mismatch:\n  expected ${expected}\n  actual   ${actual}`);
  }
  console.log(`[vendor] ${label} SHA-256 OK`);
}

fs.mkdirSync(path.join(root, 'vendor', 'rclone'), { recursive: true });
fs.mkdirSync(path.join(root, 'vendor', 'winfsp'), { recursive: true });

const zipPath = path.join(tools, RCLONE_ZIP);
await download(RCLONE_URL, zipPath);
verify(zipPath, RCLONE_ZIP_SHA256, RCLONE_ZIP);

const extractDir = path.join(tools, 'rclone-extract');
fs.rmSync(extractDir, { recursive: true, force: true });
fs.mkdirSync(extractDir, { recursive: true });
// bsdtar (bundled with Windows 10+) understands zip archives.
execFileSync('tar', ['-xf', zipPath, '-C', extractDir], { stdio: 'inherit' });
const found = fs
  .readdirSync(extractDir, { recursive: true })
  .map((p) => path.join(extractDir, String(p)))
  .find((p) => path.basename(p).toLowerCase() === 'rclone.exe');
if (!found) throw new Error('rclone.exe not found in the release archive');
const rcloneDest = path.join(root, 'vendor', 'rclone', 'rclone.exe');
fs.copyFileSync(found, rcloneDest);
verify(rcloneDest, RCLONE_EXE_SHA256, 'rclone.exe');

const msiPath = path.join(root, 'vendor', 'winfsp', WINFSP_MSI);
await download(WINFSP_URL, msiPath);
verify(msiPath, WINFSP_MSI_SHA256, WINFSP_MSI);
console.log('[vendor] done');
