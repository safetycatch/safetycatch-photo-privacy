// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// Interface languages: the same eight as the SafetyCatch scam checker.

/** A language the app is available in. */
export interface LocaleInfo {
  /** BCP-47 primary language code. */
  code: string;
  /** The language's own name, shown in the picker. */
  name: string;
  dir: 'ltr' | 'rtl';
  /** False while the translation is a machine translation awaiting native review. */
  reviewed: boolean;
}

/** Interface languages, in picker order. */
export const LOCALES: readonly LocaleInfo[] = Object.freeze([
  { code: 'en', name: 'English', dir: 'ltr', reviewed: true },
  { code: 'es', name: 'Español', dir: 'ltr', reviewed: false },
  { code: 'fr', name: 'Français', dir: 'ltr', reviewed: false },
  { code: 'pt', name: 'Português', dir: 'ltr', reviewed: false },
  { code: 'ar', name: 'العربية', dir: 'rtl', reviewed: false },
  { code: 'hi', name: 'हिन्दी', dir: 'ltr', reviewed: false },
  { code: 'ur', name: 'اردو', dir: 'rtl', reviewed: false },
  { code: 'id', name: 'Bahasa Indonesia', dir: 'ltr', reviewed: false },
] as const);

const DEFAULT_LOCALE = 'en';

/** Details of a supported locale code, or undefined. */
export function localeInfo(code: string): LocaleInfo | undefined {
  return LOCALES.find((l) => l.code === code);
}

/** Text direction for a locale code (`ltr` for unknown codes). */
export function dirOf(code: string): 'ltr' | 'rtl' {
  return localeInfo(code)?.dir ?? 'ltr';
}

/** Map a BCP-47 tag to a supported locale code (`pt-BR` to `pt`, `ur_PK` to `ur`), or undefined. */
export function matchLocale(tag: unknown): string | undefined {
  if (typeof tag !== 'string') return undefined;
  const primary = tag.trim().toLowerCase().replace(/_/g, '-').split('-')[0] ?? '';
  return localeInfo(primary)?.code;
}

/**
 * Choose the interface language: the person's saved choice if it is still
 * supported, otherwise the first browser language we have, otherwise English.
 */
export function pickLocale(browserLanguages: readonly unknown[], saved?: string | null): string {
  const stored = matchLocale(saved ?? undefined);
  if (stored) return stored;
  for (const tag of browserLanguages) {
    const match = matchLocale(tag);
    if (match) return match;
  }
  return DEFAULT_LOCALE;
}
