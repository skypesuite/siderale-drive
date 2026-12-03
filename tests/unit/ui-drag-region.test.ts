// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Window drag-region regression tests.
 *
 * The frameless window may only be dragged from the titlebar or the dedicated
 * 40px top strip. A full-surface drag region previously swallowed clicks on
 * overlays portaled to <body> (the Login credentials modal). These tests parse
 * the real CSS and component sources so the invariant cannot regress silently.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const CSS_FILES = [
  'src/renderer/styles/theme.css',
  'src/renderer/styles/shell.css',
  'src/renderer/styles/components.css',
  'src/renderer/styles/pages.css',
];

interface CssRule {
  selector: string;
  body: string;
  source: string;
}

function projectFile(relative: string): string {
  let dir = process.cwd();
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = path.join(dir, relative);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`Cannot locate ${relative} from ${process.cwd()}`);
}

function read(relative: string): string {
  return fs.readFileSync(projectFile(relative), 'utf8');
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Minimal CSS rule extractor: resolves grouped selectors and @media wrappers. */
function parseRules(source: string, css: string): CssRule[] {
  const rules: CssRule[] = [];
  const pattern = /([^{}]+)\{([^{}]*)\}/g;
  const text = stripComments(css);
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const rawSelector = match[1] ?? '';
    const body = match[2] ?? '';
    const selectorLines = rawSelector
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('@'));
    const selectorText = selectorLines.join(' ');
    if (!selectorText) continue;
    for (const selector of selectorText.split(',').map((part) => part.trim()).filter(Boolean)) {
      rules.push({ selector, body, source });
    }
  }
  return rules;
}

const allRules: CssRule[] = CSS_FILES.flatMap((file) => parseRules(file, read(file)));

function rulesFor(selector: string): CssRule[] {
  return allRules.filter((rule) => rule.selector === selector);
}

function appRegion(rule: CssRule): string | null {
  const match = rule.body.match(/(?:^|;)\s*-webkit-app-region\s*:\s*([^;]+)/);
  return match?.[1] ? match[1].trim() : null;
}

test('only the titlebar and the dedicated drag strip are draggable', () => {
  const draggable = allRules.filter((rule) => appRegion(rule) === 'drag');
  assert.ok(draggable.length >= 2, 'expected the titlebar and drag strip to be draggable');
  const allowed = new Set(['.titlebar', '.drag-strip']);
  for (const rule of draggable) {
    assert.ok(
      allowed.has(rule.selector),
      `unexpected window drag region on "${rule.selector}" (${rule.source}); only .titlebar and .drag-strip may drag`,
    );
  }
});

test('the fallback 40px drag strip exists and is draggable', () => {
  const strip = rulesFor('.drag-strip');
  assert.ok(strip.length > 0, '.drag-strip is missing');
  assert.ok(strip.some((rule) => appRegion(rule) === 'drag'), '.drag-strip must enable window dragging');
  assert.ok(
    strip.some((rule) => /height:\s*40px/.test(rule.body)),
    '.drag-strip must be a 40px top strip',
  );
});

test('login and page containers are never draggable', () => {
  const pageContainers = [
    '.login',
    '.login__visual',
    '.login__auth',
    '.app',
    '.app__body',
    '.page',
    '.page__scroll',
    '.sidebar',
    '.statusbar',
    '.boot-screen',
    '.fatal-screen',
  ];
  for (const selector of pageContainers) {
    const rules = rulesFor(selector);
    assert.ok(rules.length > 0, `expected CSS rules for ${selector}`);
    for (const rule of rules) {
      assert.notEqual(appRegion(rule), 'drag', `${selector} must not be a window drag region`);
    }
  }
  const login = rulesFor('.login');
  assert.ok(
    login.some((rule) => appRegion(rule) === 'no-drag'),
    '.login must be explicitly no-drag',
  );
});

test('every overlay surface is explicitly no-drag', () => {
  const overlays = [
    '.modal-backdrop',
    '.modal',
    '.toasts',
    '.toast',
    '.onboarding',
    '.onboarding__backdrop',
    '.detail-panel',
    '.skip-link',
    '.select-wrap',
    '.segmented',
    '.filter-chips',
  ];
  for (const selector of overlays) {
    const rules = rulesFor(selector);
    assert.ok(rules.length > 0, `expected CSS rules for ${selector}`);
    assert.ok(
      rules.some((rule) => appRegion(rule) === 'no-drag'),
      `${selector} must be explicitly no-drag so clicks reach it`,
    );
  }
});

test('interactive controls are excluded from drag regions', () => {
  const interactive = allRules.filter(
    (rule) =>
      /^(button|input|select|textarea|a|label|\[role=)/.test(rule.selector) &&
      appRegion(rule) === 'no-drag',
  );
  assert.ok(interactive.length > 0, 'interactive controls must be declared no-drag');
  assert.ok(
    interactive.some((rule) => rule.selector === 'button'),
    'button controls must be no-drag',
  );
});

test('no modal/toast/onboarding rule is ever draggable', () => {
  const families = ['.modal', '.toasts', '.toast', '.onboarding'];
  for (const rule of allRules) {
    if (!families.some((family) => rule.selector.startsWith(family))) continue;
    assert.notEqual(
      appRegion(rule),
      'drag',
      `${rule.selector} (${rule.source}) must not be a drag region`,
    );
  }
});

test('frameless screens render the drag strip and the titlebar has no interactive children', () => {
  const login = read('src/renderer/pages/Login.tsx');
  assert.match(login, /className="drag-strip"/, 'Login must render the 40px drag strip');
  assert.doesNotMatch(login, /login__visual[sS]{0,80}-webkit-app-region/, 'Login must not set inline drag');

  const app = read('src/renderer/App.tsx');
  assert.ok(
    (app.match(/className="drag-strip"/g) ?? []).length >= 2,
    'Boot and fatal screens must render the drag strip',
  );

  const boundary = read('src/renderer/components/ErrorBoundary.tsx');
  assert.match(boundary, /className="drag-strip"/, 'ErrorBoundary fallback must render the drag strip');

  const titlebar = read('src/renderer/components/Titlebar.tsx');
  assert.doesNotMatch(
    titlebar,
    /<(button|input|select|textarea|a)\b/,
    'Titlebar drag region must not contain interactive elements',
  );

  for (const file of ['src/renderer/pages/Login.tsx', 'src/renderer/App.tsx', 'src/renderer/components/ErrorBoundary.tsx']) {
    assert.doesNotMatch(read(file), /WebkitAppRegion|app-region/, `${file} must not set inline drag regions`);
  }
});
