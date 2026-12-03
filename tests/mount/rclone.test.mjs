// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Real rclone integration tests: no WinFsp needed.
 *
 * The official bundled rclone.exe drives the real WebDavServer backed by real
 * files in a temp directory. Every command, exit code and output is recorded as
 * evidence (JSONL) by the helpers and printed by scripts/test-mount.mjs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FileProvider,
  expectRcloneSuccess,
  findJsonEntry,
  loadMountModule,
  recordEvidence,
  rcloneExe,
  rcloneLsJson,
  sha256,
  sha256File,
  startDavServer,
  tempDir,
} from './helpers.mjs';

let mount;
let server;
let provider;
let remoteRoot;
let localRoot;
let context;

function localFile(relativePath, data) {
  const absolute = path.join(localRoot, ...relativePath.split('/'));
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, data);
  return absolute;
}

function remoteFile(relativePath) {
  return path.join(remoteRoot, ...relativePath.split('/'));
}

function assertRemoteEqualsLocal(relativeRemote, localAbsolute) {
  const remoteAbsolute = remoteFile(relativeRemote);
  assert.ok(fs.existsSync(remoteAbsolute), `remote file missing: ${relativeRemote}`);
  assert.equal(sha256FileSync(remoteAbsolute), sha256FileSync(localAbsolute), `hash mismatch for ${relativeRemote}`);
}

function sha256FileSync(file) {
  return sha256(fs.readFileSync(file));
}

test.before(async () => {
  mount = await loadMountModule();
  if (!rcloneExe) throw new Error('SIDERALE_RCLONE is not set; run node scripts/test-mount.mjs');
  remoteRoot = tempDir('rclone-remote');
  localRoot = tempDir('rclone-local');
  provider = new FileProvider(remoteRoot);
  server = await startDavServer(provider);
  const configPath = path.join(tempDir('rclone-config'), 'rclone.conf');
  const obscured = await mount.obscureToken(rcloneExe, server.token);
  await mount.writeRcloneConfig(configPath, mount.buildRcloneConfig({ url: server.url, obscuredPass: obscured }));
  context = { rclonePath: rcloneExe, configPath, secrets: [server.token, obscured] };
  recordEvidence({
    kind: 'setup',
    remoteRoot,
    serverUrl: '<redacted>',
    configPath,
    rclone: rcloneExe,
    serverTokenLength: server.token.length,
  });
});

test.after(async () => {
  if (server) await server.close();
});

// --------------------------------------------------------------------------
// Binary / config plumbing
// --------------------------------------------------------------------------

test('rclone binary is resolvable and reports v1.76.0', async () => {
  const resolved = mount.resolveRclonePath();
  assert.equal(path.resolve(resolved.path), path.resolve(rcloneExe));
  const version = await mount.readRcloneVersion(rcloneExe);
  assert.equal(version, '1.76.0');
  recordEvidence({ kind: 'version', version });
});

test('rclone obscure produces a config accepted by rclone', async () => {
  const configText = fs.readFileSync(context.configPath, 'utf8');
  assert.match(configText, /^\[siderale\]$/m);
  assert.match(configText, /^type = webdav$/m);
  assert.match(configText, /^vendor = other$/m);
  assert.match(configText, /^user = siderale$/m);
  assert.match(configText, /^pass = \S+$/m);
  assert.match(configText, /^url = http:\/\/127\.0\.0\.1:\d+\/\S+\/$/m);
  const version = await expectRcloneSuccess(assert, context, 'version');
  assert.match(version.stdout, /rclone v1\.76\.0/);
});

// --------------------------------------------------------------------------
// Directories
// --------------------------------------------------------------------------

test('rclone lsd works on the empty WebDAV root', async () => {
  const result = await expectRcloneSuccess(assert, context, 'lsd', 'siderale:');
  assert.equal(result.stdout.trim(), '');
});

test('rclone mkdir creates collections through MKCOL', async () => {
  await expectRcloneSuccess(assert, context, 'mkdir', 'siderale:Photos');
  assert.ok(fs.statSync(remoteFile('Photos')).isDirectory(), 'Photos directory exists on the provider');
  const entries = await rcloneLsJson(assert, context, 'siderale:');
  const photos = findJsonEntry(entries, 'Photos');
  assert.ok(photos, 'lsjson lists Photos');
  assert.equal(photos.IsDir, true);
  assert.equal(photos.Name, 'Photos');
});

test('rclone mkdir is idempotent against MKCOL 405', async () => {
  await expectRcloneSuccess(assert, context, 'mkdir', 'siderale:Photos');
  await expectRcloneSuccess(assert, context, 'mkdir', 'siderale:Photos');
});

