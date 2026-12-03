// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * WebDAV protocol tests against the real src/main/mount/webdav-server.ts
 * (bundled to ESM by scripts/test-mount.mjs) with an in-memory DriveProvider.
 *
 * These tests speak raw HTTP to a loopback port: exactly what rclone does.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  FakeProvider,
  FakeProviderWithCopy,
  FIXED_ISO,
  FIXED_RFC1123,
  httpRequest,
  loadMountModule,
  startDavServer,
} from './helpers.mjs';

const HELLO = 'Hello Siderale!';
const HELLO_LENGTH = Buffer.byteLength(HELLO);

let provider;
let server;

function freshProvider() {
  return new FakeProvider().addDir('/docs').addFile('/hello.txt', HELLO);
}

test.beforeEach(async () => {
  provider = freshProvider();
  server = await startDavServer(provider);
});

test.afterEach(async () => {
  if (server) await server.close();
  server = null;
});

// --------------------------------------------------------------------------
// Authentication and transport hardening
// --------------------------------------------------------------------------

test('rejects requests without the capability token (401)', async () => {
  const response = await server.rawRequest({ path: '/hello.txt' });
  assert.equal(response.status, 401);
  assert.match(String(response.headers['www-authenticate']), /Basic realm="Siderale Drive"/);
});

test('rejects requests with a wrong capability token (401)', async () => {
  const response = await server.rawRequest({ path: '/not-the-token/hello.txt' });
  assert.equal(response.status, 401);
});

test('accepts HTTP Basic auth with user siderale + token', async () => {
  const credentials = Buffer.from(`siderale:${server.token}`).toString('base64');
  const response = await server.rawRequest({
    method: 'PROPFIND',
    path: '/',
    headers: { Authorization: `Basic ${credentials}`, Depth: '0' },
  });
  assert.equal(response.status, 207);
  assert.match(response.text, /<D:multistatus/);
});

test('rejects HTTP Basic auth with the wrong password', async () => {
  const credentials = Buffer.from('siderale:wrong').toString('base64');
  const response = await server.rawRequest({
    method: 'PROPFIND',
    path: '/',
    headers: { Authorization: `Basic ${credentials}`, Depth: '0' },
  });
  assert.equal(response.status, 401);
});

test('refuses non-loopback Host headers (DNS rebinding guard)', async () => {
  const response = await server.rawRequest({ path: '/hello.txt', hostHeader: 'evil.example' });
  assert.equal(response.status, 400);
});

test('never writes the capability token into logs', async () => {
  await server.request({ method: 'GET', path: '/hello.txt' });
  await server.request({ method: 'PROPFIND', path: '/', headers: { Depth: '1' } });
  await server.request({ method: 'PUT', path: '/new.txt', body: 'x', headers: { 'Content-Type': 'text/plain' } });
  assert.ok(server.logger.lines.length > 0, 'server logged requests at debug level');
  for (const line of server.logger.lines) {
    assert.ok(!line.includes(server.token), `log line leaked the token: ${line}`);
  }
});

test('OPTIONS advertises DAV 1,2 and the supported methods', async () => {
  const response = await server.request({ method: 'OPTIONS', path: '/' });
  assert.equal(response.status, 200);
  assert.match(String(response.headers.dav), /(^|,)\s*1\s*(,|$)/);
  assert.match(String(response.headers.dav), /(^|,)\s*2\s*(,|$)/);
  assert.equal(response.headers['ms-author-via'], 'DAV');
  assert.match(String(response.headers.allow), /PROPFIND/);
  assert.match(String(response.headers.allow), /MOVE/);
  assert.match(String(response.headers.allow), /LOCK/);
});

test('unsupported methods return 405 with an Allow header', async () => {
  const response = await server.request({ method: 'TRACE', path: '/' });
  assert.equal(response.status, 405);
  assert.match(String(response.headers.allow), /PROPFIND/);
});

// --------------------------------------------------------------------------
// PROPFIND
// --------------------------------------------------------------------------

