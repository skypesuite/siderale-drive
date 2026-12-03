// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const AES = require(path.join(root, 'vendor', 'aes-ige', 'index.js')) as any;
const REFERENCE = require(path.join(root, 'tests', 'fixtures', 'aes-ige-1.0.1-reference.js')) as any;
const vectors = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/aes-oracle-vectors.json'), 'utf8'));

function wordsBuffer(words: Uint32Array): Buffer {
  const buffer = Buffer.alloc(words.length * 4);
  for (let i = 0; i < words.length; i++) buffer.writeUInt32BE(words[i]! >>> 0, i * 4);
  return buffer;
}

function wordsFrom(buffer: Buffer): Uint32Array {
  const words = new Uint32Array(buffer.length / 4);
  for (let i = 0; i < words.length; i++) words[i] = buffer.readUInt32BE(i * 4);
  return words;
}

// Deterministic PRNG (xorshift32) so a failing differential case is reproducible.
let prngState = 0x9e3779b9;
function nextUint32(): number {
  let x = prngState;
  x ^= (x << 13) >>> 0;
  x >>>= 0;
  x ^= x >>> 17;
  x ^= (x << 5) >>> 0;
  x >>>= 0;
  prngState = x;
  return x >>> 0;
}

function randomBytes(length: number): Buffer {
  const buffer = Buffer.allocUnsafe(length);
  let offset = 0;
  while (offset + 4 <= length) {
    buffer.writeUInt32BE(nextUint32(), offset);
    offset += 4;
  }
  while (offset < length) {
    buffer.writeUInt8(nextUint32() & 0xff, offset);
    offset += 1;
  }
  return buffer;
}

const KEY_SIZES = [16, 24, 32] as const;
function randomKey(): Buffer {
  return randomBytes(KEY_SIZES[nextUint32() % KEY_SIZES.length]!);
}

function assertHex(actual: Buffer, expected: Buffer, message: string): void {
  assert.equal(actual.toString('hex'), expected.toString('hex'), message);
}

test('AES block cipher matches the reference vectors for 128/192/256-bit keys', () => {
  for (const vector of vectors.aes) {
    const cipher = new AES(Buffer.from(vector.key, 'hex'));
    assert.equal(wordsBuffer(cipher.encrypt(Buffer.from(vector.plain, 'hex'))).toString('hex'), vector.ct);
    assert.equal(wordsBuffer(cipher.decrypt(cipher.encrypt(Buffer.from(vector.plain, 'hex')))).toString('hex'), vector.pt);
  }
});

test('AES-IGE matches the reference vectors and round-trips', () => {
  for (const vector of vectors.ige) {
    const ige = new AES.IGE(Buffer.from(vector.key, 'hex'), Buffer.from(vector.iv, 'hex'));
    assert.equal(wordsBuffer(ige.encrypt(Buffer.from(vector.plain, 'hex'))).toString('hex'), vector.ct);
    const back = new AES.IGE(Buffer.from(vector.key, 'hex'), Buffer.from(vector.iv, 'hex')).decrypt(
      ige.encrypt(Buffer.from(vector.plain, 'hex')),
    );
    assert.equal(wordsBuffer(back).toString('hex'), vector.rt);
    assert.equal(wordsBuffer(back).toString('hex'), vector.plain);
  }
});

test('AES-IGE rejects malformed sizes', () => {
  const ige = new AES.IGE(Buffer.alloc(32, 1), Buffer.alloc(32, 2));
  assert.throws(() => ige.encrypt(Buffer.alloc(15, 3)), /IGE input must be a multiple of 16 bytes/);
  assert.throws(() => new AES.IGE(Buffer.alloc(32, 1), Buffer.alloc(16, 2)), /IGE IV must be 32 bytes/);
  assert.throws(() => new AES.IGE(Buffer.alloc(32, 1), Buffer.alloc(32, 2), 8), /Only 16-byte blocks/);
});

test('AES-128/192/256 FIPS-197 known-answer vectors', () => {
  // FIPS PUB 197, Appendix C: same plaintext, keys expanding to two/four/eight words.
  const plaintext = Buffer.from('00112233445566778899aabbccddeeff', 'hex');
  const cases = [
    {
      key: '000102030405060708090a0b0c0d0e0f',
      ciphertext: '69c4e0d86a7b0430d8cdb78070b4c55a',
    },
    {
      key: '000102030405060708090a0b0c0d0e0f1011121314151617',
      ciphertext: 'dda97ca4864cdfe06eaf70a0ec0d7191',
    },
    {
      key: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
      ciphertext: '8ea2b7ca516745bfeafc49904b496089',
    },
  ];
  for (const vector of cases) {
    const key = Buffer.from(vector.key, 'hex');
    const cipher = new AES(key);
    assert.equal(wordsBuffer(cipher.encrypt(plaintext)).toString('hex'), vector.ciphertext);
    assert.equal(wordsBuffer(cipher.decrypt(Buffer.from(vector.ciphertext, 'hex'))).toString('hex'), plaintext.toString('hex'));
  }
});

