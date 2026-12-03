// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Pure policy for the Telegram session vault. Kept separate from
 * `session-vault.ts` (which imports Electron `safeStorage`) so the decision
 * logic can be unit-tested without Electron.
 *
 * A session string contains the Telegram auth key: it is a secret exactly like a
 * password. Production builds of Siderale Drive MUST NEVER persist it in
 * plaintext.
 *
 * The old runtime escape hatch (the `SIDERALE_ALLOW_PLAINTEXT_SESSION`
 * environment variable) has been replaced by a **compile-time constant**:
 *
 *   - `scripts/build.mjs` (production build) defines
 *     `__SIDERALE_ALLOW_PLAINTEXT__ = false`;
 *   - `scripts/test.mjs` (test bundle) defines
 *     `__SIDERALE_ALLOW_PLAINTEXT__ = true`, so the test runner can exercise the
 *     legacy `PLAIN` fallback without DPAPI.
 *
 * Because the switch is a literal at bundle time, esbuild's syntax
 * minification removes the plaintext save/load branches (and the
 * encode/decode helpers they reference) from the production bundle: the
 * plaintext fallback is not merely disabled, it is not shipped. There is no
 * environment variable, no runtime flag and no way for a deployed app to
 * re-enable it. A legacy `PLAIN` file found on disk in production is only
 * detected and deleted (see `classifySessionFile` / `session-vault.ts`).
 */

/**
 * Compile-time switch injected by the bundler (`define`). Declared here and in
 * `session-vault.ts` so both modules type-check without a global shim. This
 * identifier is replaced by a boolean literal at bundle time, which is what
 * allows dead-code elimination.
 */
declare const __SIDERALE_ALLOW_PLAINTEXT__: boolean;

/** Marker prefix of a plaintext session file. */
export const PLAINTEXT_SESSION_MARKER = 'PLAIN';

export type SessionFileKind = 'missing' | 'plaintext' | 'encrypted';

/**
 * True only when the bundle was compiled with the test-only plaintext
 * fallback (`scripts/test.mjs`). Production builds always return `false`:
 * the value comes from the compile-time constant, not from `process.env`.
 */
export function plaintextSessionAllowed(): boolean {
  return __SIDERALE_ALLOW_PLAINTEXT__;
}

/** Classifies the on-disk session payload without decrypting it. */
export function classifySessionFile(raw: Buffer | null | undefined): SessionFileKind {
  if (!raw || raw.length === 0) return 'missing';
  if (raw.length >= PLAINTEXT_SESSION_MARKER.length && raw.subarray(0, PLAINTEXT_SESSION_MARKER.length).toString('utf8') === PLAINTEXT_SESSION_MARKER) {
    return 'plaintext';
  }
  return 'encrypted';
}

/**
 * Extracts the session string from a marked plaintext payload.
 *
 * Test bundle only: the production bundle is compiled with the fallback off, so
 * esbuild removes this function together with the dead branch that calls it.
 */
export function decodePlaintextSession(raw: Buffer): string {
  return raw.subarray(PLAINTEXT_SESSION_MARKER.length).toString('utf8');
}

/**
 * Builds the marked plaintext payload.
 *
 * Test bundle only: removed from the production bundle by dead-code
 * elimination for the same reason as `decodePlaintextSession`.
 */
export function encodePlaintextSession(session: string): Buffer {
  return Buffer.concat([Buffer.from(PLAINTEXT_SESSION_MARKER, 'utf8'), Buffer.from(session, 'utf8')]);
}
