// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Shared helpers for the Siderale Drive mount tests.
 *
 * The test runner (scripts/test-mount.mjs) bundles src/main/mount/index.ts to a
 * temporary ESM file and exposes it through MOUNT_TEST_BUNDLE, together with a
 * per-run temp directory (MOUNT_TEST_ROOT) and an evidence log path. These
 * helpers provide:
 *
 *  - loadMountModule(): the bundled mount modules
 *  - FakeProvider / FakeProviderWithCopy: in-memory DriveProvider
 *  - FileProvider: DriveProvider backed by real files in a temp directory
 *  - HTTP request helpers with raw path/token control
 *  - rclone command helpers that record exact commands + output as evidence
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const projectRoot = process.env.MOUNT_TEST_PROJECT_ROOT ?? process.cwd();
export const testRoot = process.env.MOUNT_TEST_ROOT;
export const bundleFile = process.env.MOUNT_TEST_BUNDLE;
export const rcloneExe = process.env.SIDERALE_RCLONE;
const evidenceFile = process.env.MOUNT_TEST_EVIDENCE;

if (!testRoot) throw new Error('MOUNT_TEST_ROOT is not set: run `node scripts/test-mount.mjs`');
if (!bundleFile) throw new Error('MOUNT_TEST_BUNDLE is not set: run `node scripts/test-mount.mjs`');

/** 2024-01-02T03:04:05.000Z - fixed timestamp for deterministic XML assertions. */
export const FIXED_MTIME = Date.UTC(2024, 0, 2, 3, 4, 5);
export const FIXED_RFC1123 = new Date(FIXED_MTIME).toUTCString();
export const FIXED_ISO = new Date(FIXED_MTIME).toISOString();

let modulePromise = null;
export function loadMountModule() {
  if (!modulePromise) modulePromise = import(pathToFileURL(bundleFile).href);
  return modulePromise;
}

let sequence = 0;
export function uniqueName(prefix) {
  sequence += 1;
  return `${prefix}-${process.pid}-${sequence}`;
}

export function tempDir(name) {
  const dir = path.join(testRoot, uniqueName(name));
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function recordEvidence(entry) {
  if (!evidenceFile) return;
  try {
    fs.appendFileSync(evidenceFile, `${JSON.stringify({ ts: new Date().toISOString(), ...entry })}\n`, 'utf8');
  } catch {
    /* evidence is diagnostic only */
  }
}

export function sanitize(value, secrets = []) {
  let text = String(value ?? '');
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length > 0) text = text.split(secret).join('<redacted>');
  }
  return text;
}

export function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export async function sha256File(file) {
  return sha256(await fsp.readFile(file));
}

// --------------------------------------------------------------------------
// Logging capture
// --------------------------------------------------------------------------

export function createTestLogger() {
  const lines = [];
  return {
    lines,
    debug(scope, message) {
      lines.push(`debug [${scope}] ${message}`);
    },
    info(scope, message) {
      lines.push(`info [${scope}] ${message}`);
    },
    warn(scope, message) {
      lines.push(`warn [${scope}] ${message}`);
    },
    error(scope, message, error) {
      lines.push(`error [${scope}] ${message}${error ? ` :: ${String(error)}` : ''}`);
    },
  };
}

// --------------------------------------------------------------------------
// In-memory provider
// --------------------------------------------------------------------------

function fsError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function baseName(providerPath) {
  if (providerPath === '/') return '';
  return providerPath.slice(providerPath.lastIndexOf('/') + 1);
}

function parentOf(providerPath) {
  if (providerPath === '/') return '/';
  const idx = providerPath.lastIndexOf('/');
  return idx <= 0 ? '/' : providerPath.slice(0, idx);
}

export class FakeProvider {
  constructor() {
    this.entries = new Map();
    this.contents = new Map();
    this.writeStats = new Map();
    this.beginWriteSizes = [];
    this.failures = new Map();
    this.nextId = 1;
    this.entries.set('/', {
      name: '',
      isDir: true,
      size: 0,
      mtimeMs: FIXED_MTIME,
      ctimeMs: FIXED_MTIME,
      id: 'node-root',
    });
  }

  newId() {
    const id = `node-${this.nextId}`;
    this.nextId += 1;
    return id;
  }

  maybeFail(method, providerPath) {
    const failure = this.failures.get(`${method}:${providerPath}`) ?? this.failures.get(`${method}:*`);
    if (!failure) return;
    throw typeof failure === 'function' ? failure() : failure;
  }

