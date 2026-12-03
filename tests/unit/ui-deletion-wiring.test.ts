// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Static wiring tests for the Siderale Drive 1.1.0 renderer work:
 * permanent deletion (drive + transfers), pending-deletion banner, log/history
 * privacy action, recovery export result handling and the startup vault
 * passphrase prompt. These tests never touch a real Telegram account: they
 * inspect the shipped sources and the IT/EN dictionaries.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { it as italian } from '../../src/shared/locales/it';
import { en as english } from '../../src/shared/locales/en';

const read = (file: string): string => fs.readFileSync(file, 'utf8');

const DRIVE_PAGE = 'src/renderer/pages/DrivePage.tsx';
const TRANSFERS_PAGE = 'src/renderer/pages/TransfersPage.tsx';
const SETTINGS_PAGE = 'src/renderer/pages/SettingsPage.tsx';
const APP = 'src/renderer/App.tsx';
const API_COMPAT = 'src/renderer/lib/api-compat.ts';
const UNLOCK_PROMPT = 'src/renderer/components/UnlockPrompt.tsx';
const DELETE_CONFIRM = 'src/renderer/components/DeleteConfirm.tsx';
const DELETION_NOTICE = 'src/renderer/components/DeletionNotice.tsx';
const ACTION_MENU = 'src/renderer/components/ActionMenu.tsx';

test('contact sheet: every 1.1.0 UI file exists', () => {
  for (const file of [
    DRIVE_PAGE,
    TRANSFERS_PAGE,
    SETTINGS_PAGE,
    APP,
    API_COMPAT,
    UNLOCK_PROMPT,
    DELETE_CONFIRM,
    DELETION_NOTICE,
    ACTION_MENU,
  ]) {
    assert.ok(fs.existsSync(file), `${file} must exist`);
  }
});

test('drive.remove contract is adapted in one place and used by the Drive page', () => {
  const compat = read(API_COMPAT);
  assert.match(compat, /drive\.remove\(paths\)/);
  assert.match(compat, /removed/);
  assert.match(compat, /pending/);
  assert.match(compat, /drive\.deletionState\(\)/);

  const drive = read(DRIVE_PAGE);
  assert.match(drive, /import \{ driveRemove \} from '\.\.\/lib\/api-compat'/);
  assert.match(drive, /await driveRemove\(api, paths\)/);
  assert.match(drive, /await refreshDeletion\(\)/);
  // After the deletion the listing and the space gauge are reloaded.
  assert.match(drive, /load\(pathRef\.current, \{ silent: true \}\)/);
  assert.match(drive, /refreshDrive\(\)/);
});

