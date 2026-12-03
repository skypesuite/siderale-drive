// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Space presentation tests.
 *
 * Telegram has no total storage quota, so the UI must only ever present the
 * used bytes and an unlimited capacity. These tests lock in that behaviour and
 * the responsible-use reminder wording.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../../src/renderer/i18n';
import {
  formatSpaceReminder,
  formatSpaceSummary,
  isSpaceOverReminder,
} from '../../src/renderer/lib/space';

const GIB = 1024 ** 3;
const used = 13_314_000_000;
const tIt = createTranslator('it');
const tEn = createTranslator('en');

test('space summary shows used bytes and never a fake quota', () => {
  // Even when an old backend still sends a numeric limit, it must be ignored.
  const summary = formatSpaceSummary(used, 2 * 1024 * GIB, 'it', tIt);
  assert.equal(summary.unlimited, true);
  assert.equal(summary.capacity, 'Illimitato');
  assert.equal(summary.used, '12,4 GB');
  assert.ok(!summary.capacity.includes('TB'), 'capacity must not render the old 2 TB quota');
  assert.ok(!summary.used.includes('%') && !summary.capacity.includes('%'), 'no quota percentages');
});

test('space summary is localised (IT/EN)', () => {
  assert.equal(formatSpaceSummary(used, null, 'en', tEn).used, '12.4 GB');
  assert.equal(formatSpaceSummary(used, null, 'en', tEn).capacity, 'Unlimited');
  assert.equal(formatSpaceSummary(used, null, 'it', tIt).capacity, 'Illimitato');
});

test('space summary handles missing usage safely', () => {
  assert.equal(formatSpaceSummary(undefined, null, 'it', tIt).used, '0 B');
  assert.equal(formatSpaceSummary(null, null, 'en', tEn).used, '0 B');
  assert.equal(
    formatSpaceSummary(Number.NaN, null, 'it', tIt).used,
    tIt('common.notAvailable'),
  );
});

test('the reminder is framed as responsible use, not a quota', () => {
  const reminder = formatSpaceReminder(50 * GIB, 'it', tIt);
  assert.match(reminder, /Promemoria/);
  assert.match(reminder, /50,0 GB/);
  assert.doesNotMatch(reminder, /limite totale|quota/i);

  const reminderEn = formatSpaceReminder(50 * GIB, 'en', tEn);
  assert.match(reminderEn, /Responsible-use/i);
  assert.match(reminderEn, /50\.0 GB/);
  assert.doesNotMatch(reminderEn, /total quota/i);
});

test('isSpaceOverReminder compares used space against the soft threshold', () => {
  assert.equal(isSpaceOverReminder(60 * GIB, 50 * GIB), true);
  assert.equal(isSpaceOverReminder(50 * GIB, 50 * GIB), true);
  assert.equal(isSpaceOverReminder(49 * GIB, 50 * GIB), false);
  assert.equal(isSpaceOverReminder(Number.NaN, 50 * GIB), false);
  assert.equal(isSpaceOverReminder(10 * GIB, 0), false);
  assert.equal(isSpaceOverReminder(10 * GIB, null), false);
});