  addDir(providerPath, options = {}) {
    if (this.entries.has(providerPath)) throw fsError('EEXIST', `already exists: ${providerPath}`);
    const parent = parentOf(providerPath);
    const parentNode = this.entries.get(parent);
    if (!parentNode) throw fsError('ENOENT', `missing parent: ${parent}`);
    if (!parentNode.isDir) throw fsError('ENOTDIR', `parent is not a directory: ${parent}`);
    this.entries.set(providerPath, {
      name: baseName(providerPath),
      isDir: true,
      size: 0,
      mtimeMs: options.mtimeMs ?? FIXED_MTIME,
      ctimeMs: options.ctimeMs ?? FIXED_MTIME,
      id: this.newId(),
    });
    return this;
  }

  addFile(providerPath, data, options = {}) {
    if (providerPath === '/') throw fsError('EINVAL', 'cannot write the root');
    const parent = parentOf(providerPath);
    const parentNode = this.entries.get(parent);
    if (!parentNode) throw fsError('ENOENT', `missing parent: ${parent}`);
    if (!parentNode.isDir) throw fsError('ENOTDIR', `parent is not a directory: ${parent}`);
    const buffer = Buffer.isBuffer(data) ? Buffer.from(data) : Buffer.from(String(data));
    this.entries.set(providerPath, {
      name: baseName(providerPath),
      isDir: false,
      size: buffer.length,
      mtimeMs: options.mtimeMs ?? FIXED_MTIME,
      ctimeMs: options.ctimeMs ?? FIXED_MTIME,
      id: options.id ?? this.newId(),
    });
    this.contents.set(providerPath, buffer);
    return this;
  }

  setFailure(method, providerPath, error) {
    this.failures.set(`${method}:${providerPath}`, error);
    return this;
  }

  async stat(providerPath) {
    this.maybeFail('stat', providerPath);
    const node = this.entries.get(providerPath);
    return node ? { ...node } : null;
  }