test('IGE matches the official OpenSSL IGE paper test vectors (AES-128)', () => {
  // Source: OpenSSL test/igetest.c, ige_test_vectors[0] and [1]
  // https://github.com/openssl/openssl/blob/master/test/igetest.c
  // (also mirrored by https://github.com/gotd/ige).  OpenSSL only ships
  // 128-bit-key IGE vectors; AES-256 vectors are covered by the next test.
  const cases = [
    {
      key: '000102030405060708090a0b0c0d0e0f',
      iv: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
      plain: '0000000000000000000000000000000000000000000000000000000000000000',
      cipher: '1a8519a6557be652e9da8e43da4ef4453cf456b4ca488aa383c79c98b34797cb',
    },
    {
      key: '5468697320697320616e20696d706c65',
      iv: '6d656e746174696f6e206f6620494745206d6f646520666f72204f70656e5353',
      plain: '99706487a1cde613bc6de0b6f24b1c7aa448c8b9c3403e3467a8cad89340f53b',
      cipher: '4c2e204c6574277320686f70652042656e20676f74206974207269676874210a',
    },
  ];
  for (const vector of cases) {
    const key = Buffer.from(vector.key, 'hex');
    const iv = Buffer.from(vector.iv, 'hex');
    const plain = Buffer.from(vector.plain, 'hex');
    const cipher = Buffer.from(vector.cipher, 'hex');
    assert.equal(wordsBuffer(new AES.IGE(key, iv).encrypt(plain)).toString('hex'), vector.cipher);
    assert.equal(wordsBuffer(new AES.IGE(key, iv).decrypt(cipher)).toString('hex'), vector.plain);
  }
});

test('IGE matches independently generated AES-256-IGE known-answer vectors', () => {
  // Provenance: generated by a standalone script that applies the IGE
  // construction explicitly (c_i = E(p_i ^ c_{i-1}) ^ p_{i-1}) on top of
  // OpenSSL AES-256-ECB (exposed by Node's crypto.createCipheriv), i.e. an
  // implementation independent of vendor/aes-ige. The same script decrypted
  // every ciphertext back to the plaintext. Cross-checked against both the
  // 1.0.1 reference shim and the OpenSSL AES-128 IGE vectors above.
  const cases = [
    {
      key: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
      iv: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
      plain: '00112233445566778899aabbccddeeff',
      cipher: '68f07915956f5244b3f6903843b4e44e',
    },
    {
      key: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
      iv: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
      plain: '00112233445566778899aabbccddeeff0f1e2d3c4b5a69788796a5b4c3d2e1f0',
      cipher: '68f07915956f5244b3f6903843b4e44e1a47c1a2541bc9e7b560f23c62abf1f1',
    },
    {
      // NIST SP 800-38A F.1.5 AES-256 block vector key, AES-256-IGE mode.
      key: '603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4',
      iv: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
      plain:
        '6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e5130c81c46a35ce411e5fbc1191a0a52eff69f2445df4f9b17ad2b417be66c3710',
      cipher:
        'e59d5e17c2f0e7ad6f87b1e04366e5c937548827e9054ba571202bd0d80107baf50fcb568a246c0bf23daf21b1b95c734a0c70a4ad5857136c4b03af07531bf5',
    },
  ];
  for (const vector of cases) {
    const key = Buffer.from(vector.key, 'hex');
    const iv = Buffer.from(vector.iv, 'hex');
    const plain = Buffer.from(vector.plain, 'hex');
    const cipher = Buffer.from(vector.cipher, 'hex');
    assert.equal(wordsBuffer(new AES.IGE(key, iv).encrypt(plain)).toString('hex'), vector.cipher);
    assert.equal(wordsBuffer(new AES.IGE(key, iv).decrypt(cipher)).toString('hex'), vector.plain);
  }
});

test('AES encrypt/decrypt is byte-identical to the 1.0.1 reference over thousands of random inputs', () => {
  const sizes = [16, 32, 48, 64, 96, 128, 192, 256, 512, 1024, 4096, 16384];
  const groups = 200;
  let cases = 0;
  for (let group = 0; group < groups; group++) {
    const key = randomKey();
    const cipher = new AES(key);
    const reference = new REFERENCE(key);
    for (let i = 0; i < 12; i++) {
      const size = sizes[nextUint32() % sizes.length]!;
      const plain = randomBytes(size);
      const expected = wordsBuffer(reference.encrypt(plain));
      const actual = wordsBuffer(cipher.encrypt(plain));
      assertHex(actual, expected, `AES encrypt mismatch (key ${key.toString('hex')}, size ${size})`);
      // Cross-decrypt each implementation's ciphertext with the other.
      assertHex(wordsBuffer(cipher.decrypt(expected)), plain, `AES decrypt of reference ciphertext mismatch (size ${size})`);
      assertHex(wordsBuffer(reference.decrypt(actual)), plain, `reference decrypt of new ciphertext mismatch (size ${size})`);
      assertHex(wordsBuffer(cipher.decrypt(actual)), plain, `AES round-trip mismatch (size ${size})`);
      cases++;
    }
  }
  assert.ok(cases >= 2000, `expected thousands of AES differential cases, got ${cases}`);
});