test('PROPFIND depth 0 returns a valid multistatus document for a file', async () => {
  const response = await server.request({ method: 'PROPFIND', path: '/hello.txt', headers: { Depth: '0' } });
  assert.equal(response.status, 207);
  assert.match(String(response.headers['content-type']), /application\/xml/);
  assert.match(response.text, /^<\?xml version="1\.0" encoding="utf-8"\?>/);
  assert.match(response.text, /<D:multistatus xmlns:D="DAV:">/);
  assert.equal((response.text.match(/<D:response>/g) ?? []).length, 1);
  assert.match(response.text, new RegExp(`<D:href>/${escapeRegExp(server.token)}/hello\\.txt</D:href>`));
  assert.match(response.text, /<D:resourcetype\/>/);
  assert.match(response.text, new RegExp(`<D:getcontentlength>${HELLO_LENGTH}</D:getcontentlength>`));
  assert.match(response.text, new RegExp(`<D:getlastmodified>${escapeRegExp(FIXED_RFC1123)}</D:getlastmodified>`));
  assert.match(response.text, new RegExp(`<D:creationdate>${escapeRegExp(FIXED_ISO)}</D:creationdate>`));
  assert.match(response.text, /<D:getetag>&quot;[^&]+&quot;<\/D:getetag>/);
  assert.match(response.text, /<D:getcontenttype>text\/plain; charset=utf-8<\/D:getcontenttype>/);
  assert.match(response.text, /<D:status>HTTP\/1\.1 200 OK<\/D:status>/);
});

test('PROPFIND depth 0 on the root marks it as a collection with a trailing slash', async () => {
  const response = await server.request({ method: 'PROPFIND', path: '/', headers: { Depth: '0' } });
  assert.equal(response.status, 207);
  assert.match(response.text, new RegExp(`<D:href>/${escapeRegExp(server.token)}/</D:href>`));
  assert.match(response.text, /<D:resourcetype><D:collection\/><\/D:resourcetype>/);
  assert.match(response.text, /<D:getcontentlength>0<\/D:getcontentlength>/);
});

test('PROPFIND depth 1 lists children with encoded hrefs and collection types', async () => {
  provider.addDir('/docs/empty');
  provider.addFile('/docs/a & b.txt', 'ampersand');
  provider.addFile('/docs/caffè.txt', 'unicode');

  const response = await server.request({ method: 'PROPFIND', path: '/docs', headers: { Depth: '1' } });
  assert.equal(response.status, 207);
  const responses = response.text.match(/<D:response>/g) ?? [];
  assert.equal(responses.length, 4, 'self + three children');

  assert.match(response.text, new RegExp(`<D:href>/${escapeRegExp(server.token)}/docs/</D:href>`));
  assert.match(response.text, /<D:href>\/[^<]*\/docs\/a%20%26%20b\.txt<\/D:href>/);
  assert.match(response.text, /<D:href>\/[^<]*\/docs\/caff%C3%A8\.txt<\/D:href>/);
  assert.match(response.text, /<D:href>\/[^<]*\/docs\/empty\/<\/D:href>/);
  // XML escaping of the display name happens inside the XML document.
  assert.match(response.text, /<D:displayname>a &amp; b\.txt<\/D:displayname>/);
  // The directory entry carries a collection resourcetype.
  assert.match(response.text, /<D:resourcetype><D:collection\/><\/D:resourcetype>/);
});

test('PROPFIND depth infinity is refused with 403', async () => {
  const response = await server.request({ method: 'PROPFIND', path: '/', headers: { Depth: 'infinity' } });
  assert.equal(response.status, 403);
});

test('PROPFIND on a missing resource returns 404', async () => {
  const response = await server.request({ method: 'PROPFIND', path: '/missing', headers: { Depth: '0' } });
  assert.equal(response.status, 404);
  assert.match(response.text, /<D:error xmlns:D="DAV:">/);
});

// --------------------------------------------------------------------------
// GET / HEAD / Range
// --------------------------------------------------------------------------

test('GET returns the full body with entity headers', async () => {
  const response = await server.request({ method: 'GET', path: '/hello.txt' });
  assert.equal(response.status, 200);
  assert.equal(response.text, HELLO);
  assert.equal(Number(response.headers['content-length']), HELLO_LENGTH);
  assert.equal(response.headers['accept-ranges'], 'bytes');
  assert.match(String(response.headers.etag), /^".+"$/);
  assert.equal(response.headers['last-modified'], FIXED_RFC1123);
});

