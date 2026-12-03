// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Local WebDAV server that exposes the Siderale storage engine to rclone.
 *
 * Security model
 * --------------
 * - Binds to loopback only (127.0.0.1 by default).
 * - Every request must carry the random capability token either as the first
 *   URL segment (`/<token>/...`) or as the password of HTTP Basic auth
 *   (`siderale:<token>`). Tokens are compared in constant time.
 * - Host / absolute-form authority headers must resolve to loopback.
 * - Request headers, metadata bodies and PUT bodies are size limited, sockets
 *   have an inactivity timeout, paths are strictly normalised (no `..`, no NUL,
 *   no encoded separators, no Windows reserved device names).
 * - The token is stripped before anything is logged; request bodies are never
 *   logged.
 *
 * The provider contract lives in ./provider.ts: this file is the only place
 * that translates HTTP/WebDAV semantics into DriveProvider calls.
 */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import type { DriveProvider, FsNode, ReadHandle, WriteHandle } from './provider';
import type { MountLogger } from './common';
import { noopLogger } from './common';

const MAX_HEADER_BYTES = 32 * 1024;
const DEFAULT_MAX_PUT_BYTES = 20 * 1024 * 1024 * 1024; // 20 GiB
const DEFAULT_MAX_META_BYTES = 256 * 1024; // 256 KiB
const DEFAULT_IDLE_TIMEOUT_MS = 10 * 60 * 1000;
const HEADERS_TIMEOUT_MS = 30 * 1000;
const KEEP_ALIVE_TIMEOUT_MS = 30 * 1000;
const READ_CHUNK_BYTES = 256 * 1024;
const BASIC_USER = 'siderale';

const ALLOW_METHODS = 'OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, PROPPATCH, MKCOL, COPY, MOVE, LOCK, UNLOCK';

const XML_HEADER = '<?xml version="1.0" encoding="utf-8"?>';
const DAV_NS = 'xmlns:D="DAV:"';
const STATUS_OK = 'HTTP/1.1 200 OK';

export interface WebDavServerOptions {
  provider: DriveProvider;
  /** Loopback host; defaults to 127.0.0.1. Non loopback values are refused. */
  host?: string;
  logger?: MountLogger;
  /** 0 (default) lets the OS pick a free port. */
  port?: number;
  /** Maximum accepted PUT body, defaults to 20 GiB. */
  maxPutBytes?: number;
  /** Maximum accepted metadata body (PROPFIND/PROPPATCH/LOCK), defaults to 256 KiB. */
  maxMetaBodyBytes?: number;
  /** Socket inactivity timeout in milliseconds, defaults to 10 minutes. */
  idleTimeoutMs?: number;
  /** Test hook: use a fixed capability token instead of a random one. */
  token?: string;
}

export interface WebDavServerInfo {
  port: number;
  token: string;
  /** Base URL including the capability token. Never log this value. */
  url: string;
}

interface RequestContext {
  req: IncomingMessage;
  res: ServerResponse;
  /** Canonical provider path, POSIX style, rooted at "/". */
  path: string;
  authMode: 'token' | 'basic';
}

interface AuthResult {
  rawPath: string;
  authMode: 'token' | 'basic';
}

/** Error carrying an HTTP status; thrown by request handlers. */
class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly extraHeaders: Record<string, string>;

  constructor(status: number, code: string, message: string, extraHeaders: Record<string, string> = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.extraHeaders = extraHeaders;
  }
}

type ParsedRange =
  | { kind: 'none' }
  | { kind: 'ignore' }
  | { kind: 'range'; start: number; end: number }
  | { kind: 'unsatisfiable' };

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  json: 'application/json',
  xml: 'application/xml',
  pdf: 'application/pdf',
  zip: 'application/zip',
  gz: 'application/gzip',
  tar: 'application/x-tar',
  '7z': 'application/x-7z-compressed',
  rar: 'application/vnd.rar',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  heic: 'image/heic',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  m4v: 'video/x-m4v',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  exe: 'application/vnd.microsoft.portable-executable',
  msi: 'application/x-msi',
  bin: 'application/octet-stream',
};

const RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

function escapeXml(value: string): string {
  let out = '';
  for (const ch of value) {
    switch (ch) {
      case '&':
        out += '&amp;';
        break;
      case '<':
        out += '&lt;';
        break;
      case '>':
        out += '&gt;';
        break;
      case '"':
        out += '&quot;';
        break;
      case "'":
        out += '&apos;';
        break;
      default:
        out += ch;
    }
  }
  return out;
}

function quoteEtag(value: string): string {
  return `"${value}"`;
}

/** RFC 1123 timestamp as required by getlastmodified (always GMT). */
function httpDate(ms: number): string {
  const date = new Date(Number.isFinite(ms) ? ms : 0);
  return date.toUTCString();
}

function isoDate(ms: number): string {
  const date = new Date(Number.isFinite(ms) ? ms : 0);
  return date.toISOString();
}

function etagFor(node: FsNode): string {
  const id = String(node.id ?? '').replace(/[^A-Za-z0-9._-]/g, '');
  const stableId = id.length > 0 ? id : createHash('sha1').update(`${node.name}:${node.mtimeMs}`).digest('hex');
  return `${stableId}-${node.size}-${Math.floor(node.mtimeMs)}`;
}

function contentTypeFor(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot < 0 || dot === name.length - 1) return 'application/octet-stream';
  const ext = name.slice(dot + 1).toLowerCase();
  return CONTENT_TYPES[ext] ?? 'application/octet-stream';
}

/** URL-encodes each segment of a provider path for use inside an href. */
function encodeHrefPath(providerPath: string): string {
  if (providerPath === '' || providerPath === '/') return '/';
  return providerPath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[/, '').replace(/\]$/, '').trim().toLowerCase();
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '::ffff:127.0.0.1';
}

