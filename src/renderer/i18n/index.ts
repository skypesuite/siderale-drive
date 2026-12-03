// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Renderer i18n: language resolution, typed translation with interpolation and
 * helpers to map backend error codes to localised messages.
 */
import type { Lang, TranslateParams } from '../../shared/locales/types';
import type { Dictionary, MessageKey } from '../../shared/locales/types';
import type { LanguageSetting } from '../../shared/types';
import { en } from './en';
import { it } from './it';

export type { Lang, MessageKey, TranslateParams };

export const SUPPORTED_LANGS: Lang[] = ['it', 'en'];

const DICTIONARIES: Record<Lang, Dictionary> = { it, en };

export type TranslateFn = (key: MessageKey, params?: TranslateParams) => string;

/** Resolves the effective interface language from the setting and the OS locale. */
export function resolveLanguage(setting: LanguageSetting, navigatorLanguage: string): Lang {
  if (setting === 'it' || setting === 'en') return setting;
  const nav = (navigatorLanguage || '').toLowerCase();
  return nav.startsWith('it') ? 'it' : 'en';
}

/**
 * Replaces `{placeholder}` tokens inside a message. Unknown placeholders are
 * left untouched on purpose so a missing parameter is visible during QA
 * instead of silently collapsing the sentence.
 */
export function interpolate(template: string, params?: TranslateParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    if (value === undefined || value === null) return match;
    return String(value);
  });
}

/** Returns true when `key` exists in one of the dictionaries. */
export function isMessageKey(key: string): key is MessageKey {
  return Object.prototype.hasOwnProperty.call(it, key);
}

/** Looks a message up in the given language. */
export function translate(lang: Lang, key: MessageKey, params?: TranslateParams): string {
  const dictionary = DICTIONARIES[lang] ?? it;
  return interpolate(dictionary[key], params);
}

/** Creates a translator bound to a language (stable per language for React deps). */
export function createTranslator(lang: Lang): TranslateFn {
  return (key, params) => translate(lang, key, params);
}

/**
 * Returns the localised message key for a backend error code such as
 * `E_NO_API_KEY`. Unknown codes fall back to the generic error message.
 */
export function errorMessageKey(code: string | null | undefined): MessageKey {
  if (!code) return 'error.generic';
  const cleaned = code.trim().toUpperCase().split(':')[0] ?? '';
  const candidate = `error.${cleaned}`;
  if (isMessageKey(candidate)) return candidate;
  if (cleaned.startsWith('E_INVALID_ARGUMENT')) return 'error.E_INVALID_ARGUMENT';
  return 'error.generic';
}

/**
 * Returns the localised practical-hint key for a backend error code. Every
 * known code has a "what to do next" hint; unknown codes use the generic hint.
 */
export function errorHintKey(code: string | null | undefined): MessageKey {
  if (!code) return 'error.hint.generic';
  const cleaned = code.trim().toUpperCase().split(':')[0] ?? '';
  const candidate = `error.hint.${cleaned}`;
  if (isMessageKey(candidate)) return candidate;
  if (cleaned.startsWith('E_INVALID_ARGUMENT')) return 'error.hint.E_INVALID_ARGUMENT';
  return 'error.hint.generic';
}

/** Translates an error code, falling back to the generic message. */
export function translateErrorCode(lang: Lang, code: string | null | undefined): string {
  return translate(lang, errorMessageKey(code));
}

/** Message key for a file/media kind coming from the backend. */
export function kindMessageKey(kind: string): MessageKey {
  switch (kind) {
    case 'image':
      return 'kind.image';
    case 'video':
      return 'kind.video';
    case 'audio':
      return 'kind.audio';
    case 'document':
      return 'kind.document';
    case 'archive':
      return 'kind.archive';
    case 'folder':
      return 'kind.folder';
    default:
      return 'kind.other';
  }
}

/** Re-exported dictionaries, useful for tests and tooling. */
export { it, en };