test('GET honours a closed byte range with 206 and Content-Range', async () => {
  const response = await server.request({ method: 'GET', path: '/hello.txt', headers: { Range: 'bytes=0-4' } });
  assert.equal(response.status, 206);
  assert.equal(response.text, 'Hello');
  assert.equal(response.headers['content-range'], `bytes 0-4/${HELLO_LENGTH}`);
  assert.equal(Number(response.headers['content-length']), 5);
});

test('GET honours a suffix byte range', async () => {
  const response = await server.request({ method: 'GET', path: '/hello.txt', headers: { Range: 'bytes=-6' } });
  assert.equal(response.status, 206);
  assert.equal(response.text, 'erale!');
  assert.equal(response.headers['content-range'], `bytes 9-14/${HELLO_LENGTH}`);
});

test('GET honours an open-ended byte range', async () => {
  const response = await server.request({ method: 'GET', path: '/hello.txt', headers: { Range: 'bytes=6-' } });
  assert.equal(response.status, 206);
  assert.equal(response.text, 'Siderale!');
  assert.equal(response.headers['content-range'], `bytes 6-14/${HELLO_LENGTH}`);
});

test('GET clamps an over-long range to the end of the file', async () => {
  const response = await server.request({ method: 'GET', path: '/hello.txt', headers: { Range: 'bytes=10-99999' } });
  assert.equal(response.status, 206);
  assert.equal(response.text, 'rale!');
  assert.equal(response.headers['content-range'], `bytes 10-14/${HELLO_LENGTH}`);
});

test('GET returns 416 for an unsatisfiable range', async () => {
  const response = await server.request({ method: 'GET', path: '/hello.txt', headers: { Range: 'bytes=999-' } });
  assert.equal(response.status, 416);
  assert.equal(response.headers['content-range'], `bytes */${HELLO_LENGTH}`);
});

test('GET ignores syntactically invalid and multipart ranges', async () => {
  const invalid = await server.request({ method: 'GET', path: '/hello.txt', headers: { Range: 'bytes=abc' } });
  assert.equal(invalid.status, 200);
  assert.equal(invalid.text, HELLO);
  const multipart = await server.request({ method: 'GET', path: '/hello.txt', headers: { Range: 'bytes=0-1,3-4' } });
  assert.equal(multipart.status, 200);
  assert.equal(multipart.text, HELLO);
});

test('HEAD returns the entity headers without a body', async () => {
  const response = await server.request({ method: 'HEAD', path: '/hello.txt' });
  assert.equal(response.status, 200);
  assert.equal(response.body.length, 0);
  assert.equal(Number(response.headers['content-length']), HELLO_LENGTH);
  assert.equal(response.headers['accept-ranges'], 'bytes');
});

test('GET returns 304 when If-None-Match matches the ETag', async () => {
  const first = await server.request({ method: 'GET', path: '/hello.txt' });
  const etag = String(first.headers.etag);
  const response = await server.request({ method: 'GET', path: '/hello.txt', headers: { 'If-None-Match': etag } });
  assert.equal(response.status, 304);
  assert.equal(response.body.length, 0);
});

test('GET on a missing file returns 404 and on a directory 405', async () => {
  const missing = await server.request({ method: 'GET', path: '/nope.txt' });
  assert.equal(missing.status, 404);
  const directory = await server.request({ method: 'GET', path: '/docs' });
  assert.equal(directory.status, 405);
});

test('provider read errors are mapped to the right HTTP status', async () => {
  provider.setFailure('openRead', '/hello.txt', Object.assign(new Error('denied'), { code: 'EACCES' }));
  const response = await server.request({ method: 'GET', path: '/hello.txt' });
  assert.equal(response.status, 403);
});

test('GET serves percent-encoded unicode and space file names', async () => {
  provider.addFile('/docs/caffè & co.txt', 'encoded ok');
  const encoded = encodeURIComponent('caffè & co.txt');
  const response = await server.request({ method: 'GET', path: `/docs/${encoded}` });
  assert.equal(response.status, 200);
  assert.equal(response.text, 'encoded ok');
});