test('AES matches Node native AES-ECB (independent oracle) and returns big-endian words', () => {
  for (const size of [16, 32, 64, 256, 1024, 4096]) {
    const key = randomKey();
    const plain = randomBytes(size);
    const nativeCipher = crypto.createCipheriv(`aes-${key.length * 8}-ecb`, key, null);
    nativeCipher.setAutoPadding(false);
    const expected = nativeCipher.update(plain);
    const actual = wordsBuffer(new AES(key).encrypt(plain));
    assertHex(actual, expected, `AES encrypt vs Node ECB (${key.length * 8}-bit, ${size} bytes)`);
    const nativeDecipher = crypto.createDecipheriv(`aes-${key.length * 8}-ecb`, key, null);
    nativeDecipher.setAutoPadding(false);
    assertHex(wordsBuffer(new AES(key).decrypt(expected)), nativeDecipher.update(expected), 'AES decrypt vs Node ECB');
  }

  // Same key/plaintext given as Uint32Array words (the GramJS calling convention).
  const keyBytes = randomKey();
  const plainBytes = randomBytes(64);
  const fromBuffer = new AES(keyBytes).encrypt(plainBytes);
  const fromWords = new AES(wordsFrom(keyBytes)).encrypt(wordsFrom(plainBytes));
  assert.equal(fromWords instanceof Uint32Array, true);
  assert.equal(wordsBuffer(fromWords).toString('hex'), wordsBuffer(fromBuffer).toString('hex'));
});

test('IGE encrypt/decrypt is byte-identical to the 1.0.1 reference over thousands of random inputs', () => {
  const smallSizes = [16, 32, 48, 64, 80, 96, 128, 160, 192, 256, 320, 512, 1024];
  const mediumSizes = [2048, 4096, 8192, 16384];
  let cases = 0;

  function compare(key: Buffer, iv: Buffer, plain: Buffer, label: string): void {
    const referenceCipher = new REFERENCE.IGE(key, iv);
    const referenceDecipher = new REFERENCE.IGE(key, iv);
    const cipher = new AES.IGE(key, iv);
    const decipher = new AES.IGE(key, iv);
    const expected = wordsBuffer(referenceCipher.encrypt(plain));
    const actual = cipher.encrypt(plain);
    assert.equal(actual instanceof Uint32Array, true, 'IGE.encrypt must return a Uint32Array');
    assertHex(wordsBuffer(actual), expected, `IGE encrypt mismatch (${label})`);
    assertHex(wordsBuffer(decipher.decrypt(expected)), plain, `IGE decrypt of reference ciphertext mismatch (${label})`);
    assertHex(wordsBuffer(referenceDecipher.decrypt(wordsBuffer(actual))), plain, `reference decrypt mismatch (${label})`);
    // Reusing the same instance must restart from the constructor IV every call.
    assertHex(wordsBuffer(cipher.encrypt(plain)), expected, `IGE instance reuse mismatch (${label})`);
    cases++;
  }

  for (let i = 0; i < 1000; i++) {
    const size = smallSizes[nextUint32() % smallSizes.length]!;
    compare(randomKey(), randomBytes(32), randomBytes(size), `small ${size}`);
  }
  for (let i = 0; i < 40; i++) {
    const size = mediumSizes[nextUint32() % mediumSizes.length]!;
    compare(randomKey(), randomBytes(32), randomBytes(size), `medium ${size}`);
  }
  for (const size of [65536, 65536, 65536, 262144, 262144, 1048576]) {
    compare(randomKey(), randomBytes(32), randomBytes(size), `large ${size}`);
  }

  assert.ok(cases >= 1000, `expected thousands of IGE differential cases, got ${cases}`);
});

test('IGE accepts word-array input/keys and rejects non block-aligned input', () => {
  const key = randomKey();
  const iv = randomBytes(32);
  const plain = randomBytes(256);
  const fromBuffer = wordsBuffer(new AES.IGE(key, iv).encrypt(plain));
  const fromWords = wordsBuffer(
    new AES.IGE(wordsFrom(key), wordsFrom(iv)).encrypt(wordsFrom(plain) as unknown as Uint32Array),
  );
  assert.equal(fromWords.toString('hex'), fromBuffer.toString('hex'));
  assert.throws(() => new AES.IGE(key, iv).encrypt(Buffer.alloc(24)), /IGE input must be a multiple of 16 bytes/);
});