function constantTimeEqual(candidate: string, expected: string): boolean {
  const a = createHash('sha256').update(candidate, 'utf8').digest();
  const b = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(a, b);
}

function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

function parentPath(providerPath: string): string {
  if (providerPath === '/') return '/';
  const idx = providerPath.lastIndexOf('/');
  if (idx <= 0) return '/';
  return providerPath.slice(0, idx);
}

function baseName(providerPath: string): string {
  if (providerPath === '/') return '';
  const idx = providerPath.lastIndexOf('/');
  return providerPath.slice(idx + 1);
}

/** Removes the capability token prefix from a raw request target. */
function splitTarget(rawTarget: string): { path: string; authority: string | null } {
  let target = rawTarget;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target)) {
    // Absolute-form request target (allowed by RFC 7230 for proxies).
    const parsed = new URL(target);
    return { path: `${parsed.pathname}${parsed.search}`, authority: parsed.host };
  }
  const query = target.indexOf('?');
  if (query >= 0) target = target.slice(0, query);
  return { path: target, authority: null };
}

/**
 * Validates and normalises a request path into a provider path.
 *
 * Throws HttpError(400) for anything that could escape the virtual root or is
 * ambiguous on Windows, so the provider only ever sees safe canonical paths.
 */
function canonicalisePath(rawPath: string): string {
  let path = rawPath;
  // Normalise literal backslashes sent by non conforming clients.
  path = path.replace(/\\/g, '/');
  if (!path.startsWith('/')) path = `/${path}`;

  const segments: string[] = [];
  for (const rawSegment of path.split('/')) {
    if (rawSegment === '') continue;
    let segment: string;
    try {
      segment = decodeURIComponent(rawSegment);
    } catch {
      throw new HttpError(400, 'E_BAD_ENCODING', 'Malformed percent-encoding in path');
    }
    if (segment === '') continue;
    if (segment === '.' || segment === '..') {
      throw new HttpError(400, 'E_TRAVERSAL', 'Path traversal is not allowed');
    }
    if (segment.includes('\0')) {
      throw new HttpError(400, 'E_BAD_PATH', 'NUL byte in path');
    }
    if (segment.includes('/') || segment.includes('\\')) {
      throw new HttpError(400, 'E_BAD_PATH', 'Encoded path separator in segment');
    }
    if (RESERVED_NAMES.test(segment)) {
      throw new HttpError(400, 'E_BAD_PATH', 'Windows reserved device name');
    }
    if (segment.endsWith('.') || segment.endsWith(' ')) {
      throw new HttpError(400, 'E_BAD_PATH', 'Path segment may not end with a dot or space');
    }
    segments.push(segment);
  }
  return segments.length === 0 ? '/' : `/${segments.join('/')}`;
}

function parseRangeHeader(header: string | undefined, size: number): ParsedRange {
  if (!header) return { kind: 'none' };
  const trimmed = header.trim();
  if (!/^bytes=/i.test(trimmed)) return { kind: 'ignore' };
  const spec = trimmed.slice(trimmed.indexOf('=') + 1).trim();
  if (spec.includes(',')) return { kind: 'ignore' }; // multipart is not implemented
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match) return { kind: 'ignore' };
  const rawStart = match[1] ?? '';
  const rawEnd = match[2] ?? '';
  if (rawStart === '' && rawEnd === '') return { kind: 'ignore' };
  if (size <= 0) return { kind: 'unsatisfiable' };

  if (rawStart === '') {
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return { kind: 'unsatisfiable' };
    const start = Math.max(0, size - suffix);
    return { kind: 'range', start, end: size - 1 };
  }

  const start = Number(rawStart);
  if (!Number.isSafeInteger(start) || start < 0) return { kind: 'ignore' };
  let end = rawEnd === '' ? size - 1 : Number(rawEnd);
  if (!Number.isSafeInteger(end) || end < 0) return { kind: 'ignore' };
  if (end < start) return { kind: 'unsatisfiable' };
  if (start >= size) return { kind: 'unsatisfiable' };
  if (end >= size) end = size - 1;
  return { kind: 'range', start, end };
}

function etagListMatches(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  for (const part of header.split(',')) {
    const value = part.trim();
    if (value === '*') return true;
    if (value === etag) return true;
    if (value === `W/${etag}`) return true;
  }
  return false;
}

/** True when an `If-Match` header allows the operation. */
function ifMatchSatisfied(header: string | undefined, current: FsNode | null): boolean {
  if (!header) return true;
  const trimmed = header.trim();
  if (trimmed === '*') return current !== null;
  if (!current) return false;
  return etagListMatches(trimmed, etagFor(current));
}

function providerErrorStatus(error: unknown): { status: number; code: string; message: string } {
  const record = error as { code?: unknown; message?: unknown; status?: unknown } | null;
  const rawCode = typeof record?.code === 'string' ? record.code.toUpperCase() : '';
  const message = typeof record?.message === 'string' ? record.message : 'Provider error';
  switch (rawCode) {
    case 'ENOENT':
    case 'ENOTFOUND':
      return { status: 404, code: 'E_NOT_FOUND', message: 'Resource not found' };
    case 'EEXIST':
      return { status: 405, code: 'E_EXISTS', message: 'Resource already exists' };
    case 'ENOTDIR':
    case 'EISDIR':
    case 'ENOTEMPTY':
      return { status: 409, code: 'E_CONFLICT', message: 'Conflicting resource state' };
    case 'EACCES':
    case 'EPERM':
      return { status: 403, code: 'E_FORBIDDEN', message: 'Operation not permitted' };
    case 'ENOSPC':
      return { status: 507, code: 'E_INSUFFICIENT_STORAGE', message: 'Insufficient storage' };
    case 'EINVAL':
      return { status: 400, code: 'E_BAD_REQUEST', message: 'Invalid request for this resource' };
    case 'EMFILE':
    case 'EBUSY':
      return { status: 503, code: 'E_BUSY', message: 'Resource is busy' };
    default:
      break;
  }
  const probe = `${rawCode} ${message}`.toLowerCase();
  if (probe.includes('enoent') || probe.includes('not found') || probe.includes('no such')) {
    return { status: 404, code: 'E_NOT_FOUND', message };
  }
  if (probe.includes('already exists') || probe.includes('eexist')) {
    return { status: 405, code: 'E_EXISTS', message };
  }
  if (probe.includes('not empty') || probe.includes('enotempty') || probe.includes('not a directory')) {
    return { status: 409, code: 'E_CONFLICT', message };
  }
  if (probe.includes('permission') || probe.includes('eacces')) {
    return { status: 403, code: 'E_FORBIDDEN', message };
  }
  if (probe.includes('no space') || probe.includes('enospc') || probe.includes('quota')) {
    return { status: 507, code: 'E_INSUFFICIENT_STORAGE', message };
  }
  return { status: 500, code: 'E_PROVIDER', message };
}

