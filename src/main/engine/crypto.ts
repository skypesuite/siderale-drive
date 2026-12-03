// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
import crypto from 'node:crypto';

/**
 * Client-side encryption primitives.
 *
 * - Key derivation: scrypt (RFC 7914) with N=2^17, r=8, p=1 (about 128 MiB and
 *   ~1 second on a modern desktop). This satisfies the "Argon2id or scrypt"
 *   requirement without pulling a native dependency.
 * - Payload format: "SDR1" magic | 12-byte nonce | 16-byte GCM tag | ciphertext.
 * - Every chunk is authenticated with AES-256-GCM using a chunk-specific AAD so
 *   chunks cannot be reordered or swapped between files.
 */

export interface KdfParams {
  N: number;
  r: number;
  p: number;
  keyLen: number;
}

export const DEFAULT_KDF: KdfParams = { N: 1 << 17, r: 8, p: 1, keyLen: 32 };
const MAGIC = Buffer.from('SDR1', 'utf8');
const NONCE_LEN = 12;
const TAG_LEN = 16;
const CHECK_PLAINTEXT = 'SIDERALE-DRIVE-VAULT-V1';

export interface VaultDescriptor {
  version: 1;
  salt: string;
  kdf: KdfParams;
  check: string;
  fingerprint: string;
  createdAt: number;
}

export interface RecoveryFile extends VaultDescriptor {
  format: 'siderale-drive-recovery';
  key: string;
  warning: string;
}

export function deriveKey(passphrase: string, salt: Buffer, params: KdfParams = DEFAULT_KDF): Buffer {
  const normalized = passphrase.normalize('NFKC');
  return crypto.scryptSync(normalized, salt, params.keyLen, {
    N: params.N,
    r: params.r,
    p: params.p,
    maxmem: 512 * 1024 * 1024,
  });
}

export function fingerprintKey(key: Buffer): string {
  const hex = crypto.createHash('sha256').update(key).digest('hex').slice(0, 16).toUpperCase();
  return hex.match(/.{1,4}/g)?.join(' ') ?? hex;
}

export function encryptPayload(plain: Buffer, key: Buffer, aad: string): Buffer {
  const nonce = crypto.randomBytes(NONCE_LEN);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, nonce, tag, encrypted]);
}

export function decryptPayload(payload: Buffer, key: Buffer, aad: string): Buffer {
  if (payload.length < MAGIC.length + NONCE_LEN + TAG_LEN) throw new Error('E_CORRUPT_PAYLOAD');
  if (!payload.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('E_BAD_MAGIC');
  const nonce = payload.subarray(MAGIC.length, MAGIC.length + NONCE_LEN);
  const tag = payload.subarray(MAGIC.length + NONCE_LEN, MAGIC.length + NONCE_LEN + TAG_LEN);
  const ciphertext = payload.subarray(MAGIC.length + NONCE_LEN + TAG_LEN);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function createVault(passphrase: string): { descriptor: VaultDescriptor; key: Buffer } {
  const salt = crypto.randomBytes(16);
  const key = deriveKey(passphrase, salt);
  const check = encryptPayload(Buffer.from(CHECK_PLAINTEXT, 'utf8'), key, 'vault-check');
  const descriptor: VaultDescriptor = {
    version: 1,
    salt: salt.toString('base64'),
    kdf: { ...DEFAULT_KDF },
    check: check.toString('base64'),
    fingerprint: fingerprintKey(key),
    createdAt: Date.now(),
  };
  return { descriptor, key };
}

export function verifyVault(passphrase: string, descriptor: VaultDescriptor): Buffer | null {
  try {
    const salt = Buffer.from(descriptor.salt, 'base64');
    const key = deriveKey(passphrase, salt, descriptor.kdf);
    const check = Buffer.from(descriptor.check, 'base64');
    const plain = decryptPayload(check, key, 'vault-check');
    if (plain.toString('utf8') !== CHECK_PLAINTEXT) return null;
    return key;
  } catch {
    return null;
  }
}

export function exportRecoveryFile(descriptor: VaultDescriptor, key: Buffer): RecoveryFile {
  return {
    format: 'siderale-drive-recovery',
    ...descriptor,
    key: key.toString('base64'),
    warning:
      'Questo file permette di recuperare i file cifrati di Siderale Drive senza la passphrase. ' +
      'Conservalo in un luogo sicuro e offline. / This file can recover your encrypted Siderale Drive files ' +
      'without the passphrase. Keep it offline and safe.',
  };
}

export function parseRecoveryFile(json: unknown): { descriptor: VaultDescriptor; key: Buffer } | null {
  if (!json || typeof json !== 'object') return null;
  const r = json as Partial<RecoveryFile>;
  if (r.format !== 'siderale-drive-recovery' || typeof r.key !== 'string' || typeof r.salt !== 'string') return null;
  if (typeof r.check !== 'string' || !r.kdf || typeof r.kdf !== 'object') return null;
  try {
    const key = Buffer.from(r.key, 'base64');
    if (key.length !== 32) return null;
    const check = decryptPayload(Buffer.from(r.check, 'base64'), key, 'vault-check');
    if (check.toString('utf8') !== CHECK_PLAINTEXT) return null;
    return {
      descriptor: {
        version: 1,
        salt: r.salt,
        kdf: r.kdf as KdfParams,
        check: r.check,
        fingerprint: typeof r.fingerprint === 'string' ? r.fingerprint : fingerprintKey(key),
        createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
      },
      key,
    };
  } catch {
    return null;
  }
}

export function chunkAad(fileId: string, chunkIndex: number): string {
  return `sdr-chunk:${fileId}:${chunkIndex}`;
}

export function indexAad(generation: number): string {
  return `sdr-index:${generation}`;
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}