  async list(providerPath) {
    this.maybeFail('list', providerPath);
    const node = this.entries.get(providerPath);
    if (!node) throw fsError('ENOENT', `not found: ${providerPath}`);
    if (!node.isDir) throw fsError('ENOTDIR', `not a directory: ${providerPath}`);
    const prefix = providerPath === '/' ? '/' : `${providerPath}/`;
    const out = [];
    for (const [candidate, candidateNode] of this.entries) {
      if (candidate === '/' || candidate === providerPath) continue;
      if (!candidate.startsWith(prefix)) continue;
      const rest = candidate.slice(prefix.length);
      if (rest.length === 0 || rest.includes('/')) continue;
      out.push({ ...candidateNode });
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    return out;
  }

  async openRead(providerPath) {
    this.maybeFail('openRead', providerPath);
    const node = this.entries.get(providerPath);
    if (!node) throw fsError('ENOENT', `not found: ${providerPath}`);
    if (node.isDir) throw fsError('EISDIR', `is a directory: ${providerPath}`);
    const data = this.contents.get(providerPath) ?? Buffer.alloc(0);
    return {
      size: data.length,
      async read(offset, length) {
        return data.subarray(offset, Math.min(offset + length, data.length));
      },
      async close() {},
    };
  }

  async beginWrite(providerPath, size) {
    this.maybeFail('beginWrite', providerPath);
    const parentNode = this.entries.get(parentOf(providerPath));
    if (!parentNode) throw fsError('ENOENT', `missing parent: ${parentOf(providerPath)}`);
    if (!parentNode.isDir) throw fsError('ENOTDIR', `parent is not a directory: ${parentOf(providerPath)}`);
    const existing = this.entries.get(providerPath);
    if (existing?.isDir) throw fsError('EISDIR', `is a directory: ${providerPath}`);

    const stats = { finish: 0, abort: 0 };
    this.writeStats.set(providerPath, stats);
    this.beginWriteSizes.push({ path: providerPath, size });
    const providerRef = this;
    let data = Buffer.alloc(0);
    let closed = false;
    return {
      async write(offset, chunk) {
        if (closed) throw fsError('EBADF', 'write handle already closed');
        const end = offset + chunk.length;
        if (end > data.length) {
          const next = Buffer.alloc(end);
          data.copy(next, 0);
          data = next;
        }
        chunk.copy(data, offset);
      },
      finish: async () => {
        if (stats.finish > 0 || stats.abort > 0) return;
        stats.finish += 1;
        closed = true;
        const now = Date.now();
        providerRef.entries.set(providerPath, {
          name: baseName(providerPath),
          isDir: false,
          size: data.length,
          mtimeMs: now,
          ctimeMs: now,
          id: providerRef.newId(),
        });
        providerRef.contents.set(providerPath, data);
      },
      abort: async () => {
        if (stats.finish > 0 || stats.abort > 0) return;
        stats.abort += 1;
        closed = true;
      },
    };
  }

  async mkdir(providerPath) {
    this.maybeFail('mkdir', providerPath);
    if (this.entries.has(providerPath)) throw fsError('EEXIST', `already exists: ${providerPath}`);
    const parentNode = this.entries.get(parentOf(providerPath));
    if (!parentNode) throw fsError('ENOENT', `missing parent: ${parentOf(providerPath)}`);
    if (!parentNode.isDir) throw fsError('ENOTDIR', `parent is not a directory: ${parentOf(providerPath)}`);
    this.entries.set(providerPath, {
      name: baseName(providerPath),
      isDir: true,
      size: 0,
      mtimeMs: Date.now(),
      ctimeMs: Date.now(),
      id: this.newId(),
    });
  }

  async remove(providerPath) {
    this.maybeFail('remove', providerPath);
    const node = this.entries.get(providerPath);
    if (!node) throw fsError('ENOENT', `not found: ${providerPath}`);
    if (node.isDir) {
      const prefix = `${providerPath}/`;
      for (const candidate of this.entries.keys()) {
        if (candidate.startsWith(prefix)) throw fsError('ENOTEMPTY', `directory not empty: ${providerPath}`);
      }
    }
    this.entries.delete(providerPath);
    this.contents.delete(providerPath);
  }

  async removeTree(providerPath) {
    this.maybeFail('removeTree', providerPath);
    if (!this.entries.has(providerPath)) throw fsError('ENOENT', `not found: ${providerPath}`);
    const prefix = `${providerPath}/`;
    for (const candidate of [...this.entries.keys()]) {
      if (candidate === providerPath || candidate.startsWith(prefix)) {
        this.entries.delete(candidate);
        this.contents.delete(candidate);
      }
    }
  }

  async move(from, to) {
    this.maybeFail('move', from);
    const node = this.entries.get(from);
    if (!node) throw fsError('ENOENT', `not found: ${from}`);
    const destinationParent = this.entries.get(parentOf(to));
    if (!destinationParent) throw fsError('ENOENT', `missing destination parent: ${parentOf(to)}`);
    if (!destinationParent.isDir) throw fsError('ENOTDIR', `destination parent is not a directory: ${parentOf(to)}`);
    const existing = this.entries.get(to);
    if (existing?.isDir) throw fsError('EEXIST', `destination is a directory: ${to}`);
    if (existing) {
      this.entries.delete(to);
      this.contents.delete(to);
    }
    if (node.isDir) {
      const prefix = `${from}/`;
      for (const candidate of [...this.entries.keys()]) {
        if (candidate === from) continue;
        if (!candidate.startsWith(prefix)) continue;
        const movedPath = `${to}${candidate.slice(from.length)}`;
        const movedNode = this.entries.get(candidate);
        this.entries.set(movedPath, { ...movedNode, name: baseName(movedPath) });
        this.entries.delete(candidate);
        const data = this.contents.get(candidate);
        if (data !== undefined) {
          this.contents.set(movedPath, data);
          this.contents.delete(candidate);
        }
      }
    }
    const data = this.contents.get(from);
    this.contents.delete(from);
    this.entries.set(to, { ...node, name: baseName(to) });
    this.entries.delete(from);
    if (data !== undefined) this.contents.set(to, data);
  }
}

/** Same provider but with a server-side `copy` implementation. */
export class FakeProviderWithCopy extends FakeProvider {
  constructor() {
    super();
    this.copyCalls = [];
  }

