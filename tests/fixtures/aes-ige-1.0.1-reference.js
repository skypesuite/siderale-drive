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
  const buffer = Buffer.alloc(list.length * 4);
  for (let i = 0; i < list.length; i++) buffer.writeUInt32BE(list[i] >>> 0, i * 4);
  return buffer;
}

function bufferToWords(buffer) {
  const words = new Uint32Array(buffer.length / 4);
  for (let i = 0; i < words.length; i++) words[i] = buffer.readUInt32BE(i * 4);
  return words;
}

function ecbCipher(key, decrypt) {
  const bits = key.length * 8;
  if (bits !== 128 && bits !== 192 && bits !== 256) throw new Error('Invalid key size');
  const algorithm = `aes-${bits}-ecb`;
  return {
    run(input) {
      if (input.length % 16 !== 0) throw new Error('AES input must be a multiple of 16 bytes');
      if (decrypt) {
        const decipher = crypto.createDecipheriv(algorithm, key, null);
        decipher.setAutoPadding(false);
        return Buffer.concat([decipher.update(input), decipher.final()]);
      }
      const cipher = crypto.createCipheriv(algorithm, key, null);
      cipher.setAutoPadding(false);
      return Buffer.concat([cipher.update(input), cipher.final()]);
    },
  };
}

class AES {
  constructor(key) {
    this.key = toKeyBuffer(key);
    this.encKey = bufferToWords(this.key);
    this.decKey = bufferToWords(this.key);
    this._enc = ecbCipher(this.key, false);
    this._dec = ecbCipher(this.key, true);
  }

  encrypt(message) {
    return bufferToWords(this._enc.run(wordsToBuffer(message)));
  }

  decrypt(message) {
    return bufferToWords(this._dec.run(wordsToBuffer(message)));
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
    this.cipher = new AES(this.key);
    this.blockSize = blockSize;
  }

  _crypt(message, decrypt) {
    const input = wordsToBuffer(message);
    if (input.length % 16 !== 0) throw new Error('IGE input must be a multiple of 16 bytes');
    const out = Buffer.alloc(input.length);
    // IGE keeps two chaining values: the previous ciphertext block (used before
    // the block cipher) and the previous plaintext block (used after it).
    let prevCipher = Buffer.from(this.iv.subarray(0, 16));
    let prevPlain = Buffer.from(this.iv.subarray(16, 32));
    for (let offset = 0; offset < input.length; offset += 16) {
      const block = input.subarray(offset, offset + 16);
      const x = Buffer.alloc(16);
      if (decrypt) {
        for (let i = 0; i < 16; i++) x[i] = block[i] ^ prevPlain[i];
        const decrypted = wordsToBuffer(this.cipher.decrypt(bufferToWords(x)));
        for (let i = 0; i < 16; i++) out[offset + i] = decrypted[i] ^ prevCipher[i];
        prevPlain = Buffer.from(out.subarray(offset, offset + 16));
        prevCipher = Buffer.from(block);
      } else {
        for (let i = 0; i < 16; i++) x[i] = block[i] ^ prevCipher[i];
        const encrypted = wordsToBuffer(this.cipher.encrypt(bufferToWords(x)));
        for (let i = 0; i < 16; i++) out[offset + i] = encrypted[i] ^ prevPlain[i];
        prevCipher = Buffer.from(out.subarray(offset, offset + 16));
        prevPlain = Buffer.from(block);
      }
    }
    return bufferToWords(out);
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
    this.cipher = new AES(this.key);
    this.blockSize = blockSize;
    this.offset = 0;
  }

  encrypt(message, out) {
    const input = wordsToBuffer(message);
    const result = out || new Uint32Array(Math.ceil(input.length / 4));
    const keystream = Buffer.alloc(input.length);
    for (let offset = 0; offset < input.length; offset += 16) {
      const block = Buffer.from(this.cipher.encrypt(new Uint32Array(this.counter)).buffer);
      const length = Math.min(16, input.length - offset);
      block.copy(keystream, offset, 0, length);
      this.incrementCounter();
    }
    for (let i = 0; i < input.length; i++) keystream[i] ^= input[i];
    const words = bufferToWords(keystream);
    result.set(words);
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
