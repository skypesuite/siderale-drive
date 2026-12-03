// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/** Shared types for the localisation dictionaries. */
import type { it } from './it';

/** Every message key understood by the UI, derived from the Italian source of truth. */
export type MessageKey = keyof typeof it;

/** Interpolation values: `{name}` placeholders inside a message. */
export type TranslateParams = Record<string, string | number>;

/** Shape every locale dictionary must implement. */
export type Dictionary = Record<MessageKey, string>;

/** Language codes supported by the interface. */
export type Lang = 'it' | 'en';
