// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Siderale Drive — original, MIT-licensed AES primitives.
 *
 * This package deliberately exposes the small API surface that GramJS uses
 * (`default` AES block cipher with word arrays, `IGE` and `CTR` modes) and
 * implements it on top of Node's native `crypto` module. It replaces the
 * GPL-3.0-or-later `@cryptography/aes` transitive dependency so that the MIT
 * application never bundles GPL code.
 *
 * Word convention (same as GramJS): a 32-bit word stores four bytes in
 * big-endian order; `Uint32Array` in, `Uint32Array` out.
 *
 * Performance notes (see docs/aes-ige.md and scripts/bench-aes.mjs):
 *  - AES creates its native ECB cipher/decipher lazily, ONCE per instance, and
 *    reuses `update()` for every call. ECB is stateless per block and every
 *    accepted input is a multiple of the block size, so `final()` is never
 *    needed; a 4-word counter encryption therefore costs one native
 *    `update(16)` instead of a full `createCipheriv` + `update` + `final`.
 *  - IGE works directly on the caller's Buffer (no Buffer<->word round trips),
 *    keeps the chaining words in locals, writes straight into a single output
 *    Uint32Array and reuses one preallocated 16-byte block scratch Buffer.
 *    A native ECB `update()` of exactly one block per IGE block is inherently
 *    required by IGE's ciphertext feedback (so a whole-message ECB call is not
 *    possible), but no cipher is created and no per-block conversion happens.
 *  - CTR feeds the AES block output (big-endian words) through a word-wise XOR
 *    and increments the 16-byte counter big-endian, exactly like OpenSSL CTR.
 */
'use strict';

const crypto = require('node:crypto');

function toKeyBuffer(key) {
  if (Buffer.isBuffer(key)) return key;
  if (key instanceof Uint8Array) return Buffer.from(key);
  if (key instanceof Uint32Array) return wordsToBuffer(key);
  if (typeof key === 'string') return Buffer.from(key, 'utf8');
  throw new Error('Unable to create AES key');
}

function wordsToBuffer(words) {
  if (Buffer.isBuffer(words)) return words;
  if (words instanceof Uint8Array && !(words instanceof Uint32Array)) return Buffer.from(words);
  const list = words instanceof Uint32Array ? words : new Uint32Array(words);
  const buffer = Buffer.allocUnsafe(list.length * 4);
  for (let i = 0; i < list.length; i++) buffer.writeUInt32BE(list[i] >>> 0, i * 4);
  return buffer;
}

function bufferToWords(buffer) {
  if (buffer.length % 4 !== 0) {
    throw new Error(
      `AES: cannot convert a ${buffer.length}-byte buffer to 32-bit words: length is not a multiple of 4`,
    );
  }
  const words = new Uint32Array(buffer.length / 4);
  for (let i = 0; i < words.length; i++) words[i] = buffer.readUInt32BE(i * 4);
  return words;
}

function algorithmForKey(key) {
  const bits = key.length * 8;
  if (bits !== 128 && bits !== 192 && bits !== 256) throw new Error('Invalid key size');
  return `aes-${bits}-ecb`;
}

function createBlockCipher(key, algorithm, decrypt) {
  const cipher = decrypt ? crypto.createDecipheriv(algorithm, key, null) : crypto.createCipheriv(algorithm, key, null);
  cipher.setAutoPadding(false);
  return cipher;
}

function wordsToBufferInto(words, buffer, byteOffset = 0) {
  for (let i = 0; i < words.length; i++) buffer.writeUInt32BE(words[i] >>> 0, byteOffset + i * 4);
  return buffer;
}

/**
 * Normalise a message to a Buffer of big-endian bytes without copying when the
 * caller already passes a Buffer (the GramJS path) and without wrapping word
 * values into a fresh Buffer when they fit the per-instance scratch buffer.
 */
function messageToBuffer(message, scratch) {
  if (Buffer.isBuffer(message)) return message;
  if (message instanceof Uint32Array) {
    const size = message.length * 4;
    if (size === scratch.length) return wordsToBufferInto(message, scratch, 0);
    const buffer = Buffer.allocUnsafe(size);
    return wordsToBufferInto(message, buffer, 0);
  }
  if (message instanceof Uint8Array) return Buffer.from(message.buffer, message.byteOffset, message.byteLength);
  if (Array.isArray(message)) return wordsToBuffer(new Uint32Array(message));
  throw new Error('Unable to create AES message');
}

function messageToWords(message) {
  if (message instanceof Uint32Array) return message;
  if (Buffer.isBuffer(message)) return bufferToWords(message);
  if (message instanceof Uint8Array) {
    return bufferToWords(Buffer.from(message.buffer, message.byteOffset, message.byteLength));
  }
  if (Array.isArray(message)) return new Uint32Array(message);
  throw new Error('Unable to create AES message');
}

