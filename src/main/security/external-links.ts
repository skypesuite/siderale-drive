// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * External-link allowlist.
 *
 * The renderer is sandboxed, but `window.open`/navigation and the backend's
 * `openExternal` handler are the two places where a compromised renderer could
 * ask the OS to open an arbitrary URL (javascript:, file:, lookalike domains,
 * URL-embedded credentials, ...). Both paths call this pure function instead of
 * trusting the renderer.
 *
 * Policy (strict, exact host match — no implicit subdomains):
 *  - only `https:`,
 *  - no username/password in the URL,
 *  - host must be one of the Telegram documentation hosts,
 *  - plus the host of the optional project URL (`SIDERALE_PROJECT_URL`, https
 *    only). This lets a fork point "Project page" at its own domain without
 *    allowing arbitrary URLs from the renderer.
 *
 * Pure module: no Electron imports, unit-tested.
 */

export const TELEGRAM_ALLOWED_HOSTS: readonly string[] = ['my.telegram.org', 'core.telegram.org', 'telegram.org'];

/** Env var holding the optional project page URL (must be https). */
export const PROJECT_URL_ENV = 'SIDERALE_PROJECT_URL';

interface UrlLikeEnv {
  [key: string]: string | undefined;
}

/** Returns the configured project URL when it is a safe https URL, else null. */
export function projectUrl(env: UrlLikeEnv = process.env): string | null {
  const raw = env[PROJECT_URL_ENV];
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (!parsed.hostname) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function allowedHosts(env: UrlLikeEnv): Set<string> {
  const hosts = new Set(TELEGRAM_ALLOWED_HOSTS);
  const project = projectUrl(env);
  if (project) {
    try {
      hosts.add(new URL(project).host);
    } catch {
      /* projectUrl already validated */
    }
  }
  return hosts;
}

/** True only for https URLs on the strict host allowlist, without credentials. */
export function isAllowedExternalUrl(url: string, env: UrlLikeEnv = process.env): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed.length === 0 || trimmed.length > 2048) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username.length > 0 || parsed.password.length > 0) return false;
  if (!parsed.hostname) return false;
  // `URL.host` keeps a non-default port; the allowlist entries have none, so a
  // URL like https://telegram.org:8443/ is rejected as a different host.
  return allowedHosts(env).has(parsed.host);
}

/**
 * Redacts a URL before logging it as blocked: keeps scheme/host and the first
 * path segment, drops credentials, query string and fragment (which may carry
 * tokens or personal data).
 */
export function redactUrlForLog(url: unknown): string {
  if (typeof url !== 'string' || url.length === 0) return '[empty]';
  try {
    const parsed = new URL(url);
    const scheme = parsed.protocol.replace(/:$/, '') || 'unknown';
    const host = parsed.host || '[no-host]';
    const firstSegment = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
    const safeSegment = /^[\w.-]{1,32}$/.test(firstSegment) ? `/${firstSegment}` : '';
    return `${scheme}://${host}${safeSegment}${parsed.search || parsed.hash ? '/…' : ''}`;
  } catch {
    return '[invalid-url]';
  }
}
