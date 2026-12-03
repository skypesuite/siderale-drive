// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { connectApp, sleep } from './cdp.mjs';

const root = process.cwd();
const electron = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
const dataDir = path.join(root, 'artifacts', 'e2e-110');
const filesDir = path.join(root, 'artifacts', 'e2e-110-files');
fs.rmSync(dataDir, { recursive: true, force: true });
fs.rmSync(filesDir, { recursive: true, force: true });
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(filesDir, { recursive: true });

const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

const names = {
  unit: `unit-delete-${Date.now()}.txt`,
  folder: `folder-delete-${Date.now()}`,
  multiA: `multi-a-${Date.now()}.bin`,
  multiB: `multi-b-${Date.now()}.dat`,
  transfers: `transfer-complete-${Date.now()}.bin`,
  running: `transfer-running-${Date.now()}.bin`,
  explorer: `explorer-delete-${Date.now()}.bin`,
};

const childEnv = { ...process.env, SIDERALE_DATA_DIR: dataDir };
delete childEnv.ELECTRON_RUN_AS_NODE;
const child = spawn(electron, ['.', '--local-test', '--remote-debugging-port=9230'], {
  cwd: root,
  env: childEnv,
  stdio: 'ignore',
});
const client = await connectApp(9230, 90_000);
const evaluate = (expression) => client.eval(expression);
const clickText = (text, dialogOnly = false) =>
  evaluate(
    `(() => {
       const all = [...document.querySelectorAll('button, a, [role="button"], [role="menuitem"]')];
       const el = all.find((e) => {
         if (!(e.innerText || '').trim().includes(${JSON.stringify(text)})) return false;
         if (${dialogOnly}) return Boolean(e.closest('[role="dialog"], .modal, .dialog, .confirm'));
         return true;
       });
       if (!el) return false;
       el.click();
       return true;
     })()`,
  );
const clickAria = (text) =>
  evaluate(
    `(() => { const el = [...document.querySelectorAll('button')].find((e) => (e.getAttribute('aria-label') || '').includes(${JSON.stringify(text)})); if (!el) return false; el.click(); return true; })()`,
  );
const clickExact = (text) =>
  evaluate(
    `(() => { const el = [...document.querySelectorAll('button, [role="menuitem"]')].find((e) => (e.innerText || '').trim() === ${JSON.stringify(text)}); if (!el) return false; el.click(); return true; })()`,
  );
const list = () => evaluate(`window.siderale.drive.list('/')`);
const waitGone = async (name, timeout = 20_000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const entries = await list();
    if (!entries.some((e) => e.name === name)) return true;
    await sleep(300);
  }
  return false;
};
const waitReady = async (name, timeout = 20_000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const entries = await list();
    if (entries.some((e) => e.name === name && e.status === 'ready')) return true;
    await sleep(300);
  }
  return false;
};
const waitDom = async (text, timeout = 15_000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if ((await evaluate('document.body.innerText')).includes(text)) return true;
    await sleep(300);
  }
  return false;
};
const clickAriaWhen = async (text) => {
  for (let i = 0; i < 40; i++) {
    if (await clickAria(text)) return true;
    await sleep(250);
  }
  return false;
};
const upload = async (name, bytes) => {
  const source = path.join(filesDir, name);
  fs.writeFileSync(source, crypto.randomBytes(bytes));
  await fsp.writeFile(`S:\\${name}`, fs.readFileSync(source));
  return waitReady(name);
};

