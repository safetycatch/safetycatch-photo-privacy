// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// Reads the app's colour names (styles.css :root) and resolves them through the
// shared tokens copy (src/app/safetycatch-tokens.css) for the light and the dark
// scheme, so the contrast tests check the colours the page really shows.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'app');
export const css = readFileSync(path.join(APP, 'styles.css'), 'utf8');
export const tokensCss = readFileSync(path.join(APP, 'safetycatch-tokens.css'), 'utf8');

const DARK_RE = /@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]*)\}/;

function decls(block: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) out.set(m[1] as string, (m[2] as string).trim());
  return out;
}

function scheme(dark: boolean): Map<string, string> {
  const shared = decls(/:root\s*\{([^}]*)\}/.exec(tokensCss)?.[1] ?? '');
  if (dark) for (const [k, v] of decls(DARK_RE.exec(tokensCss)?.[1] ?? '')) shared.set(k, v);
  const app = decls(/:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? '');
  if (dark) for (const [k, v] of decls(DARK_RE.exec(css)?.[1] ?? '')) app.set(k, v);
  const out = new Map<string, string>();
  for (const [name, value] of app) {
    const ref = /^var\(--([a-z0-9-]+)\)$/.exec(value);
    const resolved = ref ? shared.get(ref[1] as string) : value;
    if (resolved && /^#[0-9a-fA-F]{6}$/.test(resolved)) out.set(name, resolved.toLowerCase());
  }
  return out;
}

/** App colour name (without "--") to hex, light scheme. */
export const light = scheme(false);
/** App colour name (without "--") to hex, dark scheme. */
export const dark = scheme(true);
