// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

/**
 * Bounded AES/IGE/CTR benchmark for the vendor/aes-ige shim used by GramJS MTProto.
 *
 * Usage:
 *   node scripts/bench-aes.mjs --label=before --impl=tests/fixtures/aes-ige-1.0.1-reference.js --out=artifacts/aes-bench-before.json
 *   node scripts/bench-aes.mjs --label=after  --out=artifacts/aes-bench-after.json
 *
 * Options:
 *   --label=<name>   report label (default: run)
 *   --impl=<path>    CommonJS implementation to benchmark (default: vendor/aes-ige/index.js)
 *   --out=<path>     write the JSON report here
 *   --quick          fast smoke run (one iteration per case, 512 KB/1 MB only)
 *
 * The workload is deliberately bounded so the same script can time the 1.0.1
 * reference (which creates a native cipher per block) and the optimized shim:
 *   - AES raw call latency: 10,000 encrypt + 10,000 decrypt calls on a 16-byte block
 *   - AES block throughput: 512 KB fed through 16-byte AES.encrypt/decrypt calls
 *   - IGE encrypt/decrypt: 512 KB (5 iters), 1 MB (5), 16 MB (3)
 *   - CTR encrypt: 1 MB (2 iters)
 * Wall time is measured with hrtime and CPU time with process.cpuUsage().
 */
const require = createRequire(import.meta.url);