test('CTR keystream matches Node aes-256-ctr byte-for-byte across consecutive calls', () => {
  const sequences = [
    [16, 32, 16, 64, 4, 12, 100],
    [16, 16, 16],
    [1024, 16, 512],
    [4, 8, 12, 16, 32, 48],
    [0, 16, 0, 32],
  ];
  for (const sizes of sequences) {
    const key = crypto.randomBytes(32);
    const counter = crypto.randomBytes(16);
    const nodeCipher = crypto.createCipheriv('aes-256-ctr', key, counter);
    const ctr = new AES.CTR(key, new Uint32Array(wordsFrom(counter)));
    for (const size of sizes) {
      const message = randomBytes(size);
      const expected = nodeCipher.update(message);
      const actual = wordsBuffer(ctr.encrypt(message)).subarray(0, size);
      assertHex(actual, expected, `CTR mismatch (consecutive sizes ${sizes.join(',')}, size ${size})`);
    }
  }
});

test('CTR works for 128/192-bit keys and for Buffer counters', () => {
  for (const [bits, keyLength] of [
    [128, 16],
    [192, 24],
    [256, 32],
  ] as const) {
    const key = crypto.randomBytes(keyLength);
    const counterWords = new Uint32Array(4);
    crypto.randomFillSync(counterWords);
    const counterBytes = wordsBuffer(counterWords);
    const nodeCipher = crypto.createCipheriv(`aes-${bits}-ctr`, key, counterBytes);
    const ctrFromWords = new AES.CTR(key, new Uint32Array(counterWords));
    const ctrFromBuffer = new AES.CTR(key, Buffer.from(counterBytes));
    const message = randomBytes(4096);
    assertHex(wordsBuffer(ctrFromWords.encrypt(message)), nodeCipher.update(message), `CTR words counter ${bits}`);
    const nodeAgain = crypto.createCipheriv(`aes-${bits}-ctr`, key, counterBytes);
    assertHex(wordsBuffer(ctrFromBuffer.encrypt(message)), nodeAgain.update(message), `CTR buffer counter ${bits}`);
  }
});

test('CTR increments its 128-bit counter big-endian and round-trips', () => {
  const key = crypto.randomBytes(32);
  const counterWords = new Uint32Array([0, 0, 0, 0xffffffff]);
  const nodeCipher = crypto.createCipheriv('aes-256-ctr', key, wordsBuffer(counterWords));
  const ctr = new AES.CTR(key, new Uint32Array(counterWords));
  const message = randomBytes(48);
  assertHex(wordsBuffer(ctr.encrypt(message)), nodeCipher.update(message), 'CTR 128-bit carry mismatch');
  assert.equal(ctr.counter[0], 0);
  assert.equal(ctr.counter[1], 0);
  assert.equal(ctr.counter[2], 1);
  assert.equal(ctr.counter[3], 2);

  const encryptCtr = new AES.CTR(key, new Uint32Array(wordsFrom(crypto.randomBytes(16))));
  const decryptCtr = new AES.CTR(key, encryptCtr.counter.slice());
  const plain = randomBytes(1000);
  const cipher = wordsBuffer(encryptCtr.encrypt(plain));
  assertHex(wordsBuffer(decryptCtr.decrypt(cipher)), plain, 'CTR round-trip mismatch');
});

test('CTR writes into the provided out array and validates word alignment', () => {
  const key = crypto.randomBytes(32);
  const ctr = new AES.CTR(key, new Uint32Array(4));
  const message = randomBytes(64);
  const out = new Uint32Array(16);
  const result = ctr.encrypt(message, out);
  assert.equal(result, out, 'CTR must return the provided out array');
  assertHex(wordsBuffer(out), wordsBuffer(new AES.CTR(key, new Uint32Array(4)).encrypt(message)), 'CTR out mismatch');
  assert.throws(
    () => new AES.CTR(key, new Uint32Array(4)).encrypt(Buffer.alloc(6)),
    /AES: cannot convert a 6-byte buffer to 32-bit words: length is not a multiple of 4/,
  );
});

test('module export shape is unchanged and AES validates its inputs', () => {
  assert.equal(typeof AES, 'function');
  assert.equal(AES.default, AES);
  assert.equal(typeof AES.IGE, 'function');
  assert.equal(typeof AES.CTR, 'function');
  assert.throws(() => new AES(Buffer.alloc(7)), /Invalid key size/);
  assert.throws(() => new AES(Buffer.alloc(32)).encrypt(Buffer.alloc(15)), /AES input must be a multiple of 16 bytes/);
});
