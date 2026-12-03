// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * i18n parity tests: the Italian dictionary is the source of truth and the
 * English one must implement exactly the same keys with non-empty values.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { it as italian } from '../../src/shared/locales/it';
import { en as english } from '../../src/shared/locales/en';

const italianKeys = Object.keys(italian).sort();
const englishKeys = Object.keys(english).sort();

function placeholders(message: string): string[] {
  return Array.from(message.matchAll(/\{(\w+)\}/g), (match) => match[1] ?? '').sort();
}

test('italian and english dictionaries expose the same keys', () => {
  const missingInEnglish = italianKeys.filter((key) => !(key in english));
  const missingInItalian = englishKeys.filter((key) => !(key in italian));

  assert.deepEqual(missingInEnglish, [], `keys missing from en.ts: ${missingInEnglish.join(', ')}`);
  assert.deepEqual(missingInItalian, [], `keys missing from it.ts: ${missingInItalian.join(', ')}`);
  assert.deepEqual(englishKeys, italianKeys);
});

test('every message is a non-empty string', () => {
  for (const key of italianKeys) {
    const value = (italian as Record<string, string>)[key] ?? '';
    assert.equal(typeof value, 'string', `it.${key} must be a string`);
    assert.ok(value.trim().length > 0, `it.${key} must not be empty`);
  }
  for (const key of englishKeys) {
    const value = (english as Record<string, string>)[key] ?? '';
    assert.equal(typeof value, 'string', `en.${key} must be a string`);
    assert.ok(value.trim().length > 0, `en.${key} must not be empty`);
    assert.equal(value, value.trim(), `en.${key} must not have leading/trailing spaces`);
  }
});

test('interpolation placeholders match between languages', () => {
  for (const key of italianKeys) {
    const italianPlaceholders = placeholders((italian as Record<string, string>)[key] ?? '');
    const englishPlaceholders = placeholders((english as Record<string, string>)[key] ?? '');
    assert.deepEqual(
      englishPlaceholders,
      italianPlaceholders,
      `placeholder mismatch for "${key}" (it: ${italianPlaceholders.join(',')} / en: ${englishPlaceholders.join(',')})`,
    );
  }
});

test('no message contains emoji or control characters', () => {
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  for (const key of italianKeys) {
    for (const [lang, dictionary] of [
      ['it', italian],
      ['en', english],
    ] as const) {
      const value = (dictionary as Record<string, string>)[key] ?? '';
      assert.ok(!emoji.test(value), `${lang}.${key} must not contain emoji`);
      assert.ok(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value), `${lang}.${key} control chars`);
    }
  }
});

test('key naming follows the dot namespace convention', () => {
  for (const key of italianKeys) {
    assert.match(key, /^[a-z][A-Za-z0-9]*(\.[A-Za-z0-9_]+)+$/, `unexpected message key "${key}"`);
  }
});