class AES {
  constructor(key) {
    this.key = toKeyBuffer(key);
    this._algorithm = algorithmForKey(this.key);
    this.encKey = bufferToWords(this.key);
    this.decKey = bufferToWords(this.key);
    this._encCipher = null;
    this._decCipher = null;
    // Reused only for 4-word (16-byte) inputs, i.e. the GramJS counter path.
    this._scratch = Buffer.allocUnsafe(16);
  }

  _blockCipher(decrypt) {
    if (decrypt) {
      if (this._decCipher === null) this._decCipher = createBlockCipher(this.key, this._algorithm, true);
      return this._decCipher;
    }
    if (this._encCipher === null) this._encCipher = createBlockCipher(this.key, this._algorithm, false);
    return this._encCipher;
  }

  _run(message, decrypt) {
    const input = messageToBuffer(message, this._scratch);
    if (input.length % 16 !== 0) throw new Error('AES input must be a multiple of 16 bytes');
    if (input.length === 0) return new Uint32Array(0);
    return bufferToWords(this._blockCipher(decrypt).update(input));
  }

  encrypt(message) {
    return this._run(message, false);
  }

  decrypt(message) {
    return this._run(message, true);
  }
}

function xorWordsInto(left, right, out) {
  for (let i = 0; i < left.length; i++) out[i] = left[i] ^ right[i];
  return out;
}

/**
 * AES-IGE (used by MTProto). `iv` is 32 bytes: first half for the plaintext
 * chain, second half for the ciphertext chain.
 */
class IGE {
  constructor(key, iv, blockSize = 16) {
    if (blockSize !== 16) throw new Error('Only 16-byte blocks are supported');
    this.key = toKeyBuffer(key);
    this.iv = toKeyBuffer(iv);
    if (this.iv.length !== 32) throw new Error('IGE IV must be 32 bytes');
    this._algorithm = algorithmForKey(this.key);
    this.blockSize = blockSize;
    this._encCipher = null;
    this._decCipher = null;
    this._scratch = Buffer.allocUnsafe(16);
    this._aes = null;
  }

  // Backwards-compatible view over the block cipher wrapper (lazily built).
  get cipher() {
    if (this._aes === null) this._aes = new AES(this.key);
    return this._aes;
  }

  _blockCipher(decrypt) {
    if (decrypt) {
      if (this._decCipher === null) this._decCipher = createBlockCipher(this.key, this._algorithm, true);
      return this._decCipher;
    }
    if (this._encCipher === null) this._encCipher = createBlockCipher(this.key, this._algorithm, false);
    return this._encCipher;
  }