test('rclone rmdir deletes an empty collection with DELETE', async () => {
  await expectRcloneSuccess(assert, context, 'mkdir', 'siderale:Temporary');
  assert.ok(fs.existsSync(remoteFile('Temporary')));
  await expectRcloneSuccess(assert, context, 'rmdir', 'siderale:Temporary');
  assert.equal(fs.existsSync(remoteFile('Temporary')), false);
});

// --------------------------------------------------------------------------
// Uploads (PUT)
// --------------------------------------------------------------------------

test('rclone copyto uploads a binary file and the bytes match', async () => {
  const payload = Buffer.alloc(300 * 1024);
  for (let index = 0; index < payload.length; index += 1) payload[index] = (index * 31) % 256;
  const local = localFile('alpha.bin', payload);
  await expectRcloneSuccess(assert, context, 'copyto', local, 'siderale:Photos/alpha.bin');
  assertRemoteEqualsLocal('Photos/alpha.bin', local);
  const entries = await rcloneLsJson(assert, context, 'siderale:Photos');
  const entry = findJsonEntry(entries, 'alpha.bin');
  assert.ok(entry);
  assert.equal(entry.Size, payload.length);
  assert.equal(entry.IsDir, false);
  assert.ok(!Number.isNaN(Date.parse(entry.ModTime)), 'ModTime is ISO 8601');
});

test('rclone copyto uploads a zero-byte file (Content-Length: 0 PUT)', async () => {
  const local = localFile('empty.bin', Buffer.alloc(0));
  await expectRcloneSuccess(assert, context, 'copyto', local, 'siderale:Photos/empty.bin');
  assert.ok(fs.existsSync(remoteFile('Photos/empty.bin')));
  assert.equal(fs.statSync(remoteFile('Photos/empty.bin')).size, 0);
});

test('rclone uploads names with spaces, ampersands and unicode intact', async () => {
  const local = localFile('caffè & co.txt', 'unicode payload');
  await expectRcloneSuccess(assert, context, 'copyto', local, 'siderale:Photos/caffè & co.txt');
  assert.ok(fs.existsSync(remoteFile('Photos/caffè & co.txt')), 'exact unicode name preserved');
  assert.equal(fs.readFileSync(remoteFile('Photos/caffè & co.txt'), 'utf8'), 'unicode payload');
});

test('rclone creates missing parent collections during nested upload', async () => {
  const local = localFile('nested/sub/beta.bin', 'nested payload');
  await expectRcloneSuccess(assert, context, 'copyto', local, 'siderale:Uploads/2026/nested/beta.bin');
  assert.ok(fs.statSync(remoteFile('Uploads/2026/nested')).isDirectory());
  assert.equal(fs.readFileSync(remoteFile('Uploads/2026/nested/beta.bin'), 'utf8'), 'nested payload');
});

test('rclone copy uploads a whole local tree', async () => {
  const tree = path.join(localRoot, 'tree');
  fs.mkdirSync(path.join(tree, 'inner'), { recursive: true });
  fs.writeFileSync(path.join(tree, 'one.txt'), 'one');
  fs.writeFileSync(path.join(tree, 'inner', 'two.bin'), Buffer.alloc(4096, 7));
  await expectRcloneSuccess(assert, context, 'copy', tree, 'siderale:Tree');
  assert.equal(fs.readFileSync(remoteFile('Tree/one.txt'), 'utf8'), 'one');
  assert.equal(fs.statSync(remoteFile('Tree/inner/two.bin')).size, 4096);
  const entries = await rcloneLsJson(assert, context, 'siderale:Tree', '--recursive');
  assert.ok(entries.some((entry) => entry.Path === 'inner/two.bin' && entry.IsDir === false));
});

// --------------------------------------------------------------------------
// Downloads (GET)
// --------------------------------------------------------------------------

test('rclone copyto downloads a file and the hash matches', async () => {
  const payload = Buffer.alloc(200 * 1024);
  for (let index = 0; index < payload.length; index += 1) payload[index] = (index * 17 + 3) % 256;
  const local = localFile('roundtrip/source.bin', payload);
  const remotePath = 'siderale:Download/source.bin';
  await expectRcloneSuccess(assert, context, 'copyto', local, remotePath);
  const downloadPath = path.join(localRoot, 'roundtrip', 'source.back');
  await expectRcloneSuccess(assert, context, 'copyto', remotePath, downloadPath);
  assert.equal(sha256FileSync(downloadPath), sha256(payload), 'downloaded bytes match the upload');
});

test('rclone copy downloads a whole remote tree', async () => {
  await expectRcloneSuccess(assert, context, 'mkdir', 'siderale:Mirror');
  const local = localFile('mirror/payload.txt', 'mirror me');
  await expectRcloneSuccess(assert, context, 'copyto', local, 'siderale:Mirror/payload.txt');
  const destination = path.join(localRoot, 'mirror-back');
  await expectRcloneSuccess(assert, context, 'copy', 'siderale:Mirror', destination);
  assert.equal(fs.readFileSync(path.join(destination, 'payload.txt'), 'utf8'), 'mirror me');
});