try {
  await evaluate(`window.siderale.onboarding.complete(false).catch(() => undefined)`);
  await sleep(800);
  await evaluate(`location.hash = '#/drive'`);
  await sleep(1200);
  // In modalità --local-test il mount non è automatico: montiamo e aspettiamo S:.
  await evaluate(`window.siderale.drive.mount('S').catch(() => undefined)`);
  let mounted = false;
  for (let i = 0; i < 60; i++) {
    mounted = fs.existsSync('S:\\');
    if (mounted) break;
    await sleep(500);
  }
  record('Unità locale montata e pronta', mounted, mounted ? 'S:' : 'mount timeout');

  // --- Unità: singolo file via row Action menu ---
  record('Upload file per Elimina da Unità', await upload(names.unit, 256 * 1024), names.unit);
  await waitDom(names.unit);
  const menuOpened = await clickAriaWhen(`Azioni per ${names.unit}`);
  await sleep(400);
  const deleteItem = await clickExact('Elimina');
  await sleep(500);
  const dialogText = await evaluate('document.body.innerText');
  record(
    'Conferma eliminazione esplicita (definitiva, Telegram, non annullabile)',
    dialogText.includes(names.unit) && dialogText.includes('definitivamente') && dialogText.includes('Telegram') && dialogText.includes('non si può annullare'),
    'testo conferma',
  );
  const confirm = await clickText('Elimina', true);
  record('Conferma Elimina da Unità', menuOpened && deleteItem && confirm, 'click menu/conferma');
  record('File eliminato da Unità', await waitGone(names.unit), names.unit);

  // --- Unità: cartella ricorsiva via card action menu ---
  await fsp.mkdir(`S:\\${names.folder}`, { recursive: true });
  await fsp.writeFile(`S:\\${names.folder}\\inside.txt`, crypto.randomBytes(32 * 1024));
  for (let i = 0; i < 40; i++) {
    const entries = await list();
    if (entries.some((e) => e.name === names.folder)) break;
    await sleep(300);
  }
  // Attende che il contenuto della cartella sia caricato: la cartella viene
  // eliminata con tutto il suo contenuto già presente (caso d'uso reale).
  for (let i = 0; i < 60; i++) {
    const children = await evaluate(`window.siderale.drive.list('/${names.folder}')`);
    if (children.some((e) => e.name === 'inside.txt' && e.status === 'ready')) break;
    await sleep(500);
  }
  await sleep(700);
  await waitDom(names.folder);
  await clickAriaWhen(`Azioni per ${names.folder}`);
  await sleep(400);
  await clickExact('Elimina');
  await sleep(400);
  const folderDialog = await evaluate('document.body.innerText');
  const folderConfirm = await clickText('Elimina', true);
  record('Conferma eliminazione cartella', folderDialog.includes(names.folder) && folderConfirm, 'dialog cartella');
  record('Cartella eliminata ricorsivamente da Unità', await waitGone(names.folder), names.folder);

  // --- Unità: selezione multipla ---
  record('Upload file per multiselezione', (await upload(names.multiA, 128 * 1024)) && (await upload(names.multiB, 128 * 1024)), '2 file');
  await waitDom(names.multiA);
  await clickAriaWhen(`Seleziona ${names.multiA}`);
  await clickAriaWhen(`Seleziona ${names.multiB}`);
  await sleep(500);
  const multiClick = await clickText('Elimina 2 elementi');
  await sleep(500);
  const multiConfirm = await clickText('Elimina', true);
  record('Selezione multipla eliminata da Unità', multiClick && multiConfirm && (await waitGone(names.multiA)) && (await waitGone(names.multiB)), '2 file');

  // --- Trasferimenti: job completato ---
  record('Upload file per Elimina da Trasferimenti', await upload(names.transfers, 2 * 1024 * 1024), names.transfers);
  await waitDom(names.transfers);
  await evaluate(`location.hash = '#/transfers'`);
  await sleep(1200);
  await waitDom(names.transfers);
  await clickAriaWhen(`Elimina il file ${names.transfers}`);
  await sleep(500);
  const transfersConfirm = await clickText('Elimina', true);
  record('Elimina da Trasferimenti (completato)', transfersConfirm && (await waitGone(names.transfers)), names.transfers);
  const historyAfter = await evaluate(`window.siderale.transfers.list()`);
  record('Storico trasferimenti senza la voce eliminata', !historyAfter.some((t) => t.name === names.transfers), 'transfers.list');

  // --- Trasferimenti: job in corso/in coda -> Annulla ed elimina ---
  await fsp.writeFile(`S:\\${names.running}`, crypto.randomBytes(8 * 1024 * 1024));
  await sleep(1200);
  await evaluate(`location.hash = '#/transfers'`);
  await sleep(900);
  await waitDom(names.running);
  const cancelDelete = (await clickAriaWhen(`Annulla ed elimina il trasferimento ${names.running}`))
    || (await clickAriaWhen(names.running));
  await sleep(500);
  await clickText('Annulla ed elimina', true);
  record('Annulla ed elimina trasferimento in corso', cancelDelete && (await waitGone(names.running, 30_000)), names.running);

  // --- Esplora file equivalente ---
  record('Upload file per DELETE da Esplora file', await upload(names.explorer, 256 * 1024), names.explorer);
  await fsp.rm(`S:\\${names.explorer}`, { force: true });
  record('File eliminato via S: (equivalente Esplora file)', await waitGone(names.explorer), names.explorer);

  // --- Privacy: nessun nome nei log (memoria + file su disco) ---
  const memoryLogs = await evaluate(`window.siderale.logs.list()`);
  const logText = memoryLogs.map((e) => e.message).join('\n');
  const leaked = Object.values(names).filter((name) => logText.includes(name));
  const diskLogs = fs.existsSync(path.join(dataDir, 'logs'))
    ? fs.readdirSync(path.join(dataDir, 'logs')).filter((f) => f.endsWith('.log')).map((f) => fs.readFileSync(path.join(dataDir, 'logs', f), 'utf8')).join('\n')
    : '';
  const diskLeaked = Object.values(names).filter((name) => diskLogs.includes(name));
  record('Nessun nome file/cartella nei log in memoria', leaked.length === 0, leaked.join(', '));
  record('Nessun nome file/cartella nei log su disco', diskLeaked.length === 0, diskLeaked.join(', '));

  // --- Indice: tombstone anonime, staging vuoto ---
  const index = JSON.parse(fs.readFileSync(path.join(dataDir, 'index', 'index.json'), 'utf8'));
  const active = index.nodes.filter((n) => !n.deleted);
  const tombstones = index.nodes.filter((n) => n.deleted);
  const sensitiveTombstones = tombstones.filter((n) => n.name || n.sha256 || n.size || n.chunks?.length || n.channelId || n.stagingPath);
  record('Indice: nessun nodo attivo dopo le eliminazioni', active.length === 0, `active=${active.length}`);
  record('Tombstone senza name/size/hash/chunks/channel', sensitiveTombstones.length === 0, `tombstones=${tombstones.length}`);
  const stagingDir = path.join(dataDir, 'staging');
  const stagingFiles = fs.existsSync(stagingDir) ? fs.readdirSync(stagingDir, { recursive: true }).filter((f) => !String(f).endsWith('.keep')) : [];
  record('Staging pulito', stagingFiles.length <= 1, `files=${stagingFiles.length}`);

  // --- Clear log e cronologia da Impostazioni ---
  await evaluate(`location.hash = '#/settings'`);
  await sleep(900);
  await clickText('Sicurezza');
  await sleep(700);
  const clearButton = await clickText('Cancella registro e cronologia');
  await sleep(500);
  const clearConfirm = await clickText('Cancella', true);
  record('Cancella registro e cronologia da Impostazioni', clearButton && clearConfirm, 'conferma');
  const logsAfter = await evaluate(`window.siderale.logs.list()`);
  record('Registro svuotato', logsAfter.length === 0, `entries=${logsAfter.length}`);

  await client.screenshot('artifacts/e2e-110-final.png');
} catch (error) {
  record('E2E eliminazione interrotto', false, error.message);
} finally {
  fs.mkdirSync('artifacts', { recursive: true });
  fs.writeFileSync('artifacts/e2e-110.json', JSON.stringify({ results, finishedAt: new Date().toISOString() }, null, 2));
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  client.close();
  child.kill();
  await new Promise((resolve) => setTimeout(resolve, 1000));
  fs.rmSync(filesDir, { recursive: true, force: true });
  setTimeout(() => process.exit(failed === 0 ? 0 : 1), 300);
}