function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  const mapped = providerErrorStatus(error);
  return new HttpError(mapped.status, mapped.code, mapped.message);
}

async function writeChunk(res: ServerResponse, chunk: Buffer): Promise<void> {
  if (res.destroyed || res.writableEnded) throw new HttpError(400, 'E_CLIENT_GONE', 'Client connection closed');
  if (res.write(chunk)) return;
  await new Promise<void>((resolve, reject) => {
    const cleanup = (): void => {
      res.off('drain', onDrain);
      res.off('close', onClose);
      res.off('error', onError);
    };
    const onDrain = (): void => {
      cleanup();
      resolve();
    };
    const onClose = (): void => {
      cleanup();
      reject(new HttpError(400, 'E_CLIENT_GONE', 'Client connection closed'));
    };
    const onError = (error: Error): void => {
      cleanup();
      reject(error);
    };
    res.on('drain', onDrain);
    res.once('close', onClose);
    res.once('error', onError);
  });
}

/** Reads (and discards) an optional request body with a hard size cap. */
async function drainBody(req: IncomingMessage, limit: number): Promise<number> {
  const contentLength = req.headers['content-length'];
  if (typeof contentLength === 'string' && /^\d+$/.test(contentLength)) {
    if (Number(contentLength) > limit) {
      throw new HttpError(413, 'E_TOO_LARGE', 'Request body too large');
    }
  }
  let total = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    total += buffer.length;
    if (total > limit) throw new HttpError(413, 'E_TOO_LARGE', 'Request body too large');
  }
  return total;
}

function sendEmpty(res: ServerResponse, status: number, headers: Record<string, string> = {}): number {
  if (res.headersSent || res.writableEnded) return status;
  res.statusCode = status;
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  res.setHeader('Content-Length', '0');
  res.end();
  return status;
}

function sendBuffer(
  res: ServerResponse,
  status: number,
  body: Buffer,
  contentType: string,
  headers: Record<string, string> = {},
): number {
  if (res.headersSent || res.writableEnded) return status;
  res.statusCode = status;
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Length', String(body.length));
  res.end(body);
  return status;
}

function sendDavError(
  res: ServerResponse,
  status: number,
  code: string,
  message: string,
  headers: Record<string, string> = {},
): number {
  const body = Buffer.from(
    `${XML_HEADER}<D:error ${DAV_NS}><D:exception>${escapeXml(code)}</D:exception>` +
      `<D:message>${escapeXml(message)}</D:message></D:error>`,
    'utf8',
  );
  return sendBuffer(res, status, body, 'application/xml; charset=utf-8', headers);
}

function sendUnauthorized(res: ServerResponse): number {
  res.shouldKeepAlive = false;
  return sendDavError(res, 401, 'E_UNAUTHORIZED', 'Siderale capability token required', {
    'WWW-Authenticate': `Basic realm="Siderale Drive", charset="UTF-8"`,
  });
}

/**
 * Local WebDAV server used exclusively by the bundled rclone process (and,
 * potentially, by diagnostic WebDAV clients on the same machine).
 */
export class WebDavServer {
  private readonly provider: DriveProvider;
  private readonly logger: MountLogger;
  private readonly host: string;
  private readonly requestedPort: number;
  private readonly maxPutBytes: number;
  private readonly maxMetaBodyBytes: number;
  private readonly idleTimeoutMs: number;
  private readonly tokenOverride: string | undefined;

  private server: Server | null = null;
  private token: string | null = null;
  private port = 0;
  private readonly sockets = new Set<Socket>();

  constructor(options: WebDavServerOptions) {
    if (!options || !options.provider) throw new Error('WebDavServer requires a provider');
    this.provider = options.provider;
    this.logger = options.logger ?? noopLogger;
    this.host = options.host ?? '127.0.0.1';
    if (!isLoopbackHostname(this.host)) {
      throw new Error('WebDavServer may only bind to a loopback address');
    }
    this.requestedPort = options.port ?? 0;
    if (!Number.isInteger(this.requestedPort) || this.requestedPort < 0 || this.requestedPort > 65535) {
      throw new Error('WebDavServer port is invalid');
    }
    this.maxPutBytes = options.maxPutBytes ?? DEFAULT_MAX_PUT_BYTES;
    this.maxMetaBodyBytes = options.maxMetaBodyBytes ?? DEFAULT_MAX_META_BYTES;
    this.idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    this.tokenOverride = options.token;
  }

  get running(): boolean {
    return this.server !== null;
  }

  get portNumber(): number {
    return this.port;
  }

  get currentToken(): string | null {
    return this.token;
  }