test('every drive row and folder exposes a three-dot Delete action', () => {
  const drive = read(DRIVE_PAGE);
  // Files: menu inside the actions cell of the row.
  assert.match(drive, /<ActionMenu\s[\s\S]*?label=\{t\('drive\.action\.menuAria'/);
  assert.match(drive, /t\('drive\.action\.delete'\)/);
  // Folders: menu rendered next to the card button (not nested in it).
  assert.match(drive, /folder-card__tools/);
  assert.match(drive, /selectedIds\.has\(folder\.id\)/);
  // The details panel gets a dedicated delete button for the selected entry.
  assert.match(drive, /<Button variant="danger" icon="trash" block onClick=\{\(\) => onDelete\(entry\)\}>/);
  assert.match(drive, /onDelete=\{\(entry\) => requestDelete\(\[entry\]\)\}/);
});

test('multiple selection: checkbox per row plus toolbar delete/deselect', () => {
  const drive = read(DRIVE_PAGE);
  assert.match(drive, /selectedIds/);
  assert.match(drive, /toggleSelectAll/);
  assert.match(drive, /role="toolbar"/);
  assert.match(drive, /t\('drive\.selection\.count'/);
  assert.match(drive, /t\('drive\.selection\.delete'/);
  assert.match(drive, /t\('drive\.selection\.clear'\)/);
  assert.match(drive, /t\('drive\.selectAll'\)/);
  assert.match(drive, /t\('drive\.selectAria'/);
  // Existing double click / Enter behaviour is preserved.
  assert.match(drive, /onDoubleClick=\{\(\) => openFolder\(folder\.name\)\}/);
  assert.match(drive, /if \(event\.key === 'Enter'\)/);
});

test('mandatory confirmation shows name/count, formatted size and the definitive warning', () => {
  const confirm = read(DELETE_CONFIRM);
  assert.match(confirm, /role="dialog"/);
  assert.match(confirm, /role="alert"/);
  assert.match(confirm, /variant="danger"/);
  assert.match(confirm, /t\('common\.cancel'\)/);

  const drive = read(DRIVE_PAGE);
  assert.match(drive, /DeleteConfirmDialog/);
  assert.match(drive, /t\('drive\.delete\.title'\)/);
  assert.match(drive, /t\('drive\.delete\.target'/);
  assert.match(drive, /formatBytes\(deleteSize, lang\)/);
  assert.match(drive, /t\('drive\.delete\.warning'\)/);
  assert.match(drive, /t\('drive\.delete\.warningMany'\)/);
  assert.match(drive, /t\('drive\.delete\.confirm'\)/);
});

test('pending-deletion banner is wired to both pages and uses a light poll', () => {
  const notice = read(DELETION_NOTICE);
  assert.match(notice, /deletion\?\.pending/);
  assert.match(notice, /role="status"/);
  assert.match(notice, /refreshDeletion/);

  assert.match(read(DRIVE_PAGE), /<DeletionNotice \/>/);
  assert.match(read(TRANSFERS_PAGE), /<DeletionNotice \/>/);

  const state = read('src/renderer/state/AppState.tsx');
  assert.match(state, /driveDeletionState\(api\)/);
  assert.match(state, /window\.setInterval\(\(\) => \{\s*void refreshDeletion\(\);\s*\}, 4000\)/);
});

test('transfers page: completed file delete and cancel-and-delete for active jobs', () => {
  const page = read(TRANSFERS_PAGE);
  assert.match(page, /import \{ transfersDelete \} from '\.\.\/lib\/api-compat'/);
  assert.match(page, /await transfersDelete\(api, request\.transfer\.id\)/);
  assert.match(page, /t\('transfers\.action\.deleteAria'/);
  assert.match(page, /t\('transfers\.action\.cancelDeleteAria'/);
  assert.match(page, /t\('transfers\.action\.delete'\)/);
  assert.match(page, /t\('transfers\.action\.cancelDelete'\)/);
  assert.match(page, /t\('transfers\.table\.actions'\)/);
  assert.match(page, /transfer\.status === 'completed'/);
  assert.match(page, /transfer\.status === 'running' \|\| transfer\.status === 'queued'/);
  // Confirmation carries the file name and its formatted size.
  assert.match(page, /t\('transfers\.delete\.target', \{/);
  assert.match(page, /formatBytes\(deleteRequest\?\.transfer\.size \?\? 0, lang\)/);
  assert.match(page, /t\('transfers\.cancelDelete\.warning'\)/);

  const compat = read(API_COMPAT);
  assert.match(compat, /transfers\.delete\(id\)/);
});

test('Settings → Security clears log and history through logs.clearAll', () => {
  const page = read(SETTINGS_PAGE);
  assert.match(page, /logsClearAll\(api\)/);
  assert.match(page, /t\('settings\.security\.clearLogs'\)/);
  assert.match(page, /t\('settings\.security\.clearLogsConfirmTitle'\)/);
  assert.match(page, /t\('settings\.security\.clearLogsToast'\)/);
  assert.match(page, /danger: true/);

  const compat = read(API_COMPAT);
  assert.match(compat, /logs\.clearAll\(\)/);
});

test('recovery export handles the new result and the native dialog cancel', () => {
  const page = read(SETTINGS_PAGE);
  assert.match(page, /securityExportRecovery\(api\)/);
  assert.match(page, /if \(!result\) return;/);
  assert.match(page, /result\.replacedOldFile/);
  assert.match(page, /t\('settings\.security\.exportedTitle'\)/);
  assert.match(page, /t\('settings\.security\.exportedPath', \{ path: result\.path \}\)/);
  assert.match(page, /t\('settings\.security\.recoveryOldFileTitle'\)/);

  const compat = read(API_COMPAT);
  assert.match(compat, /security\.exportRecovery\(\)/);
  assert.match(compat, /replacedOldFile/);
  assert.match(compat, /return null/);
});

test('startup vault prompt: condition, unlock call, mount attempt and accessibility', () => {
  const prompt = read(UNLOCK_PROMPT);
  assert.match(prompt, /security\?\.encryptionEnabled && security\.locked/);
  assert.match(prompt, /api\.security\.unlock\(passphrase\)/);
  assert.match(prompt, /applySecurity\(next\)/);
  assert.match(prompt, /api\.drive\.mount\(\)/);
  assert.match(prompt, /t\('unlock\.body'\)/);
  assert.match(prompt, /t\('unlock\.show'\)/);
  assert.match(prompt, /t\('unlock\.hide'\)/);
  assert.match(prompt, /t\('unlock\.submit'\)/);
  assert.match(prompt, /t\('unlock\.later'\)/);
  assert.match(prompt, /errorMessage\(unlockError\)/);
  assert.match(prompt, /<Modal/);

  // Rendered by the shell so it also appears on Drive/Settings.
  const app = read(APP);
  assert.match(app, /import \{ UnlockPrompt \} from '\.\/components\/UnlockPrompt'/);
  assert.match(app, /<UnlockPrompt \/>/);
});

test('Italian and English confirm/deletion texts are present and explicit', () => {
  const italianText = Object.values(italian).join('\n');
  const englishText = Object.values(english).join('\n');

  const italianPhrases = [
    "Verrà eliminato definitivamente da questo PC e da Telegram. L'operazione non si può annullare.",
    'Verrà eliminato definitivamente da Telegram e rimosso dallo storico.',
    'Il trasferimento verrà interrotto, le parti già caricate verranno eliminate',
    'La cifratura è attiva. Inserisci la passphrase per montare S:.',
    'Cancella registro e cronologia',
    'File, indice, trasferimenti e credenziali non vengono toccati.',
    'Eliminazioni in sospeso',
  ];
  const englishPhrases = [
    'It will be permanently deleted from this PC and from Telegram. This action cannot be undone.',
    'It will be permanently deleted from Telegram and removed from the history.',
    'The transfer will be stopped, the already uploaded parts will be deleted',
    'Encryption is on. Enter the passphrase to mount S:.',
    'Clear log and history',
    'Files, index, transfers and credentials are not touched.',
    'Deletions pending',
  ];
  for (const phrase of italianPhrases) {
    assert.ok(italianText.includes(phrase), `it dictionary missing: ${phrase}`);
  }
  for (const phrase of englishPhrases) {
    assert.ok(englishText.includes(phrase), `en dictionary missing: ${phrase}`);
  }

  // The keys the components depend on must exist in both dictionaries.
  for (const key of [
    'drive.delete.warning',
    'drive.delete.warningMany',
    'drive.delete.title',
    'drive.selection.delete',
    'deletion.title',
    'transfers.delete.warning',
    'transfers.cancelDelete.warning',
    'settings.security.clearLogsConfirmTitle',
    'settings.security.recoveryOldFileTitle',
    'unlock.body',
  ]) {
    assert.ok(key in italian, `it dictionary missing key ${key}`);
    assert.ok(key in english, `en dictionary missing key ${key}`);
  }
});
