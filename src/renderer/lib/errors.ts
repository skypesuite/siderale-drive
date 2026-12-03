// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Error normalisation. IPC rejections arrive as strings such as
 * `Error invoking remote method 'auth:phone': Error: E_PHONE_INVALID`; the UI
 * only cares about the stable error code so it can show a localised message.
 */
import { errorHintKey, errorMessageKey, translate, type Lang } from '../i18n';

const CODE_PATTERN = /\b(E_[A-Z0-9_]{2,})\b/;

export interface NormalizedError {
  code: string | null;
  message: string;
  raw: string;
}

/** Extracts a stable error code from any thrown value. */
export function extractErrorCode(error: unknown): string | null {
  return normalizeError(error).code;
}

/** Normalises a thrown value into a code plus a readable message. */
export function normalizeError(error: unknown): NormalizedError {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : error && typeof error === 'object'
          ? JSON.stringify(error)
          : String(error ?? '');
  const match = message.match(CODE_PATTERN);
  let code = match?.[1] ?? null;
  if (!code) {
    if (/network|fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|socket hang|net::/i.test(message)) {
      code = 'E_NETWORK';
    } else if (/timeout|timed out/i.test(message)) {
      code = 'E_TIMEOUT';
    }
  }
  return { code, message, raw: message };
}

/**
 * Returns the localised message plus its practical hint for a backend error
 * code, e.g. "Componente WinFsp non installato. Apri Unità e premi «Installa
 * componente»…". The hint makes every failure actionable instead of generic.
 */
export function errorTextForCode(
  lang: Lang,
  code: string | null | undefined,
  includeHint = true,
): string {
  const message = translate(lang, errorMessageKey(code));
  if (!includeHint) return message;
  const hint = translate(lang, errorHintKey(code));
  return hint && hint !== message ? `${message} ${hint}` : message;
}

/** Returns the localised, actionable human-readable text for a thrown value. */
export function errorText(error: unknown, lang: Lang, includeHint = true): string {
  return errorTextForCode(lang, normalizeError(error).code, includeHint);
}