// --------------------------------------------------------------------------
// PUT
// --------------------------------------------------------------------------

test('PUT creates a file (201) and GET returns the same bytes', async () => {
  const payload = Buffer.from('Written through WebDAV');
  const response = await server.request({ method: 'PUT', path: '/upload.bin', body: payload });
  assert.equal(response.status, 201);
  const read = await server.request({ method: 'GET', path: '/upload.bin' });
  assert.equal(read.status, 200);
  assert.deepEqual(read.body, payload);
  assert.deepEqual(provider.contents.get('/upload.bin'), payload);
});

test('PUT on an existing file returns 204 and replaces the content', async () => {
  const first = await server.request({ method: 'PUT', path: '/hello.txt', body: 'one' });
  assert.equal(first.status, 204);
  const second = await server.request({ method: 'PUT', path: '/hello.txt', body: 'two' });
  assert.equal(second.status, 204);
  const read = await server.request({ method: 'GET', path: '/hello.txt' });
  assert.equal(read.text, 'two');
});

test('PUT accepts a chunked body without Content-Length', async () => {
  const chunks = [Buffer.from('chunked '), Buffer.from('body'), Buffer.from('!')];
  const response = await server.request({ method: 'PUT', path: '/chunked.txt', chunked: chunks });
  assert.equal(response.status, 201);
  const read = await server.request({ method: 'GET', path: '/chunked.txt' });
  assert.equal(read.text, 'chunked body!');
});

test('PUT calls provider finish exactly once', async () => {
  await server.request({ method: 'PUT', path: '/once.bin', body: 'abc' });
  const stats = provider.writeStats.get('/once.bin');
  assert.ok(stats);
  assert.equal(stats.finish, 1);
  assert.equal(stats.abort, 0);
});

test('PUT passes the announced size to beginWrite (and -1 when chunked)', async () => {
  await server.request({ method: 'PUT', path: '/sized.bin', body: '1234567890' });
  const announced = provider.beginWriteSizes.find((entry) => entry.path === '/sized.bin');
  assert.deepEqual(announced, { path: '/sized.bin', size: 10 });
  await server.request({ method: 'PUT', path: '/unsized.bin', chunked: [Buffer.from('abc')] });
  const chunked = provider.beginWriteSizes.find((entry) => entry.path === '/unsized.bin');
  assert.deepEqual(chunked, { path: '/unsized.bin', size: -1 });
});

test('PUT without an existing parent returns 409', async () => {
  const response = await server.request({ method: 'PUT', path: '/missing/parent.txt', body: 'x' });
  assert.equal(response.status, 409);
});

test('PUT over a directory returns 409', async () => {
  const response = await server.request({ method: 'PUT', path: '/docs', body: 'x' });
  assert.equal(response.status, 409);
});

test('PUT honours If-Match and returns 412 on mismatch', async () => {
  const response = await server.request({
    method: 'PUT',
    path: '/hello.txt',
    body: 'nope',
    headers: { 'If-Match': '"definitely-not-the-etag"' },
  });
  assert.equal(response.status, 412);
  assert.equal(provider.contents.get('/hello.txt')?.toString(), HELLO);
});

test('PUT maps provider ENOSPC to 507', async () => {
  provider.setFailure('beginWrite', '/full.bin', Object.assign(new Error('disk full'), { code: 'ENOSPC' }));
  const response = await server.request({ method: 'PUT', path: '/full.bin', body: 'x' });
  assert.equal(response.status, 507);
});

test('PUT aborts the provider upload when the client disconnects', async () => {
  await new Promise((resolve) => {
    const request = http.request(
      {
        host: '127.0.0.1',
        port: server.port,
        method: 'PUT',
        path: `/${server.token}/broken.bin`,
        headers: { 'Content-Length': '100000' },
      },
      (response) => {
        response.resume();
        response.on('end', resolve);
      },
    );
    request.on('error', () => resolve());
    request.write(Buffer.alloc(10));
    setTimeout(() => {
      request.destroy();
      resolve();
    }, 50);
  });

  const deadline = Date.now() + 3000;
  let stats = provider.writeStats.get('/broken.bin');
  while (Date.now() < deadline && (!stats || stats.abort < 1)) {
    await new Promise((resolve) => setTimeout(resolve, 25));
    stats = provider.writeStats.get('/broken.bin');
  }
  assert.ok(stats, 'beginWrite was called');
  assert.equal(stats.abort, 1, 'provider abort() was called exactly once');
  assert.equal(stats.finish, 0, 'provider finish() was not called');
  assert.equal(provider.entries.has('/broken.bin'), false, 'aborted upload is not published');
});

