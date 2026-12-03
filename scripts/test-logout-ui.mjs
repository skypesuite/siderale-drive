// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { connectApp, sleep } from './cdp.mjs';

/**
 * Automatic end-to-end test for the account sign-out controls, using isolated
 * demo instances (MockBackend) so no real Telegram session is touched.
 *
 * Precondition: no other Siderale Drive instance is running (Electron's single
 * instance lock is per app identity). Run with `node scripts/test-logout-ui.mjs`.
 */
const root = process.cwd();
const electron = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

const clickButton = (text, dialogOnly = false) =>
  `(() => {
     const buttons = [...document.querySelectorAll('button, a, [role="button"]')];
     const el = buttons.find((e) => {
       if (!(e.innerText || '').trim().includes(${JSON.stringify(text)})) return false;
       if (${dialogOnly}) return Boolean(e.closest('[role="dialog"], .modal, .dialog, .confirm'));
       return true;
     });
     if (!el) return false;
     el.click();
     return true;
   })()`;

async function launch(port) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'siderale-logout-ui-'));
  const env = { ...process.env, SIDERALE_DATA_DIR: dataDir };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(electron, ['.', '--demo', `--remote-debugging-port=${port}`], {
    cwd: root,
    env,
    stdio: 'ignore',
  });
  const client = await connectApp(port, 60_000);
  await client.eval(`window.siderale.settings.update({ language: 'it' })`);
  await sleep(600);
  await client.eval(`window.siderale.onboarding.complete(false).catch(() => {})`);
  await sleep(500);
  return { child, client, dataDir };
}

async function shutdown(instance) {
  try {
    instance.client.close();
  } catch {
    /* ignore */
  }
  try {
    instance.child.kill();
  } catch {
    /* ignore */
  }
  await new Promise((resolve) => setTimeout(resolve, 800));
  try {
    fs.rmSync(instance.dataDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

async function confirmDialog(client, action) {
  const opened = await client.eval(clickButton(action));
  await sleep(500);
  const body = await client.eval('document.body.innerText');
  const confirmed = await client.eval(clickButton(action, true));
  await sleep(1500);
  return { opened, body, confirmed };
}

async function cancelDialog(client, action) {
  const opened = await client.eval(clickButton(action));
  await sleep(500);
  const body = await client.eval('document.body.innerText');
  const canceled = await client.eval(clickButton('Annulla', true));
  await sleep(1000);
  return { opened, body, canceled };
}

// 1) Settings → Account section.
{
  const instance = await launch(9231);
  try {
    const client = instance.client;
    await client.eval(`location.hash = '#/settings'`);
    await sleep(900);
    const sectionClicked = await client.eval(clickButton('Account'));
    await sleep(800);
    const body = await client.eval('document.body.innerText');
    record(
      'Settings has an Account section with account/status/device and sign-out',
      sectionClicked && body.includes('Account Telegram') && body.includes('Dispositivo') && body.includes("Esci dall'account Telegram"),
      'Settings → Account',
    );

    // Cancel must keep the session connected.
    const cancel = await cancelDialog(client, "Esci dall'account Telegram");
    const cancelBody = cancel.body;
    record(
      'Confirmation explains S:, transfers, session and QR',
      cancel.opened && cancelBody.includes('unità S:') && cancelBody.includes('trasferimenti') && cancelBody.includes('QR') && cancelBody.includes('credenziali API'),
      'confirmation text',
    );
    const afterCancel = await client.eval(`(async () => (await window.siderale.auth.state()).phase)()`);
    record('Cancel keeps the account connected', afterCancel === 'online', `phase=${afterCancel}`);

    // Confirm performs the (mock) logout.
    await confirmDialog(client, "Esci dall'account Telegram");
    const afterConfirm = await client.eval(`(async () => (await window.siderale.auth.state()).phase)()`);
    record('Settings sign-out calls auth.logout', afterConfirm === 'logged_out', `phase=${afterConfirm}`);
  } finally {
    await shutdown(instance);
  }
}

// 2) Bottom-left account card menu.
{
  const instance = await launch(9232);
  try {
    const client = instance.client;
    const menuOpened = await client.eval(
      `(() => { const b = [...document.querySelectorAll('button')].find((e) => (e.getAttribute('aria-label') || '').toLowerCase().includes('menu account')); if (!b) return false; b.click(); return true; })()`,
    );
    await sleep(500);
    const menuBody = await client.eval('document.body.innerText');
    record(
      'Account card menu exposes sign-out next to settings',
      menuOpened && menuBody.includes('Impostazioni account') && menuBody.includes("Esci dall'account Telegram"),
      'sidebar account menu',
    );

    const cancel = await cancelDialog(client, "Esci dall'account Telegram");
    const afterCancel = await client.eval(`(async () => (await window.siderale.auth.state()).phase)()`);
    record('Account menu cancel keeps the account connected', cancel.opened && afterCancel === 'online', `phase=${afterCancel}`);

    // The menu closed with the action; reopen it before confirming.
    await client.eval(
      `(() => { const b = [...document.querySelectorAll('button')].find((e) => (e.getAttribute('aria-label') || '').toLowerCase().includes('menu account')); if (b) b.click(); return Boolean(b); })()`,
    );
    await sleep(500);
    await confirmDialog(client, "Esci dall'account Telegram");
    const afterConfirm = await client.eval(`(async () => (await window.siderale.auth.state()).phase)()`);
    record('Account menu sign-out calls auth.logout', afterConfirm === 'logged_out', `phase=${afterConfirm}`);
  } finally {
    await shutdown(instance);
  }
}

fs.mkdirSync('artifacts', { recursive: true });
fs.writeFileSync(
  'artifacts/logout-ui-e2e-102.json',
  JSON.stringify({ results, finishedAt: new Date().toISOString() }, null, 2),
);
const failed = results.filter((result) => !result.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed === 0 ? 0 : 1);
