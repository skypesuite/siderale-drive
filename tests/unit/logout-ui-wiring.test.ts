// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (file: string): string => fs.readFileSync(file, 'utf8');

test('logout is wired in Settings and in the sidebar account menu', () => {
  const settingsPage = read('src/renderer/pages/SettingsPage.tsx');
  const sidebar = read('src/renderer/components/Sidebar.tsx');

  // The Account section is part of the settings navigation and renders the
  // account details plus the sign-out action.
  assert.match(settingsPage, /id: 'account'/);
  assert.match(settingsPage, /settings\.account\.logout/);
  assert.match(settingsPage, /api\.auth\.logout\(\)/);

  // The account card in the bottom-left corner exposes the same action in a
  // dedicated menu, next to the settings entry.
  assert.match(sidebar, /sidebar\.accountLogout/);
  assert.match(sidebar, /api\.auth\.logout\(\)/);
  assert.match(sidebar, /role="menu"/);

  // Exactly the two expected UI call sites invoke the logout IPC.
  const calls = [...(settingsPage + sidebar).matchAll(/api\.auth\.logout\(\)/g)].length;
  assert.equal(calls, 2);

  // Keep account sign-out and app quit clearly distinct.
  assert.match(settingsPage, /settings\.dangerQuit/);
  assert.doesNotMatch(settingsPage, /settings\.dangerLogout/);
});

test('logout confirmation is explicit in Italian and English', () => {
  for (const [file, phrases] of [
    [
      'src/shared/locales/it.ts',
      ['unità S:', 'smontata', 'trasferimenti', 'sessione su questo PC', 'QR', 'credenziali API restano intatti'],
    ],
    [
      'src/shared/locales/en.ts',
      ['S: drive', 'unmounted', 'transfers', 'session on this PC', 'QR', 'API credentials are kept'],
    ],
  ] as const) {
    const text = read(file);
    for (const phrase of phrases) assert.ok(text.includes(phrase), `${file} missing: ${phrase}`);
    assert.match(text, /logoutConfirmTitle/);
    assert.match(text, /logoutConfirmAction/);
  }
});