test('PUT body larger than maxPutBytes is refused with 413', async () => {
  const small = await startDavServer(new FakeProvider(), { maxPutBytes: 8 });
  try {
    const response = await httpRequest(small.port, {
      method: 'PUT',
      path: '/big.bin',
      token: small.token,
      body: Buffer.alloc(32, 0x61),
    });
    assert.equal(response.status, 413);
  } finally {
    await small.close();
  }
});

// --------------------------------------------------------------------------
// MKCOL
// --------------------------------------------------------------------------

test('MKCOL creates a directory (201)', async () => {
  const response = await server.request({ method: 'MKCOL', path: '/newdir' });
  assert.equal(response.status, 201);
  assert.ok(provider.entries.get('/newdir')?.isDir);
  const listing = await server.request({ method: 'PROPFIND', path: '/', headers: { Depth: '1' } });
  assert.match(listing.text, /newdir\//);
});

test('MKCOL on an existing resource returns 405', async () => {
  const response = await server.request({ method: 'MKCOL', path: '/docs' });
  assert.equal(response.status, 405);
});

test('MKCOL without an existing parent returns 409', async () => {
  const response = await server.request({ method: 'MKCOL', path: '/nope/child' });
  assert.equal(response.status, 409);
});

test('MKCOL with a request body is refused with 415', async () => {
  const response = await server.request({ method: 'MKCOL', path: '/withbody', body: '<x/>' });
  assert.equal(response.status, 415);
});

// --------------------------------------------------------------------------
// MOVE / COPY
// --------------------------------------------------------------------------

test('MOVE renames a file using an absolute URL Destination (201)', async () => {
  const destination = `${server.url}renamed.txt`;
  const response = await server.request({ method: 'MOVE', path: '/hello.txt', headers: { Destination: destination } });
  assert.equal(response.status, 201);
  assert.equal(provider.contents.has('/hello.txt'), false);
  const read = await server.request({ method: 'GET', path: '/renamed.txt' });
  assert.equal(read.text, HELLO);
});

test('MOVE accepts an absolute-path Destination', async () => {
  const response = await server.request({
    method: 'MOVE',
    path: '/hello.txt',
    headers: { Destination: `/${server.token}/path-form.txt` },
  });
  assert.equal(response.status, 201);
  assert.equal(provider.contents.get('/path-form.txt')?.toString(), HELLO);
});

test('MOVE overwrites by default (204) but refuses with Overwrite: F (412)', async () => {
  provider.addFile('/destination.txt', 'old');
  const refused = await server.request({
    method: 'MOVE',
    path: '/hello.txt',
    headers: { Destination: `${server.url}destination.txt`, Overwrite: 'F' },
  });
  assert.equal(refused.status, 412);
  assert.equal(provider.contents.get('/hello.txt')?.toString(), HELLO, 'source untouched');

  const allowed = await server.request({
    method: 'MOVE',
    path: '/hello.txt',
    headers: { Destination: `${server.url}destination.txt` },
  });
  assert.equal(allowed.status, 204);
  assert.equal(provider.contents.get('/destination.txt')?.toString(), HELLO);
});

test('MOVE moves directories recursively', async () => {
  provider.addFile('/docs/note.txt', 'note');
  const response = await server.request({
    method: 'MOVE',
    path: '/docs',
    headers: { Destination: `${server.url}documents` },
  });
  assert.equal(response.status, 201);
  assert.equal(provider.entries.has('/docs'), false);
  assert.equal(provider.contents.get('/documents/note.txt')?.toString(), 'note');
});

test('MOVE requires a valid Destination header', async () => {
  const missing = await server.request({ method: 'MOVE', path: '/hello.txt' });
  assert.equal(missing.status, 400);
  const noToken = await server.request({ method: 'MOVE', path: '/hello.txt', headers: { Destination: '/no-token.txt' } });
  assert.equal(noToken.status, 400);
});

test('MOVE of a missing source returns 404', async () => {
  const response = await server.request({
    method: 'MOVE',
    path: '/missing.txt',
    headers: { Destination: `${server.url}other.txt` },
  });
  assert.equal(response.status, 404);
});

test('COPY uses provider.copy when available', async () => {
  const copyProvider = new FakeProviderWithCopy().addFile('/source.txt', 'copy me');
  const copyServer = await startDavServer(copyProvider);
  try {
    const response = await httpRequest(copyServer.port, {
      method: 'COPY',
      path: '/source.txt',
      token: copyServer.token,
      headers: { Destination: `${copyServer.url}copy.txt` },
    });
    assert.equal(response.status, 201);
    assert.equal(copyProvider.copyCalls.length, 1);
    assert.deepEqual(copyProvider.copyCalls[0], { from: '/source.txt', to: '/copy.txt' });
    assert.equal(copyProvider.contents.get('/copy.txt')?.toString(), 'copy me');
  } finally {
    await copyServer.close();
  }
});

test('COPY falls back to read + write streaming without provider.copy', async () => {
  provider.addFile('/docs/child.txt', 'nested');
  const fileCopy = await server.request({
    method: 'COPY',
    path: '/hello.txt',
    headers: { Destination: `${server.url}hello-copy.txt` },
  });
  assert.equal(fileCopy.status, 201);
  assert.equal(provider.contents.get('/hello-copy.txt')?.toString(), HELLO);

  const treeCopy = await server.request({
    method: 'COPY',
    path: '/docs',
    headers: { Destination: `${server.url}docs-copy` },
  });
  assert.equal(treeCopy.status, 201);
  assert.equal(provider.contents.get('/docs-copy/child.txt')?.toString(), 'nested');
});

test('COPY respects Overwrite: F', async () => {
  provider.addFile('/taken.txt', 'existing');
  const response = await server.request({
    method: 'COPY',
    path: '/hello.txt',
    headers: { Destination: `${server.url}taken.txt`, Overwrite: 'F' },
  });
  assert.equal(response.status, 412);
});

// --------------------------------------------------------------------------
// DELETE
// --------------------------------------------------------------------------

test('DELETE removes a file with 204', async () => {
  const response = await server.request({ method: 'DELETE', path: '/hello.txt' });
  assert.equal(response.status, 204);
  assert.equal(provider.entries.has('/hello.txt'), false);
  const read = await server.request({ method: 'GET', path: '/hello.txt' });
  assert.equal(read.status, 404);
});

test('DELETE removes a directory tree with 204', async () => {
  provider.addDir('/docs/deep').addFile('/docs/deep/file.txt', 'deep');
  const response = await server.request({ method: 'DELETE', path: '/docs' });
  assert.equal(response.status, 204);
  assert.equal(provider.entries.has('/docs'), false);
  assert.equal(provider.entries.has('/docs/deep/file.txt'), false);
});

test('DELETE on a missing path returns 404 and on the root 403', async () => {
  const missing = await server.request({ method: 'DELETE', path: '/nope' });
  assert.equal(missing.status, 404);
  const root = await server.request({ method: 'DELETE', path: '/' });
  assert.equal(root.status, 403);
});

// --------------------------------------------------------------------------
// PROPPATCH / LOCK / UNLOCK
// --------------------------------------------------------------------------

test('PROPPATCH returns a 207 multistatus and ignores properties', async () => {
  const body = '<?xml version="1.0"?><D:propertyupdate xmlns:D="DAV:"><D:set><D:prop><D:displayname>x</D:displayname></D:prop></D:set></D:propertyupdate>';
  const response = await server.request({
    method: 'PROPPATCH',
    path: '/hello.txt',
    body,
    headers: { 'Content-Type': 'application/xml' },
  });
  assert.equal(response.status, 207);
  assert.match(response.text, /<D:multistatus xmlns:D="DAV:">/);
  assert.match(response.text, /HTTP\/1\.1 200 OK/);
});

test('LOCK returns a valid lock token and UNLOCK accepts it', async () => {
  const lockBody =
    '<?xml version="1.0"?><D:lockinfo xmlns:D="DAV:"><D:lockscope><D:exclusive/></D:lockscope>' +
    '<D:locktype><D:write/></D:locktype><D:owner>tests</D:owner></D:lockinfo>';
  const response = await server.request({
    method: 'LOCK',
    path: '/hello.txt',
    body: lockBody,
    headers: { 'Content-Type': 'application/xml', Depth: '0' },
  });
  assert.equal(response.status, 200);
  const lockToken = String(response.headers['lock-token'] ?? '');
  assert.match(lockToken, /^<opaquelocktoken:[0-9a-f-]+>$/);
  assert.match(response.text, /<D:lockdiscovery>/);
  assert.match(response.text, /<D:locktoken>/);

  const unlock = await server.request({ method: 'UNLOCK', path: '/hello.txt', headers: { 'Lock-Token': lockToken } });
  assert.equal(unlock.status, 204);
});

// --------------------------------------------------------------------------
// Path safety
// --------------------------------------------------------------------------

test('rejects every path traversal shape with 400', async () => {
  const attempts = [
    '/../secret',
    '/%2e%2e/secret',
    '/docs/../hello.txt',
    '/docs/..%2Fsecret',
    '/docs/%2e%2e/secret',
    '/..%5Csecret',
    '/CON',
    '/nul.txt',
    '/a%00b',
  ];
  for (const attempt of attempts) {
    const response = await server.request({ method: 'GET', path: attempt });
    assert.equal(response.status, 400, `expected 400 for ${attempt}, got ${response.status}`);
  }
});

test('normalises literal backslashes into path separators', async () => {
  provider.addFile('/docs/a.txt', 'backslash ok');
  const response = await server.request({ method: 'GET', path: '/docs\\a.txt' });
  assert.equal(response.status, 200);
  assert.equal(response.text, 'backslash ok');
});

test('collapses duplicate slashes', async () => {
  const response = await server.request({ method: 'GET', path: '//hello.txt' });
  assert.equal(response.status, 200);
  assert.equal(response.text, HELLO);
});

test('rejects Windows reserved device names instead of touching the provider', async () => {
  const response = await server.request({ method: 'PUT', path: '/LPT1', body: 'x' });
  assert.equal(response.status, 400);
  assert.equal(provider.writeStats.has('/LPT1'), false);
});

// --------------------------------------------------------------------------
// Request limits
// --------------------------------------------------------------------------

test('metadata bodies above maxMetaBodyBytes are refused with 413', async () => {
  const small = await startDavServer(new FakeProvider(), { maxMetaBodyBytes: 64 });
  try {
    const response = await httpRequest(small.port, {
      method: 'PROPFIND',
      path: '/',
      token: small.token,
      headers: { Depth: '0', 'Content-Type': 'application/xml' },
      body: `<D:propfind xmlns:D="DAV:"><D:prop>${'x'.repeat(200)}</D:prop></D:propfind>`,
    });
    assert.equal(response.status, 413);
  } finally {
    await small.close();
  }
});

// --------------------------------------------------------------------------
// Token rotation / urlFor
// --------------------------------------------------------------------------

test('rotateToken invalidates the previous URL immediately', async () => {
  const oldToken = server.token;
  const newToken = server.server.rotateToken();
  assert.notEqual(newToken, oldToken);
  const oldUrl = await server.rawRequest({ path: `/${oldToken}/hello.txt` });
  assert.equal(oldUrl.status, 401);
  const newUrl = await server.rawRequest({ path: `/${newToken}/hello.txt` });
  assert.equal(newUrl.status, 200);
});

test('urlFor returns a token-prefixed URL for provider paths', async () => {
  const mount = await loadMountModule();
  assert.ok(mount.isTokenShaped(server.token));
  assert.equal(server.server.urlFor('/'), server.url);
  assert.equal(server.server.urlFor('/docs/a b.txt'), `${server.url}docs/a%20b.txt`);
});

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