  async start(): Promise<WebDavServerInfo> {
    if (this.server) throw new Error('WebDavServer already started');
    this.token = this.tokenOverride ?? generateToken();

    const server = createServer(
      {
        maxHeaderSize: MAX_HEADER_BYTES,
        requestTimeout: 0,
        headersTimeout: HEADERS_TIMEOUT_MS,
        keepAliveTimeout: KEEP_ALIVE_TIMEOUT_MS,
      },
      (req, res) => {
        void this.handle(req, res);
      },
    );
    server.setTimeout(this.idleTimeoutMs, (socket) => {
      this.logger.debug('mount:webdav', 'Closing idle connection');
      socket.destroy();
    });
    server.on('connection', (socket: Socket) => {
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
    });
    server.on('clientError', (_error, socket) => {
      if (socket.writable) {
        socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      } else {
        socket.destroy();
      }
    });
    server.on('upgrade', (_req, socket) => socket.destroy());

    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error): void => {
        server.off('listening', onListening);
        reject(error);
      };
      const onListening = (): void => {
        server.off('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen({ host: this.host, port: this.requestedPort, exclusive: true });
    });

    this.server = server;
    const address = server.address() as AddressInfo | null;
    this.port = address && typeof address === 'object' ? address.port : this.requestedPort;
    const info = { port: this.port, token: this.token, url: this.baseUrl() };
    this.logger.debug('mount:webdav', `WebDAV server listening on http://${this.host}:${this.port}/<token>/`);
    return info;
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.token = null;
    if (!server) return;
    const closed = new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
    await Promise.race([
      closed,
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 2000);
        timer.unref?.();
      }),
    ]);
    this.logger.debug('mount:webdav', 'WebDAV server stopped');
  }

  /**
   * Replaces the capability token with a fresh one while the server keeps
   * running. Old URLs become invalid immediately.
   */
  rotateToken(): string {
    if (!this.token) throw new Error('WebDavServer is not running');
    this.token = generateToken();
    this.logger.debug('mount:webdav', 'Capability token rotated');
    return this.token;
  }

  /** Absolute URL for a provider path. Contains the token: never log it. */
  urlFor(providerPath: string): string {
    if (!this.token) throw new Error('WebDavServer is not running');
    const path = providerPath === '/' ? '/' : encodeHrefPath(providerPath.startsWith('/') ? providerPath : `/${providerPath}`);
    return `${this.baseUrl()}${path.slice(1)}`;
  }

  private baseUrl(): string {
    if (!this.token) throw new Error('WebDavServer is not running');
    return `http://${this.host}:${this.port}/${this.token}/`;
  }

  private tokenPrefix(): string {
    return this.token ? `/${this.token}` : '';
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const startedAt = Date.now();
    let status = 500;
    const log = { path: '<unauthorized>' };
    try {
      status = await this.dispatch(req, res, log);
    } catch (error) {
      status = this.respondWithError(req, res, error);
    } finally {
      try {
        this.logger.debug(
          'mount:webdav',
          `${(req.method ?? 'GET').toUpperCase()} ${log.path} -> ${status} (${Date.now() - startedAt}ms)`,
        );
      } catch {
        /* logging must never break a request */
      }
    }
  }

  private respondWithError(req: IncomingMessage, res: ServerResponse, error: unknown): number {
    const httpError = toHttpError(error);
    if (httpError.status >= 500) {
      try {
        this.logger.error?.('mount:webdav', `Request failed: ${httpError.code}`, error);
      } catch {
        /* logging must never break a request */
      }
    }
    if (res.headersSent || res.writableEnded) {
      res.destroy();
      return httpError.status;
    }
    if (httpError.status === 413) res.shouldKeepAlive = false;
    try {
      return sendDavError(res, httpError.status, httpError.code, httpError.message, httpError.extraHeaders);
    } catch {
      res.destroy();
      return httpError.status;
    }
  }

  private dispatch(req: IncomingMessage, res: ServerResponse, log: { path: string }): Promise<number> {
    const method = (req.method ?? 'GET').toUpperCase();
    const rawUrl = req.url ?? '/';

    if (!this.hasValidHost(req, rawUrl)) {
      req.resume();
      return Promise.resolve(sendDavError(res, 400, 'E_BAD_HOST', 'Unexpected Host header'));
    }

    const auth = this.authenticate(req);
    if (!auth) {
      req.resume();
      return Promise.resolve(sendUnauthorized(res));
    }

    const { path: rawPath } = splitTarget(auth.rawPath);
    const canonical = canonicalisePath(rawPath);
    log.path = canonical;
    const ctx: RequestContext = { req, res, path: canonical, authMode: auth.authMode };

    switch (method) {
      case 'OPTIONS':
        return this.handleOptions(ctx);
      case 'PROPFIND':
        return this.handlePropfind(ctx, req, res, canonical);
      case 'GET':
        return this.handleGet(ctx, false);
      case 'HEAD':
        return this.handleGet(ctx, true);
      case 'PUT':
        return this.handlePut(ctx);
      case 'DELETE':
        return this.handleDelete(ctx);
      case 'MKCOL':
        return this.handleMkcol(ctx);
      case 'MOVE':
        return this.handleMoveOrCopy(ctx, true);
      case 'COPY':
        return this.handleMoveOrCopy(ctx, false);
      case 'PROPPATCH':
        return this.handleProppatch(ctx);
      case 'LOCK':
        return this.handleLock(ctx);
      case 'UNLOCK':
        return this.handleUnlock(ctx);
      default:
        req.resume();
        return Promise.resolve(
          sendDavError(res, 405, 'E_METHOD_NOT_ALLOWED', `Method ${method} is not supported`, { Allow: ALLOW_METHODS }),
        );
    }
  }

  private hasValidHost(req: IncomingMessage, rawUrl: string): boolean {
    const hostHeader = req.headers.host;
    if (typeof hostHeader === 'string' && hostHeader.length > 0) {
      if (hostHeader.length > 255) return false;
      const hostname = hostHeader.replace(/:\d+$/, '');
      if (!isLoopbackHostname(hostname)) return false;
    }
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(rawUrl)) {
      try {
        const parsed = new URL(rawUrl);
        if (!isLoopbackHostname(parsed.hostname)) return false;
      } catch {
        return false;
      }
    }
    return true;
  }

  private authenticate(req: IncomingMessage, overrideUrl?: string): AuthResult | null {
    if (!this.token) return null;
    const rawTarget = overrideUrl ?? req.url ?? '/';
    const { path } = splitTarget(rawTarget);
    const segments = path.split('/');
    const first = segments[1] ?? '';
    if (first.length > 0 && constantTimeEqual(first, this.token)) {
      const remainder = segments.slice(2).join('/');
      return { rawPath: `/${remainder}`, authMode: 'token' };
    }

    const authorization = req.headers.authorization;
    if (typeof authorization === 'string' && authorization.length > 0) {
      const parsed = parseBasicAuth(authorization);
      if (parsed && parsed.user === BASIC_USER && constantTimeEqual(parsed.pass, this.token)) {
        return { rawPath: path, authMode: 'basic' };
      }
    }
    return null;
  }

  // ---------------------------------------------------------------- OPTIONS

  private async handleOptions(ctx: RequestContext): Promise<number> {
    await drainBody(ctx.req, this.maxMetaBodyBytes);
    return sendEmpty(ctx.res, 200, {
      DAV: '1, 2',
      'MS-Author-Via': 'DAV',
      Allow: ALLOW_METHODS,
      'Content-Type': 'text/plain',
    });
  }

  // --------------------------------------------------------------- PROPFIND

  private async handlePropfind(
    ctx: RequestContext,
    req: IncomingMessage,
    res: ServerResponse,
    path: string,
  ): Promise<number> {
    await drainBody(req, this.maxMetaBodyBytes);
    const depthHeader = req.headers.depth;
    const depthRaw = typeof depthHeader === 'string' ? depthHeader.trim().toLowerCase() : 'infinity';
    if (depthRaw !== '0' && depthRaw !== '1') {
      if (depthRaw === 'infinity') {
        return sendDavError(res, 403, 'E_DEPTH_INFINITY', 'Depth: infinity is not supported');
      }
      return sendDavError(res, 400, 'E_BAD_DEPTH', 'Unsupported Depth header');
    }
    const depth = depthRaw === '1' ? 1 : 0;

    const target = await this.statSafe(path);
    if (!target) return sendDavError(res, 404, 'E_NOT_FOUND', 'Resource not found');

    const responses: string[] = [];
    responses.push(this.renderResponse(path, target));

    if (depth === 1 && target.isDir) {
      let children: FsNode[];
      try {
        children = await this.provider.list(path);
      } catch (error) {
        const mapped = toHttpError(error);
        return sendDavError(res, mapped.status, mapped.code, mapped.message);
      }
      for (const child of children) {
        if (!child || typeof child.name !== 'string' || child.name.length === 0) continue;
        const childPath = path === '/' ? `/${child.name}` : `${path}/${child.name}`;
        responses.push(this.renderResponse(childPath, child));
      }
    }

    const xml =
      `${XML_HEADER}<D:multistatus ${DAV_NS}>` + responses.join('') + '</D:multistatus>';
    return sendBuffer(res, 207, Buffer.from(xml, 'utf8'), 'application/xml; charset=utf-8');
  }

  private renderResponse(providerPath: string, node: FsNode): string {
    const href = this.hrefFor(providerPath, node.isDir);
    const isDir = node.isDir;
    const props: string[] = [];
    props.push(`<D:displayname>${escapeXml(isDir && providerPath === '/' ? '/' : node.name || baseName(providerPath))}</D:displayname>`);
    props.push(
      isDir
        ? '<D:resourcetype><D:collection/></D:resourcetype>'
        : '<D:resourcetype/>',
    );
    props.push(`<D:getlastmodified>${escapeXml(httpDate(node.mtimeMs))}</D:getlastmodified>`);
    props.push(`<D:creationdate>${escapeXml(isoDate(node.ctimeMs || node.mtimeMs))}</D:creationdate>`);
    props.push(`<D:getcontentlength>${isDir ? 0 : Number.isFinite(node.size) ? node.size : 0}</D:getcontentlength>`);
    if (!isDir) props.push(`<D:getcontenttype>${escapeXml(contentTypeFor(node.name))}</D:getcontenttype>`);
    props.push(`<D:getetag>${escapeXml(quoteEtag(etagFor(node)))}</D:getetag>`);
    props.push(
      '<D:supportedlock><D:lockentry><D:lockscope><D:exclusive/></D:lockscope>' +
        '<D:locktype><D:write/></D:locktype></D:lockentry></D:supportedlock><D:lockdiscovery/>',
    );
    return (
      '<D:response>' +
      `<D:href>${escapeXml(href)}</D:href>` +
      `<D:propstat><D:prop>${props.join('')}</D:prop><D:status>${STATUS_OK}</D:status></D:propstat>` +
      '</D:response>'
    );
  }

  private hrefFor(providerPath: string, isDir: boolean): string {
    const prefix = this.tokenPrefix();
    if (providerPath === '/' || providerPath === '') return `${prefix}/`;
    const encoded = encodeHrefPath(providerPath);
    return `${prefix}${encoded}${isDir ? '/' : ''}`;
  }

  private async statSafe(path: string): Promise<FsNode | null> {
    try {
      const node = await this.provider.stat(path);
      if (node) return node;
      if (path === '/') return syntheticRoot();
      return null;
    } catch (error) {
      const mapped = toHttpError(error);
      if (mapped.status === 404) return path === '/' ? syntheticRoot() : null;
      throw mapped;
    }
  }

  // -------------------------------------------------------------------- GET

  private async handleGet(ctx: RequestContext, headOnly: boolean): Promise<number> {
    const { req, res, path } = ctx;
    await drainBody(req, this.maxMetaBodyBytes);

    const node = await this.statSafe(path);
    if (!node) return sendDavError(res, 404, 'E_NOT_FOUND', 'Resource not found');
    if (node.isDir) {
      return sendDavError(res, 405, 'E_IS_COLLECTION', 'Directories cannot be downloaded', {
        Allow: 'PROPFIND, OPTIONS',
      });
    }

    const etag = quoteEtag(etagFor(node));
    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
    const range = parseRangeHeader(rangeHeader, node.size);

    res.setHeader('ETag', etag);
    res.setHeader('Last-Modified', httpDate(node.mtimeMs));
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentTypeFor(node.name));
    const ifNoneMatch = typeof req.headers['if-none-match'] === 'string' ? req.headers['if-none-match'] : undefined;
    if (etagListMatches(ifNoneMatch, etag)) {
      return sendEmpty(res, 304, { ETag: etag });
    }

    let start = 0;
    let end = node.size - 1;
    let partial = false;
    if (range.kind === 'unsatisfiable') {
      res.setHeader('Content-Range', `bytes */${node.size}`);
      return sendEmpty(res, 416, { 'Content-Range': `bytes */${node.size}` });
    }
    if (range.kind === 'range') {
      start = range.start;
      end = range.end;
      partial = true;
    }
    const length = Math.max(0, end - start + 1);
    if (partial) res.setHeader('Content-Range', `bytes ${start}-${end}/${node.size}`);
    res.setHeader('Content-Length', String(length));
    res.statusCode = partial ? 206 : 200;

    if (headOnly) {
      res.end();
      return res.statusCode;
    }

    let handle: ReadHandle;
    try {
      handle = await this.provider.openRead(path);
    } catch (error) {
      const mapped = toHttpError(error);
      return sendDavError(res, mapped.status, mapped.code, mapped.message);
    }

    try {
      let offset = start;
      if (length > 0) {
        while (offset <= end) {
          const want = Math.min(READ_CHUNK_BYTES, end - offset + 1);
          const buffer = await handle.read(offset, want);
          if (!buffer || buffer.length === 0) break;
          offset += buffer.length;
          await writeChunk(res, buffer);
        }
      }
      if (offset <= end) {
        // The provider returned less data than announced: fail loudly instead of
        // sending a truncated but "successful" response.
        this.logger.warn?.(
          'mount:webdav',
          `GET short read: range=${rangeHeader ?? '-'} start=${start} end=${end} offset=${offset} size=${node.size}`,
        );
        res.destroy();
        return 500;
      }
      res.end();
      return res.statusCode;
    } catch (error) {
      if (res.headersSent) {
        res.destroy();
        return 500;
      }
      const mapped = toHttpError(error);
      this.logger.warn?.(
        'mount:webdav',
        `GET failed: range=${rangeHeader ?? '-'} start=${start} end=${end} code=${mapped.code} message=${mapped.message}`,
      );
      return sendDavError(res, mapped.status, mapped.code, mapped.message);
    } finally {
      try {
        await handle.close();
      } catch {
        /* closing a read handle is best effort */
      }
    }
  }

  // -------------------------------------------------------------------- PUT

  private async handlePut(ctx: RequestContext): Promise<number> {
    const { req, res, path } = ctx;
    if (path === '/') return sendDavError(res, 405, 'E_ROOT', 'Cannot write to the drive root', { Allow: ALLOW_METHODS });

    const existing = await this.statSafe(path);
    if (existing && existing.isDir) {
      return sendDavError(res, 409, 'E_IS_COLLECTION', 'Cannot replace a directory with a file');
    }
    const parent = await this.statSafe(parentPath(path));
    if (!parent || !parent.isDir) {
      return sendDavError(res, 409, 'E_NO_PARENT', 'Parent directory does not exist');
    }
    const ifMatch = typeof req.headers['if-match'] === 'string' ? req.headers['if-match'] : undefined;
    if (!ifMatchSatisfied(ifMatch, existing)) {
      req.resume();
      return sendDavError(res, 412, 'E_PRECONDITION_FAILED', 'If-Match precondition failed');
    }

    let declaredSize = -1;
    const contentLength = req.headers['content-length'];
    const transferEncoding = req.headers['transfer-encoding'];
    const chunked = typeof transferEncoding === 'string' && /\bchunked\b/i.test(transferEncoding);
    if (typeof contentLength === 'string' && contentLength.length > 0) {
      if (!/^\d+$/.test(contentLength)) return sendDavError(res, 400, 'E_BAD_LENGTH', 'Invalid Content-Length');
      declaredSize = Number(contentLength);
      if (!Number.isSafeInteger(declaredSize) || declaredSize < 0) {
        return sendDavError(res, 400, 'E_BAD_LENGTH', 'Invalid Content-Length');
      }
      if (declaredSize > this.maxPutBytes) {
        req.resume();
        return sendDavError(res, 413, 'E_TOO_LARGE', 'Upload exceeds the maximum accepted size');
      }
    } else if (!chunked) {
      declaredSize = 0;
    }

    let handle: WriteHandle;
    try {
      handle = await this.provider.beginWrite(path, declaredSize);
    } catch (error) {
      const mapped = toHttpError(error);
      req.resume();
      return sendDavError(res, mapped.status, mapped.code, mapped.message);
    }

    let aborted = false;
    let finished = false;
    const abortOnce = async (): Promise<void> => {
      if (aborted) return;
      aborted = true;
      try {
        await handle.abort();
      } catch {
        /* abort must never mask the original error */
      }
    };
    const onAbort = (): void => {
      void abortOnce();
    };
    req.once('error', onAbort);
    req.once('aborted', onAbort);

    try {
      let offset = 0;
      for await (const chunk of req) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
        if (buffer.length === 0) continue;
        if (offset + buffer.length > this.maxPutBytes) {
          throw new HttpError(413, 'E_TOO_LARGE', 'Upload exceeds the maximum accepted size');
        }
        await handle.write(offset, buffer);
        offset += buffer.length;
      }
      if (!req.complete) throw new HttpError(400, 'E_INCOMPLETE', 'Upload was interrupted');
      if (declaredSize >= 0 && offset !== declaredSize) {
        throw new HttpError(400, 'E_BODY_MISMATCH', 'Uploaded size does not match Content-Length');
      }
      await handle.finish();
      finished = true;
    } catch (error) {
      await abortOnce();
      const mapped = error instanceof HttpError ? error : toHttpError(error);
      if (mapped.status === 413) {
        // The client may still be streaming: close the connection after replying.
        res.shouldKeepAlive = false;
        res.once('finish', () => req.destroy());
      }
      return sendDavError(res, mapped.status, mapped.code, mapped.message);
    } finally {
      req.off('error', onAbort);
      req.off('aborted', onAbort);
    }

    const status = existing ? 204 : 201;
    let fresh: FsNode | null = null;
    try {
      fresh = await this.provider.stat(path);
    } catch {
      fresh = null;
    }
    const headers: Record<string, string> = { 'Content-Length': '0' };
    if (fresh) {
      headers.ETag = quoteEtag(etagFor(fresh));
      headers['Last-Modified'] = httpDate(fresh.mtimeMs);
    }
    if (status === 201) headers.Location = this.hrefFor(path, false);
    if (res.headersSent || res.writableEnded) return status;
    res.statusCode = status;
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
    res.end();
    return status;
  }

  // ----------------------------------------------------------------- DELETE

  private async handleDelete(ctx: RequestContext): Promise<number> {
    const { req, res, path } = ctx;
    await drainBody(req, this.maxMetaBodyBytes);
    if (path === '/') return sendDavError(res, 403, 'E_ROOT', 'Cannot delete the drive root');

    const node = await this.statSafe(path);
    if (!node) return sendDavError(res, 404, 'E_NOT_FOUND', 'Resource not found');
    const ifMatch = typeof req.headers['if-match'] === 'string' ? req.headers['if-match'] : undefined;
    if (!ifMatchSatisfied(ifMatch, node)) {
      return sendDavError(res, 412, 'E_PRECONDITION_FAILED', 'If-Match precondition failed');
    }
    if (node.isDir) await this.provider.removeTree(path);
    else await this.provider.remove(path);
    return sendEmpty(res, 204);
  }

  // ------------------------------------------------------------------ MKCOL

  private async handleMkcol(ctx: RequestContext): Promise<number> {
    const { req, res, path } = ctx;
    const contentLength = req.headers['content-length'];
    if (typeof contentLength === 'string' && contentLength !== '0') {
      req.resume();
      return sendDavError(res, 415, 'E_BODY_UNSUPPORTED', 'MKCOL request bodies are not supported');
    }
    await drainBody(req, this.maxMetaBodyBytes);
    if (path === '/') return sendDavError(res, 405, 'E_EXISTS', 'Drive root already exists');

    const existing = await this.statSafe(path);
    if (existing) return sendDavError(res, 405, 'E_EXISTS', 'Resource already exists');
    const parent = await this.statSafe(parentPath(path));
    if (!parent) return sendDavError(res, 409, 'E_NO_PARENT', 'Parent directory does not exist');
    if (!parent.isDir) return sendDavError(res, 409, 'E_NOT_DIRECTORY', 'Parent is not a directory');

    await this.provider.mkdir(path);
    return sendEmpty(res, 201, { Location: this.hrefFor(path, true) });
  }

  // ------------------------------------------------------------ MOVE / COPY

  private async handleMoveOrCopy(ctx: RequestContext, isMove: boolean): Promise<number> {
    const { req, res, path } = ctx;
    await drainBody(req, this.maxMetaBodyBytes);

    const destinationRaw = req.headers.destination;
    if (typeof destinationRaw !== 'string' || destinationRaw.trim().length === 0) {
      return sendDavError(res, 400, 'E_NO_DESTINATION', 'Destination header is required');
    }
    const destination = this.parseDestination(destinationRaw, ctx.authMode);
    if (destination === path) {
      return sendDavError(res, 403, 'E_SAME_RESOURCE', 'Source and destination are the same resource');
    }

    const overwriteHeader = req.headers.overwrite;
    const overwrite =
      typeof overwriteHeader === 'string' && overwriteHeader.trim().length > 0
        ? overwriteHeader.trim().toUpperCase()
        : 'T';
    if (overwrite !== 'T' && overwrite !== 'F') {
      return sendDavError(res, 400, 'E_BAD_OVERWRITE', 'Overwrite header must be T or F');
    }

    const source = await this.statSafe(path);
    if (!source) return sendDavError(res, 404, 'E_NOT_FOUND', 'Source resource not found');
    const destinationNode = await this.statSafe(destination);
    if (destinationNode && overwrite === 'F') {
      return sendDavError(res, 412, 'E_PRECONDITION_FAILED', 'Destination exists and Overwrite is F');
    }
    if (destinationNode && (destinationNode.isDir || source.isDir)) {
      return sendDavError(res, 409, 'E_CONFLICT', 'Cannot replace a directory');
    }
    if (!destinationNode) {
      const destinationParent = await this.statSafe(parentPath(destination));
      if (!destinationParent || !destinationParent.isDir) {
        return sendDavError(res, 409, 'E_NO_PARENT', 'Destination parent directory does not exist');
      }
    }

    if (isMove) {
      await this.provider.move(path, destination);
    } else if (this.provider.copy) {
      await this.provider.copy(path, destination);
    } else {
      await this.copyByStreaming(path, destination, source);
    }
    return sendEmpty(res, destinationNode ? 204 : 201);
  }

  /** Resolves the Destination header (absolute URL or absolute path) to a provider path. */
  private parseDestination(rawDestination: string, authMode: 'token' | 'basic'): string {
    let target = rawDestination.trim();
    if (target.includes('://')) {
      let parsed: URL;
      try {
        parsed = new URL(target);
      } catch {
        throw new HttpError(400, 'E_BAD_DESTINATION', 'Malformed Destination URL');
      }
      if (!isLoopbackHostname(parsed.hostname)) {
        throw new HttpError(400, 'E_BAD_DESTINATION', 'Destination must point to this server');
      }
      target = parsed.pathname;
    }
    if (!target.startsWith('/')) {
      throw new HttpError(400, 'E_BAD_DESTINATION', 'Destination must be an absolute URL or path');
    }
    target = target.replace(/\\/g, '/');
    const segments = target.split('/');
    const first = segments[1] ?? '';
    const tokenMatched = first.length > 0 && this.token !== null && constantTimeEqual(first, this.token);
    if (tokenMatched) {
      target = `/${segments.slice(2).join('/')}`;
    } else if (authMode === 'token') {
      // Token based requests must carry the capability token in Destination too.
      throw new HttpError(400, 'E_BAD_DESTINATION', 'Destination is missing the capability token');
    }
    return canonicalisePath(target);
  }

  private async copyByStreaming(from: string, to: string, sourceNode: FsNode): Promise<void> {
    if (sourceNode.isDir) {
      await this.provider.mkdir(to);
      let children: FsNode[];
      try {
        children = await this.provider.list(from);
      } catch (error) {
        throw toHttpError(error);
      }
      for (const child of children) {
        if (!child || typeof child.name !== 'string' || child.name.length === 0) continue;
        const childFrom = from === '/' ? `/${child.name}` : `${from}/${child.name}`;
        const childTo = `${to}/${child.name}`;
        await this.copyByStreaming(childFrom, childTo, child);
      }
      return;
    }

    const readHandle = await this.provider.openRead(from);
    let writeHandle: WriteHandle;
    try {
      writeHandle = await this.provider.beginWrite(to, sourceNode.size);
    } catch (error) {
      await readHandle.close().catch(() => undefined);
      throw toHttpError(error);
    }
    try {
      let offset = 0;
      for (;;) {
        const buffer = await readHandle.read(offset, READ_CHUNK_BYTES);
        if (!buffer || buffer.length === 0) break;
        await writeHandle.write(offset, buffer);
        offset += buffer.length;
      }
      await writeHandle.finish();
    } catch (error) {
      await writeHandle.abort().catch(() => undefined);
      throw toHttpError(error);
    } finally {
      await readHandle.close().catch(() => undefined);
    }
  }

  // -------------------------------------------------------------- PROPPATCH

  private async handleProppatch(ctx: RequestContext): Promise<number> {
    const { req, res, path } = ctx;
    await drainBody(req, this.maxMetaBodyBytes);
    const node = await this.statSafe(path);
    if (!node) return sendDavError(res, 404, 'E_NOT_FOUND', 'Resource not found');
    const href = this.hrefFor(path, node.isDir);
    const xml =
      `${XML_HEADER}<D:multistatus ${DAV_NS}><D:response><D:href>${escapeXml(href)}</D:href>` +
      `<D:propstat><D:prop/><D:status>${STATUS_OK}</D:status></D:propstat></D:response></D:multistatus>`;
    return sendBuffer(res, 207, Buffer.from(xml, 'utf8'), 'application/xml; charset=utf-8');
  }

  // ------------------------------------------------------------ LOCK/UNLOCK

  private async handleLock(ctx: RequestContext): Promise<number> {
    const { req, res, path } = ctx;
    await drainBody(req, this.maxMetaBodyBytes);
    const node = await this.statSafe(path);
    if (!node) return sendDavError(res, 404, 'E_NOT_FOUND', 'Resource not found');

    const lockToken = `opaquelocktoken:${randomUUID()}`;
    const href = this.hrefFor(path, node.isDir);
    const depth = typeof req.headers.depth === 'string' && req.headers.depth.trim() === '1' ? '1' : '0';
    const xml =
      `${XML_HEADER}<D:prop ${DAV_NS}><D:lockdiscovery><D:activelock>` +
      '<D:locktype><D:write/></D:locktype><D:lockscope><D:exclusive/></D:lockscope>' +
      `<D:depth>${depth}</D:depth><D:timeout>Second-3600</D:timeout>` +
      `<D:locktoken><D:href>${escapeXml(lockToken)}</D:href></D:locktoken>` +
      `<D:lockroot><D:href>${escapeXml(href)}</D:href></D:lockroot>` +
      '</D:activelock></D:lockdiscovery></D:prop>';
    return sendBuffer(res, 200, Buffer.from(xml, 'utf8'), 'application/xml; charset=utf-8', {
      'Lock-Token': `<${lockToken}>`,
    });
  }

  private async handleUnlock(ctx: RequestContext): Promise<number> {
    await drainBody(ctx.req, this.maxMetaBodyBytes);
    return sendEmpty(ctx.res, 204);
  }
}

function syntheticRoot(): FsNode {
  const now = Date.now();
  return { name: '', isDir: true, size: 0, mtimeMs: now, ctimeMs: now, id: 'siderale-root' };
}

function parseBasicAuth(header: string): { user: string; pass: string } | null {
  const match = /^Basic\s+([A-Za-z0-9+/=]+)\s*$/i.exec(header.trim());
  if (!match) return null;
  const encoded = match[1];
  if (!encoded) return null;
  let decoded: string;
  try {
    decoded = Buffer.from(encoded, 'base64').toString('utf8');
  } catch {
    return null;
  }
  const separator = decoded.indexOf(':');
  if (separator < 0) return null;
  return { user: decoded.slice(0, separator), pass: decoded.slice(separator + 1) };
}

/** Exposed for tests and diagnostics: canonical provider path for a raw URL path. */
export function normaliseProviderPath(rawPath: string): string {
  return canonicalisePath(rawPath);
}

/** Exposed for tests: no secrets, just a sanity check on token shape. */
export function isTokenShaped(value: string): boolean {
  return /^[A-Za-z0-9_-]{32,}$/.test(value);
}
