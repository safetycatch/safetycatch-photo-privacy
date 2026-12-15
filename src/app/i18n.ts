// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// Interface language for the app: chosen from the saved choice or the
// browser's languages, applied by copying a catalog over the message objects.
// Catalogs other than English are separate chunks, loaded only when needed
// (they are core files, so the service worker keeps them for offline use).

import { appText, applyCatalog, englishCatalog, type PhotoCatalog } from '../lib/messages.ts';
import { dirOf, localeInfo, pickLocale } from '../lib/i18n/locales.ts';

const STORAGE_KEY = 'safetycatch-photo.lang';

const LOADERS: Readonly<Record<string, () => Promise<PhotoCatalog>>> = {
  en: () => Promise.resolve(englishCatalog()),
  es: () => import('../lib/i18n/es.ts').then((m) => m.es),
  fr: () => import('../lib/i18n/fr.ts').then((m) => m.fr),
  pt: () => import('../lib/i18n/pt.ts').then((m) => m.pt),
  ar: () => import('../lib/i18n/ar.ts').then((m) => m.ar),
  hi: () => import('../lib/i18n/hi.ts').then((m) => m.hi),
  ur: () => import('../lib/i18n/ur.ts').then((m) => m.ur),
  id: () => import('../lib/i18n/id.ts').then((m) => m.id),
};

/** The saved language choice, or null (storage can be blocked or cleared). */
function savedLocale(): string | null {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

/** Remember the person's choice. Only the two-letter language code is stored. */
export function saveLocale(code: string): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, code);
  } catch {
    /* Without storage the choice lasts until the page is closed. */
  }
}

/** The language to start in. */
export function startLocale(): string {
  return pickLocale(navigator.languages ?? [navigator.language], savedLocale());
}

/** Load and apply a language, and set the page's lang and direction. */
export async function useLocale(code: string): Promise<string> {
  const load = LOADERS[code] ?? LOADERS['en'];
  let applied = localeInfo(code) ? code : 'en';
  try {
    applyCatalog(await (load as () => Promise<PhotoCatalog>)());
  } catch {
    // A catalog chunk that cannot load (offline before it was cached) leaves English.
    applyCatalog(englishCatalog());
    applied = 'en';
  }
  document.documentElement.lang = applied;
  document.documentElement.dir = dirOf(applied);
  return applied;
}

/** Fill the fixed page text (marked with data-i18n / data-i18n-label) from the catalog. */
export function applyStaticText(root: ParentNode = document): void {
  const text = appText as Readonly<Record<string, string>>;
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const value = text[el.dataset['i18n'] ?? ''];
    if (value !== undefined) el.textContent = value;
  }
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-label]')) {
    const value = text[el.dataset['i18nLabel'] ?? ''];
    if (value !== undefined) el.setAttribute('aria-label', value);
  }
  const description = document.querySelector('meta[name="description"]');
  description?.setAttribute('content', appText.tagline);
}