function option(name, fallback) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((arg) => arg.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

const label = option('label', 'run');
const implRelative = option('impl', 'vendor/aes-ige/index.js');
const outFile = option('out', '');
const quick = process.argv.includes('--quick');
const root = process.cwd();
const implPath = path.resolve(root, implRelative);

const AES = require(implPath);
const { IGE, CTR } = AES;
if (typeof AES !== 'function' || typeof IGE !== 'function' || typeof CTR !== 'function') {
  throw new Error(`Not an AES/IGE/CTR implementation: ${implPath}`);
}

function words(buffer) {
  const out = new Uint32Array(buffer.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = buffer.readUInt32BE(i * 4);
  return out;
}

function fromWords(wordsArray) {
  const buffer = Buffer.alloc(wordsArray.length * 4);
  for (let i = 0; i < wordsArray.length; i++) buffer.writeUInt32BE(wordsArray[i] >>> 0, i * 4);
  return buffer;
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/**
 * Run `fn` `iterations` times; for each sample record wall ms and process CPU ms.
 * Returns the median sample plus derived throughput.
 */
function measure(iterations, bytesPerCall, fn) {
  fn(); // warm up
  const samples = [];
  for (let i = 0; i < iterations; i++) {
    const cpuStart = process.cpuUsage();
    const start = process.hrtime.bigint();
    fn();
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
    const cpu = process.cpuUsage(cpuStart);
    samples.push({ ms: elapsedMs, cpuMs: (cpu.user + cpu.system) / 1000 });
  }
  const wallMs = median(samples.map((sample) => sample.ms));
  const cpuMs = median(samples.map((sample) => sample.cpuMs));
  return {
    iterations,
    medianMs: wallMs,
    cpuMs,
    mbps: bytesPerCall / 1024 / 1024 / (wallMs / 1000),
    samples: samples.map((sample) => ({ ms: sample.ms, cpuMs: sample.cpuMs })),
  };
}

function formatRow(mode, op, size, result) {
  return (
    `${`${mode} ${op}`.padEnd(20)} ${String(size).padStart(9)} B  ` +
    `${result.medianMs.toFixed(2).padStart(10)} ms  ` +
    `${result.cpuMs.toFixed(2).padStart(10)} ms cpu  ` +
    `${result.mbps.toFixed(2).padStart(9)} MB/s`
  );
}

const report = {
  label,
  impl: path.relative(root, implPath).replace(/\\/g, '/'),
  node: process.version,
  platform: `${process.platform}/${process.arch}`,
  startedAt: new Date().toISOString(),
  params: {
    aesCalls: quick ? 1000 : 10000,
    aesBlockBytes: 512 * 1024,
    ige: quick ? [{ size: 512 * 1024, iterations: 1 }, { size: 1024 * 1024, iterations: 1 }]
      : [{ size: 512 * 1024, iterations: 5 }, { size: 1024 * 1024, iterations: 5 }, { size: 16 * 1024 * 1024, iterations: 3 }],
    ctr: { size: 1024 * 1024, iterations: quick ? 1 : 2 },
  },
  aes: {},
  ige: [],
  ctr: [],
};

console.log(`# AES benchmark label=${label}`);
console.log(`# impl=${report.impl} node=${report.node} ${report.platform}`);

// ---------------------------------------------------------------------------
// AES raw call latency: the GramJS MTProto hot path is AES.encrypt on a 4-word
// counter, so time 16-byte calls directly (10,000 calls, no data conversion
// inside the timed loop beyond a fresh 4-word view, as GramJS does).
// ---------------------------------------------------------------------------
{
  const key = crypto.randomBytes(32);
  const aes = new AES(key);
  const blockWords = words(crypto.randomBytes(16));
  const calls = report.params.aesCalls;
  for (const op of ['encrypt', 'decrypt']) {
    const fn = () => {
      let last;
      for (let i = 0; i < calls; i++) last = aes[op](blockWords);
      return last;
    };
    const result = measure(3, calls * 16, fn);
    const usPerCall = (result.medianMs * 1000) / calls;
    report.aes[op] = {
      calls,
      iterations: result.iterations,
      medianMs: result.medianMs,
      cpuMs: result.cpuMs,
      usPerCall,
      callsPerSec: calls / (result.medianMs / 1000),
      mbps: result.mbps,
      samples: result.samples,
    };
    console.log(
      `${`AES ${op} raw`.padEnd(20)} ${String(calls).padStart(9)} calls  ` +
        `${result.medianMs.toFixed(2).padStart(10)} ms  ` +
        `${result.cpuMs.toFixed(2).padStart(10)} ms cpu  ` +
        `${usPerCall.toFixed(3).padStart(9)} us/call  ` +
        `${(calls / (result.medianMs / 1000)).toFixed(0).padStart(9)} calls/s`,
    );
  }
}

// ---------------------------------------------------------------------------
// AES block throughput (512 KB fed through 16-byte block calls).
// ---------------------------------------------------------------------------
{
  const key = crypto.randomBytes(32);
  const aes = new AES(key);
  const data = crypto.randomBytes(report.params.aesBlockBytes);
  const dataWords = words(data);
  for (const op of ['encrypt', 'decrypt']) {
    const fn = () => {
      let last;
      for (let offset = 0; offset < dataWords.length; offset += 4) {
        last = aes[op](dataWords.subarray(offset, offset + 4));
      }
      return last;
    };
    const result = measure(quick ? 1 : 2, data.length, fn);
    report.aes[`block_${op}`] = {
      size: data.length,
      iterations: result.iterations,
      medianMs: result.medianMs,
      cpuMs: result.cpuMs,
      mbps: result.mbps,
      samples: result.samples,
    };
    console.log(formatRow('AES block', op, data.length, result));
  }
}

// ---------------------------------------------------------------------------
// IGE (the MTProto-relevant metric).
// ---------------------------------------------------------------------------
{
  const key = crypto.randomBytes(32);
  const iv = crypto.randomBytes(32);
  for (const { size, iterations } of report.params.ige) {
    const data = crypto.randomBytes(size);
    const igeEnc = new IGE(key, iv);
    const igeDec = new IGE(key, iv);
    let cipherText;
    {
      cipherText = fromWords(igeEnc.encrypt(data));
      // Cheap sanity check that the timings operate on a real ciphertext.
      if (size <= 1024 * 1024 && !fromWords(igeDec.decrypt(cipherText)).equals(data)) {
        throw new Error(`IGE round-trip failed for ${size} bytes`);
      }
    }
    for (const [op, impl, input] of [
      ['encrypt', igeEnc, data],
      ['decrypt', igeDec, cipherText],
    ]) {
      const result = measure(iterations, size, () => impl[op](input));
      report.ige.push({
        op,
        size,
        iterations: result.iterations,
        medianMs: result.medianMs,
        cpuMs: result.cpuMs,
        mbps: result.mbps,
        samples: result.samples,
      });
      console.log(formatRow('IGE', op, size, result));
    }
  }
}

// ---------------------------------------------------------------------------
// CTR (optional; 1 MB).
// ---------------------------------------------------------------------------
{
  const { size, iterations } = report.params.ctr;
  const key = crypto.randomBytes(32);
  const counter = words(crypto.randomBytes(16));
  const ctr = new CTR(key, new Uint32Array(counter));
  const data = crypto.randomBytes(size);
  const result = measure(iterations, size, () => ctr.encrypt(data));
  report.ctr.push({
    op: 'encrypt',
    size,
    iterations: result.iterations,
    medianMs: result.medianMs,
    cpuMs: result.cpuMs,
    mbps: result.mbps,
    samples: result.samples,
  });
  console.log(formatRow('CTR', 'encrypt', size, result));
}

report.finishedAt = new Date().toISOString();
if (outFile) {
  const target = path.resolve(root, outFile);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(report, null, 2), 'utf8');
  console.log(`saved ${path.relative(root, target)}`);
}