test('rclone lsjson validates metadata for a known file and directory', async () => {
  const entries = await rcloneLsJson(assert, context, 'siderale:Photos');
  const alpha = findJsonEntry(entries, 'alpha.bin');
  assert.ok(alpha);
  assert.equal(alpha.IsDir, false);
  assert.equal(alpha.Size, 300 * 1024);
  assert.equal(typeof alpha.ModTime, 'string');
  assert.ok(Date.parse(alpha.ModTime) > Date.parse('2020-01-01T00:00:00Z'));
  const directory = findJsonEntry(entries, '');
  assert.equal(directory, null);
});

test('rclone cat honours --offset / --count through HTTP Range requests', async () => {
  const payload = Buffer.alloc(64 * 1024);
  for (let index = 0; index < payload.length; index += 1) payload[index] = index % 251;
  const local = localFile('range/payload.bin', payload);
  await expectRcloneSuccess(assert, context, 'copyto', local, 'siderale:Range/payload.bin');
  const result = await expectRcloneSuccess(
    assert,
    context,
    'cat',
    'siderale:Range/payload.bin',
    '--offset',
    '1000',
    '--count',
    '4096',
  );
  const expected = payload.subarray(1000, 1000 + 4096);
  assert.deepEqual(result.stdoutBytes, expected, 'range read returned the exact requested bytes');
});

// --------------------------------------------------------------------------
// Server-side MOVE / COPY / DELETE
// --------------------------------------------------------------------------

test('rclone moveto renames remotely (server-side MOVE)', async () => {
  const local = localFile('moves/source.txt', 'move me');
  await expectRcloneSuccess(assert, context, 'copyto', local, 'siderale:Moves/source.txt');
  await expectRcloneSuccess(assert, context, 'moveto', 'siderale:Moves/source.txt', 'siderale:Moves/renamed.txt');
  assert.equal(fs.existsSync(remoteFile('Moves/source.txt')), false);
  assert.equal(fs.readFileSync(remoteFile('Moves/renamed.txt'), 'utf8'), 'move me');
});

test('rclone copyto remote-to-remote copies server-side', async () => {
  const local = localFile('copies/source.txt', 'copy me');
  await expectRcloneSuccess(assert, context, 'copyto', local, 'siderale:Copies/source.txt');
  await expectRcloneSuccess(assert, context, 'copyto', 'siderale:Copies/source.txt', 'siderale:Copies/duplicate.txt');
  assert.equal(fs.readFileSync(remoteFile('Copies/source.txt'), 'utf8'), 'copy me');
  assert.equal(fs.readFileSync(remoteFile('Copies/duplicate.txt'), 'utf8'), 'copy me');
});

test('rclone delete removes a single file', async () => {
  const local = localFile('deletes/victim.txt', 'delete me');
  await expectRcloneSuccess(assert, context, 'copyto', local, 'siderale:Deletes/victim.txt');
  assert.ok(fs.existsSync(remoteFile('Deletes/victim.txt')));
  await expectRcloneSuccess(assert, context, 'delete', 'siderale:Deletes/victim.txt');
  assert.equal(fs.existsSync(remoteFile('Deletes/victim.txt')), false);
});

test('rclone purge removes a complete tree with recursive DELETE', async () => {
  const local = localFile('purge/deep/file.txt', 'purge me');
  await expectRcloneSuccess(assert, context, 'copyto', local, 'siderale:Purge/deep/file.txt');
  const listing = await rcloneLsJson(assert, context, 'siderale:Purge', '--recursive');
  const files = listing.filter((entry) => entry.IsDir === false);
  const directories = listing.filter((entry) => entry.IsDir === true);
  assert.equal(files.length, 1, 'one file below Purge');
  assert.equal(files[0].Path, 'deep/file.txt');
  assert.ok(directories.some((entry) => entry.Path === 'deep'), 'deep directory listed');
  await expectRcloneSuccess(assert, context, 'purge', 'siderale:Purge');
  assert.equal(fs.existsSync(remoteFile('Purge')), false);
});

test('rclone operations keep working after all of the above (server still healthy)', async () => {
  const entries = await rcloneLsJson(assert, context, 'siderale:', '--recursive');
  assert.ok(Array.isArray(entries));
  const photos = entries.find((entry) => entry.Path === 'Photos' && entry.IsDir === true);
  assert.ok(photos, 'Photos directory still listed');
  recordEvidence({ kind: 'summary', remoteEntries: entries.length });
});
