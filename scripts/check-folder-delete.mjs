// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { connectApp, sleep } from './cdp.mjs';

const root = process.cwd();
const dataDir = path.join(root, 'artifacts', 'check-folder');
fs.rmSync(dataDir, { recursive: true, force: true });
const env = { ...process.env, SIDERALE_DATA_DIR: dataDir };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(path.join(root, 'node_modules/electron/dist/electron.exe'), ['.', '--local-test', '--remote-debugging-port=9231'], {
  cwd: root,
  env,
  stdio: 'ignore',
});
const client = await connectApp(9231, 60_000);
const evaluate = (expression) => client.eval(expression);
try {
  await evaluate(`window.siderale.onboarding.complete(false).catch(() => undefined)`);
  await sleep(700);
  await evaluate(`window.siderale.drive.mount('S')`);
  for (let i = 0; i < 30 && !fs.existsSync('S:\\'); i++) await sleep(500);
  fs.mkdirSync('S:\\check-folder', { recursive: true });
  fs.writeFileSync('S:\\check-folder\\inside.txt', Buffer.alloc(1024, 7));
  await sleep(2000);
  const before = await evaluate(`window.siderale.drive.list('/')`);
  console.log('before', before.map((e) => e.name));
  const result = await evaluate(`window.siderale.drive.remove(['\\\\check-folder'])`);
  console.log('remove result', result);
  await sleep(1500);
  const after = await evaluate(`window.siderale.drive.list('/')`);
  console.log('after list', after.map((e) => e.name));
  const index = JSON.parse(fs.readFileSync(path.join(dataDir, 'index', 'index.json'), 'utf8'));
  console.log('index active', index.nodes.filter((n) => !n.deleted).map((n) => n.name));
  console.log('tombstones', index.nodes.filter((n) => n.deleted).map((n) => ({ name: n.name, size: n.size, sha: n.sha256 })));
} finally {
  client.close();
  child.kill();
  await sleep(800);
}