  _crypt(message, decrypt) {
    let input;
    if (Buffer.isBuffer(message)) input = message;
    else if (message instanceof Uint32Array) input = wordsToBuffer(message);
    else if (message instanceof Uint8Array) input = Buffer.from(message.buffer, message.byteOffset, message.byteLength);
    else if (Array.isArray(message)) input = wordsToBuffer(new Uint32Array(message));
    else throw new Error('Unable to create IGE message');

    const length = input.length;
    if (length % 16 !== 0) throw new Error('IGE input must be a multiple of 16 bytes');

    const out = new Uint32Array(length / 4);
    if (length === 0) return out;

    const iv = this.iv;
    // IGE keeps two chaining values, held as big-endian words: the previous
    // ciphertext block (before the block cipher) and the previous plaintext
    // block (after it).
    let prevCipher0 = iv.readUInt32BE(0);
    let prevCipher1 = iv.readUInt32BE(4);
    let prevCipher2 = iv.readUInt32BE(8);
    let prevCipher3 = iv.readUInt32BE(12);
    let prevPlain0 = iv.readUInt32BE(16);
    let prevPlain1 = iv.readUInt32BE(20);
    let prevPlain2 = iv.readUInt32BE(24);
    let prevPlain3 = iv.readUInt32BE(28);

    const scratch = this._scratch;
    const cipher = this._blockCipher(decrypt);

    if (decrypt) {
      for (let offset = 0, word = 0; offset < length; offset += 16, word += 4) {
        const cipher0 = input.readUInt32BE(offset);
        const cipher1 = input.readUInt32BE(offset + 4);
        const cipher2 = input.readUInt32BE(offset + 8);
        const cipher3 = input.readUInt32BE(offset + 12);
        scratch.writeUInt32BE((cipher0 ^ prevPlain0) >>> 0, 0);
        scratch.writeUInt32BE((cipher1 ^ prevPlain1) >>> 0, 4);
        scratch.writeUInt32BE((cipher2 ^ prevPlain2) >>> 0, 8);
        scratch.writeUInt32BE((cipher3 ^ prevPlain3) >>> 0, 12);
        const block = cipher.update(scratch);
        const plain0 = (block.readUInt32BE(0) ^ prevCipher0) >>> 0;
        const plain1 = (block.readUInt32BE(4) ^ prevCipher1) >>> 0;
        const plain2 = (block.readUInt32BE(8) ^ prevCipher2) >>> 0;
        const plain3 = (block.readUInt32BE(12) ^ prevCipher3) >>> 0;
        out[word] = plain0;
        out[word + 1] = plain1;
        out[word + 2] = plain2;
        out[word + 3] = plain3;
        prevPlain0 = plain0;
        prevPlain1 = plain1;
        prevPlain2 = plain2;
        prevPlain3 = plain3;
        prevCipher0 = cipher0;
        prevCipher1 = cipher1;
        prevCipher2 = cipher2;
        prevCipher3 = cipher3;
      }
    } else {
      for (let offset = 0, word = 0; offset < length; offset += 16, word += 4) {
        const plain0 = input.readUInt32BE(offset);
        const plain1 = input.readUInt32BE(offset + 4);
        const plain2 = input.readUInt32BE(offset + 8);
        const plain3 = input.readUInt32BE(offset + 12);
        scratch.writeUInt32BE((plain0 ^ prevCipher0) >>> 0, 0);
        scratch.writeUInt32BE((plain1 ^ prevCipher1) >>> 0, 4);
        scratch.writeUInt32BE((plain2 ^ prevCipher2) >>> 0, 8);
        scratch.writeUInt32BE((plain3 ^ prevCipher3) >>> 0, 12);
        const block = cipher.update(scratch);
        const cipher0 = (block.readUInt32BE(0) ^ prevPlain0) >>> 0;
        const cipher1 = (block.readUInt32BE(4) ^ prevPlain1) >>> 0;
        const cipher2 = (block.readUInt32BE(8) ^ prevPlain2) >>> 0;
        const cipher3 = (block.readUInt32BE(12) ^ prevPlain3) >>> 0;
        out[word] = cipher0;
        out[word + 1] = cipher1;
        out[word + 2] = cipher2;
        out[word + 3] = cipher3;
        prevCipher0 = cipher0;
        prevCipher1 = cipher1;
        prevCipher2 = cipher2;
        prevCipher3 = cipher3;
        prevPlain0 = plain0;
        prevPlain1 = plain1;
        prevPlain2 = plain2;
        prevPlain3 = plain3;
      }
    }

    return out;
  }

  encrypt(message) {
    return this._crypt(message, false);
  }

  decrypt(message) {
    return this._crypt(message, true);
  }
}

class CTR {
  constructor(key, counter, blockSize = 16) {
    this.key = toKeyBuffer(key);
    this.counter = counter instanceof Uint32Array ? counter : bufferToWords(toKeyBuffer(counter));
    if (this.counter.length !== 4) throw new Error('AES-CTR mode counter must be 16 bytes length');
    this._algorithm = algorithmForKey(this.key);
    this.blockSize = blockSize;
    // Offset 16 means "keystream exhausted": the first block is generated lazily
    // on the first byte/word, exactly like OpenSSL's CTR stream.
    this.offset = 16;
    // Same AES wrapper/shape as 1.0.1 so external code that peeks at these
    // fields keeps working.
    this.cipher = new AES(this.key);
    this._keystream = new Uint32Array(4);
  }

  _advanceKeystream() {
    const block = this.cipher.encrypt(this.counter);
    this._keystream[0] = block[0];
    this._keystream[1] = block[1];
    this._keystream[2] = block[2];
    this._keystream[3] = block[3];
    this.incrementCounter();
  }

  encrypt(message, out) {
    const words = messageToWords(message);
    const result = out === undefined || out === null ? new Uint32Array(words.length) : out;
    let offset = this.offset;
    for (let i = 0; i < words.length; i++) {
      if (offset === 16) {
        this._advanceKeystream();
        offset = 0;
      }
      result[i] = (words[i] ^ this._keystream[offset >>> 2]) >>> 0;
      offset += 4;
    }
    this.offset = offset;
    return result;
  }

  decrypt(message, out) {
    return this.encrypt(message, out);
  }

  incrementCounter() {
    for (let i = this.counter.length - 1; i >= 0; i--) {
      this.counter[i] = (this.counter[i] + 1) >>> 0;
      if (this.counter[i] !== 0) return;
    }
  }
}

module.exports = AES;
module.exports.default = AES;
module.exports.IGE = IGE;
module.exports.CTR = CTR;
