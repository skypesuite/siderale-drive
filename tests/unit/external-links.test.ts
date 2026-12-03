// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAllowedExternalUrl,
  projectUrl,
  redactUrlForLog,
} from '../../src/main/security/external-links';

const EMPTY_ENV: Record<string, string | undefined> = {};

test('allowlist accepts only the Telegram https hosts (exact)', () => {
  for (const url of [
    'https://telegram.org',
    'https://telegram.org/',
    'https://telegram.org/api/auth',
    'https://core.telegram.org/api/auth#test-accounts',
    'https://my.telegram.org/apps',
    'https://TELEGRAM.ORG/',
  ]) {
    assert.equal(isAllowedExternalUrl(url, EMPTY_ENV), true, url);
  }
});

test('allowlist rejects non-https, credentials and non-allowlisted hosts', () => {
  const blocked = [
    'http://telegram.org',
    'http://my.telegram.org/apps',
    'ftp://telegram.org',
    'javascript:alert(1)',
    'file:///C:/Windows/System32/calc.exe',
    'data:text/html,<script>alert(1)</script>',
    'mailto:someone@example.com',
    'https://www.telegram.org',
    'https://evil.telegram.org',
    'https://telegram.org.evil.com',
    'https://evil-telegram.org',
    'https://my-telegram.org',
    'https://telegram.org@evil.com',
    'https://user:password@telegram.org',
    'https://user@telegram.org',
    'https://telegram.org:8443/',
    'https://evil.com/telegram.org',
    '',
    'not a url',
  ];
  for (const url of blocked) {
    assert.equal(isAllowedExternalUrl(url, EMPTY_ENV), false, url);
  }
});

test('project URL env adds exactly its https host', () => {
  const env = { SIDERALE_PROJECT_URL: 'https://siderale.example/project' };
  assert.equal(isAllowedExternalUrl('https://siderale.example', env), true);
  assert.equal(isAllowedExternalUrl('https://siderale.example/download', env), true);
  assert.equal(isAllowedExternalUrl('https://other.siderale.example', env), false);
  assert.equal(isAllowedExternalUrl('http://siderale.example', env), false);
  // A hostile/invalid env value must not add anything.
  assert.equal(isAllowedExternalUrl('https://evil.example', { SIDERALE_PROJECT_URL: 'http://evil.example' }), false);
  assert.equal(isAllowedExternalUrl('https://evil.example', { SIDERALE_PROJECT_URL: 'javascript:alert(1)' }), false);
  assert.equal(projectUrl(EMPTY_ENV), null);
  assert.equal(projectUrl({ SIDERALE_PROJECT_URL: 'https://siderale.example/project' }), 'https://siderale.example/project');
});

test('redactUrlForLog never logs query strings, fragments or credentials', () => {
  const redacted = redactUrlForLog('https://evil.example/secret-path?token=SUPERSECRET#fragment');
  assert.ok(redacted.includes('evil.example'), redacted);
  assert.ok(!redacted.includes('SUPERSECRET'), redacted);
  assert.ok(!redacted.includes('token='), redacted);
  assert.ok(!redacted.includes('fragment'), redacted);

  const credentials = redactUrlForLog('https://user:password@evil.example/');
  assert.ok(!credentials.includes('password'), credentials);

  assert.equal(redactUrlForLog('javascript:alert(1)').includes('alert'), false);
  assert.equal(redactUrlForLog(''), '[empty]');
  assert.equal(redactUrlForLog('not a url at all'), '[invalid-url]');
});