  async copy(from, to) {
    this.maybeFail('copy', from);
    this.copyCalls.push({ from, to });
    const node = this.entries.get(from);
    if (!node) throw fsError('ENOENT', `not found: ${from}`);
    const destinationParent = this.entries.get(parentOf(to));
    if (!destinationParent) throw fsError('ENOENT', `missing destination parent: ${parentOf(to)}`);
    if (!destinationParent.isDir) throw fsError('ENOTDIR', `destination parent is not a directory: ${parentOf(to)}`);
    const existing = this.entries.get(to);
    if (existing) {
      this.entries.delete(to);
      this.contents.delete(to);
    }
    if (node.isDir) {
      const prefix = `${from}/`;
      const clones = [...this.entries.entries()].filter(([candidate]) => candidate.startsWith(prefix));
      this.entries.set(to, { ...node, name: baseName(to), id: this.newId() });
      for (const [candidate, candidateNode] of clones) {
        const clonedPath = `${to}${candidate.slice(from.length)}`;
        this.entries.set(clonedPath, { ...candidateNode, name: baseName(clonedPath), id: this.newId() });
        const data = this.contents.get(candidate);
        if (data !== undefined) this.contents.set(clonedPath, Buffer.from(data));
      }
      return;
    }
    this.entries.set(to, { ...node, name: baseName(to), id: this.newId() });
    this.contents.set(to, Buffer.from(this.contents.get(from) ?? Buffer.alloc(0)));
  }
}

// --------------------------------------------------------------------------
// Filesystem-backed provider (used to drive real rclone)
// --------------------------------------------------------------------------

export class FileProvider {
  constructor(rootDirectory) {
    this.rootDirectory = rootDirectory;
    fs.mkdirSync(this.rootDirectory, { recursive: true });
  }

  absolute(providerPath) {
    if (providerPath === '/') return this.rootDirectory;
    const segments = providerPath.split('/').filter((segment) => segment.length > 0);
    return path.join(this.rootDirectory, ...segments);
  }

  async stat(providerPath) {
    const absolute = this.absolute(providerPath);
    let stat;
    try {
      stat = await fsp.stat(absolute);
    } catch (error) {
      if (error && error.code === 'ENOENT') return null;
      throw error;
    }
    return {
      name: providerPath === '/' ? '' : path.basename(absolute),
      isDir: stat.isDirectory(),
      size: stat.isDirectory() ? 0 : stat.size,
      mtimeMs: stat.mtimeMs,
      ctimeMs: stat.birthtimeMs,
      id: crypto.createHash('sha1').update(`${providerPath}:${stat.mtimeMs}`).digest('hex'),
    };
  }

