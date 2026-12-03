// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Error-map tests: every documented backend error code must have a localised,
 * specific message AND a practical hint so failed commands are actionable.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator, errorHintKey, errorMessageKey } from '../../src/renderer/i18n';
import { errorTextForCode } from '../../src/renderer/lib/errors';

const itTranslator = createTranslator('it');
const enTranslator = createTranslator('en');

/** Codes that must be mapped (see the v1.0.1 collaudo requirements). */
const REQUIRED_CODES = [
  'E_NOT_AUTHENTICATED',
  'E_DRIVER_MISSING',
  'E_VAULT_LOCKED',
  'E_LETTER_IN_USE',
  'E_INVALID_LETTER',
  'E_RCLONE_NOT_FOUND',
  'E_RCLONE_START_FAILED',
  'E_MOUNT_LOST',
  'E_FLOOD_WAIT',
  'E_NETWORK',
  'E_CHANNEL_NOT_FOUND',
  'E_NOT_READY',
  'E_STAGING_MISSING',
  'E_NO_API_KEY',
  'E_SESSION_EXPIRED',
  'E_TIMEOUT',
  'E_UNKNOWN',
] as const;

test('every required error code maps to a specific message and hint', () => {
  for (const code of REQUIRED_CODES) {
    const messageKey = errorMessageKey(code);
    assert.notEqual(messageKey, 'error.generic', `${code} must not fall back to the generic message`);
    assert.equal(messageKey, `error.${code}`);

    const hintKey = errorHintKey(code);
    assert.equal(hintKey, `error.hint.${code}`, `${code} must have a specific hint`);

    for (const lang of ['it', 'en'] as const) {
      const text = errorTextForCode(lang, code);
      assert.ok(text.trim().length > 0, `${code} text must not be empty (${lang})`);
      assert.ok(!text.includes('{'), `${code} text must not contain raw placeholders (${lang})`);
      assert.ok(text.length > 20, `${code} text should be a real sentence (${lang})`);
    }
  }
});

test('localised text includes both the message and the actionable hint', () => {
  const text = errorTextForCode('it', 'E_DRIVER_MISSING');
  assert.match(text, /WinFsp/);
  assert.match(text, /Installa componente/);

  const english = errorTextForCode('en', 'E_RCLONE_START_FAILED');
  assert.match(english, /rclone/i);
  assert.match(english, /antivirus/i);
});

test('error hint can be omitted when only the short message is needed', () => {
  const short = errorTextForCode('it', 'E_NETWORK', false);
  assert.match(short, /Connessione di rete/);
  assert.doesNotMatch(short, /Controlla la connessione/);
});

test('unknown and malformed codes fall back to the generic pair', () => {
  assert.equal(errorMessageKey('E_SOMETHING_NEW'), 'error.generic');
  assert.equal(errorHintKey('E_SOMETHING_NEW'), 'error.hint.generic');
  assert.equal(errorMessageKey(null), 'error.generic');
  assert.equal(errorHintKey(null), 'error.hint.generic');
  assert.doesNotThrow(() => errorTextForCode('it', 'E_SOMETHING_NEW'));
});

test('IPC invalid-argument codes with a field suffix are mapped', () => {
  assert.equal(errorMessageKey('E_INVALID_ARGUMENT:apiId'), 'error.E_INVALID_ARGUMENT');
  assert.equal(errorHintKey('E_INVALID_ARGUMENT:apiId'), 'error.hint.E_INVALID_ARGUMENT');
  const text = errorTextForCode('en', 'E_INVALID_ARGUMENT:apiHash');
  assert.match(text, /invalid/i);
  assert.match(text, /Check the fields/i);
});

test('operation-specific error titles exist for failed commands', () => {
  const operationKeys = [
    'error.op.mount',
    'error.op.unmount',
    'error.op.installDriver',
    'error.op.transfersClear',
    'error.op.syncRescan',
    'error.op.credentials',
    'error.op.encryptionEnable',
    'error.op.exportRecovery',
    'error.op.quit',
  ] as const;
  for (const key of operationKeys) {
    assert.equal(errorMessageKey(key), 'error.generic', `sanity: ${key} is not a code lookup`);
    // The keys themselves must resolve in the dictionaries (placeholder-free).
    for (const lang of ['it', 'en'] as const) {
      const translator = lang === 'it' ? itTranslator : enTranslator;
      const text = translator(key);
      assert.ok(text.length > 0);
      assert.ok(!text.includes('{'), `${key} (${lang}) must not contain placeholders`);
    }
  }
});
