// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import { connectApp } from './cdp.mjs';

const expression = process.argv[2] ?? 'document.body.innerText';
const client = await connectApp(9222, 30_000);
try {
  const value = await client.eval(expression);
  console.log(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
} finally {
  client.close();
}