  async list(providerPath) {
    const absolute = this.absolute(providerPath);
    const entries = await fsp.readdir(absolute, { withFileTypes: true });
    const out = [];
    for (const entry of entries) {
      const childAbsolute = path.join(absolute, entry.name);
      const stat = await fsp.stat(childAbsolute);
      out.push({
        name: entry.name,
        isDir: entry.isDirectory(),
        size: entry.isDirectory() ? 0 : stat.size,
        mtimeMs: stat.mtimeMs,
        ctimeMs: stat.birthtimeMs,
        id: crypto.createHash('sha1').update(`${providerPath}/${entry.name}:${stat.mtimeMs}`).digest('hex'),
      });
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    return out;
  }

  async openRead(providerPath) {
    const handle = await fsp.open(this.absolute(providerPath), 'r');
    const stat = await handle.stat();
    return {
      size: stat.size,
      async read(offset, length) {
        const buffer = Buffer.alloc(length);
        const { bytesRead } = await handle.read(buffer, 0, length, offset);
        return buffer.subarray(0, bytesRead);
      },
      async close() {
        await handle.close();
      },
    };
  }

  async beginWrite(providerPath, size) {
    const target = this.absolute(providerPath);
    const temp = `${target}.siderale-tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const handle = await fsp.open(temp, 'w');
    let finished = false;
    return {
      async write(offset, chunk) {
        await handle.write(chunk, 0, chunk.length, offset);
      },
      async finish() {
        if (finished) return;
        finished = true;
        await handle.close();
        await fsp.rename(temp, target);
      },
      async abort() {
        if (finished) return;
        finished = true;
        await handle.close().catch(() => undefined);
        await fsp.rm(temp, { force: true }).catch(() => undefined);
      },
    };
  }

  async mkdir(providerPath) {
    await fsp.mkdir(this.absolute(providerPath));
  }

  async remove(providerPath) {
    const absolute = this.absolute(providerPath);
    const stat = await fsp.stat(absolute);
    if (stat.isDirectory()) await fsp.rmdir(absolute);
    else await fsp.unlink(absolute);
  }

  async removeTree(providerPath) {
    await fsp.rm(this.absolute(providerPath), { recursive: true, force: false });
  }

  async move(from, to) {
    await fsp.rename(this.absolute(from), this.absolute(to));
  }

  async copy(from, to) {
    const source = this.absolute(from);
    const destination = this.absolute(to);
    const stat = await fsp.stat(source);
    if (stat.isDirectory()) await fsp.cp(source, destination, { recursive: true });
    else await fsp.copyFile(source, destination);
  }
}

// --------------------------------------------------------------------------
// HTTP helpers
// --------------------------------------------------------------------------

/**
 * Minimal HTTP client with explicit control over the raw request path.
 * `token` prepends the capability token as first path segment.
 */
export function httpRequest(port, request = {}) {
  const {
    method = 'GET',
    path: requestPath = '/',
    headers = {},
    token = null,
    body = null,
    chunked = null,
    timeoutMs = 20000,
    hostHeader = null,
  } = request;
  const fullPath = token ? `/${token}${requestPath.startsWith('/') ? requestPath : `/${requestPath}`}` : requestPath;
  return new Promise((resolve, reject) => {
    const requestHeaders = { ...headers };
    if (hostHeader) requestHeaders.Host = hostHeader;
    if (!chunked && body !== null && body !== undefined && requestHeaders['Content-Length'] === undefined) {
      requestHeaders['Content-Length'] = String(Buffer.isBuffer(body) ? body.length : Buffer.byteLength(String(body)));
    }
    const clientRequest = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: fullPath,
        headers: requestHeaders,
        timeout: timeoutMs,
      },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => {
          const responseBody = Buffer.concat(chunks);
          resolve({
            status: response.statusCode,
            headers: response.headers,
            body: responseBody,
            text: responseBody.toString('utf8'),
          });
        });
      },
    );
    clientRequest.on('timeout', () => clientRequest.destroy(new Error('HTTP request timed out')));
    clientRequest.on('error', reject);
    if (chunked) {
      for (const chunk of chunked) clientRequest.write(chunk);
    } else if (body !== null && body !== undefined) {
      clientRequest.write(body);
    }
    clientRequest.end();
  });
}

/** Starts a WebDavServer with a capture logger; returns helpers for the test. */
export async function startDavServer(provider, options = {}) {
  const mount = await loadMountModule();
  const logger = createTestLogger();
  const server = new mount.WebDavServer({ provider, logger, ...options });
  const info = await server.start();
  return {
    server,
    info,
    logger,
    port: info.port,
    token: info.token,
    url: info.url,
    close: () => server.stop(),
    request: (request = {}) => httpRequest(info.port, { ...request, token: info.token }),
    rawRequest: (request = {}) => httpRequest(info.port, request),
  };
}

export function tokenFromUrl(url) {
  try {
    return new URL(url).pathname.split('/').filter(Boolean)[0] ?? null;
  } catch {
    return null;
  }
}

// --------------------------------------------------------------------------
// rclone helpers
// --------------------------------------------------------------------------

/** Runs `rclone <args> --config <configPath>` and records command + output. */
export async function runRclone(context, ...args) {
  const mount = await loadMountModule();
  const fullArgs = [...args, '--config', context.configPath, '--retries', '1', '--low-level-retries', '1'];
  const startedAt = Date.now();
  const result = await mount.runCommand(context.rclonePath, fullArgs, { timeoutMs: 120000 });
  const durationMs = Date.now() - startedAt;
  const printable = (text) => /^[\t\n\r\x20-\x7e]*$/.test(text);
  const stdoutText = sanitize(result.stdout.trim(), context.secrets);
  recordEvidence({
    kind: 'rclone',
    args: fullArgs.map((argument) => sanitize(argument, context.secrets)),
    exitCode: result.code,
    durationMs,
    stdout: printable(stdoutText) ? stdoutText : `<binary ${result.stdoutBytes.length} bytes>`,
    stderr: sanitize(result.stderr.trim(), context.secrets),
  });
  return { ...result, args: fullArgs, durationMs };
}

/** Asserts a successful rclone invocation and returns its captured output. */
export async function expectRcloneSuccess(assert, context, ...args) {
  const result = await runRclone(context, ...args);
  assert.equal(
    result.code,
    0,
    `rclone ${args.join(' ')} failed with exit code ${String(result.code)}\nstdout: ${result.stdout}\nstderr: ${result.stderr}`,
  );
  return result;
}

/** Parses `rclone lsjson` output. */
export async function rcloneLsJson(assert, context, remotePath, ...extraArgs) {
  const result = await expectRcloneSuccess(assert, context, 'lsjson', remotePath, ...extraArgs);
  const text = result.stdout.trim();
  return text.length === 0 ? [] : JSON.parse(text);
}

export function findJsonEntry(entries, entryPath) {
  return entries.find((entry) => entry.Path === entryPath) ?? null;
}
