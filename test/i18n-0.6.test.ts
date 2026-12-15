import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ar } from '../src/lib/i18n/ar.ts';
import { es } from '../src/lib/i18n/es.ts';
import { fr } from '../src/lib/i18n/fr.ts';
import { hi } from '../src/lib/i18n/hi.ts';
import { id } from '../src/lib/i18n/id.ts';
import { dirOf, LOCALES, localeInfo, matchLocale, pickLocale } from '../src/lib/i18n/locales.ts';
import { pt } from '../src/lib/i18n/pt.ts';
import { ur } from '../src/lib/i18n/ur.ts';
import { appText, applyCatalog, englishCatalog, nothingFoundNote, type PhotoCatalog, riskSummaries } from '../src/lib/messages.ts';
import { verify } from '../src/lib/verify.ts';

// 0.6.0: the app in the scam checker's eight languages. English is the source;
// the other seven are machine translations awaiting native review.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATALOGS: Readonly<Record<string, PhotoCatalog>> = { es, fr, pt, ar, hi, ur, id };
const EN = englishCatalog();

/** Every leaf string of a catalog, keyed by its dotted path. */
function leaves(obj: unknown, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out.set(key, v);
    else for (const [kk, vv] of leaves(v, key)) out.set(kk, vv);
  }
  return out;
}
const placeholders = (s: string): string => [...new Set([...s.matchAll(/\{([a-zA-Z]+)\}/g)].map((m) => m[1]))].sort().join(',');

const EN_LEAVES = leaves(EN);
// Technical names, units and placeholders-only strings that stay the same in many languages.
const MAY_EQUAL = /^(?:[A-Z0-9/ ()-]+|Content Credentials|\{value\}.*|ID|Software|Photo \{index\}|Video \{index\}|Version \{version\}|Contact|Texte?|Photoshop.*|Profil|Total)$/;

describe('photo app languages', () => {
  after(() => applyCatalog(EN));

  it('offers the same eight languages as the scam checker', () => {
    assert.deepEqual(LOCALES.map((l) => l.code), ['en', 'es', 'fr', 'pt', 'ar', 'hi', 'ur', 'id']);
    assert.deepEqual(Object.keys(CATALOGS).sort(), LOCALES.map((l) => l.code).filter((c) => c !== 'en').sort());
  });

  for (const [code, catalog] of Object.entries(CATALOGS)) {
    it(`${code}: has every key and nothing else, no empty strings, same placeholders`, () => {
      const got = leaves(catalog);
      assert.deepEqual([...got.keys()].sort(), [...EN_LEAVES.keys()].sort());
      for (const [key, value] of got) {
        assert.ok(value.trim().length > 0, `${code} ${key} is empty`);
        assert.equal(placeholders(value), placeholders(EN_LEAVES.get(key)!), `${code} ${key} placeholders`);
        assert.ok(!/[‪-‮⁦-⁩‎‏]/.test(value), `${code} ${key} contains a direction control character`);
      }
    });

    it(`${code}: is really translated`, () => {
      const same = [...leaves(catalog)].filter(([k, v]) => v === EN_LEAVES.get(k) && !MAY_EQUAL.test(v)).map(([k]) => k);
      assert.ok(same.length <= 3, `${code}: ${same.length} strings equal English: ${same.join(', ')}`);
      const script = { ar: /\p{Script=Arabic}/u, ur: /\p{Script=Arabic}/u, hi: /\p{Script=Devanagari}/u }[code];
      if (script) {
        const all = [...leaves(catalog).values()];
        const inScript = all.filter((v) => script.test(v)).length;
        assert.ok(inScript / all.length > 0.8, `${code}: only ${inScript} of ${all.length} strings use the language's script`);
      }
    });

    it(`${code}: keeps the product name and carries the machine-translation notice`, () => {
      for (const [key, value] of EN_LEAVES) {
        if (value.includes('SafetyCatch')) assert.ok(leaves(catalog).get(key)!.includes('SafetyCatch'), `${code} ${key}`);
      }
      const source = readFileSync(path.join(ROOT, 'src', 'lib', 'i18n', `${code}.ts`), 'utf8');
      assert.match(source, /MACHINE TRANSLATION: needs review by a native speaker/);
      assert.equal(localeInfo(code)?.reviewed, false);
    });
  }

  it('the product name is never part of a translation', () => {
    assert.equal('title' in EN.appText, false);
  });

  it('picks the saved choice, then the browser languages, then English', () => {
    assert.equal(pickLocale(['ur-PK', 'en-GB']), 'ur');
    assert.equal(pickLocale(['de-DE', 'pt-BR']), 'pt');
    assert.equal(pickLocale(['de-DE']), 'en');
    assert.equal(pickLocale(['ar'], 'fr'), 'fr');
    assert.equal(pickLocale(['ar'], 'xx'), 'ar');
    assert.equal(matchLocale('id_ID'), 'id');
    assert.equal(matchLocale(42), undefined);
  });

  it('Arabic and Urdu are right-to-left, everything else left-to-right', () => {
    for (const l of LOCALES) assert.equal(dirOf(l.code), l.code === 'ar' || l.code === 'ur' ? 'rtl' : 'ltr');
    assert.equal(dirOf('xx'), 'ltr');
  });

  it('applying a catalog changes app, library and note text, and English comes back', async () => {
    applyCatalog(es);
    assert.equal(appText.pickButton, es.appText.pickButton);
    assert.equal(appText.title, 'SafetyCatch Photo');
    assert.equal(riskSummaries.safe, es.riskSummaries.safe);
    assert.equal(nothingFoundNote, es.notes.nothingFound);
    const result = verify(new TextEncoder().encode('not a photo at all'));
    assert.equal(result.problems[0]?.message, es.verifyText.unsupported);
    applyCatalog(EN);
    assert.equal(appText.pickButton, 'Choose photos');
    assert.equal(nothingFoundNote, EN.notes.nothingFound);
    assert.equal(verify(new TextEncoder().encode('not a photo at all')).problems[0]?.message, EN.verifyText.unsupported);
  });

  it('applying a catalog does not change the English source copy', () => {
    applyCatalog(ar);
    assert.equal(englishCatalog().appText.tagline, 'See what your photos reveal. Clean them before you share.');
    applyCatalog(EN);
  });
});

describe('no visible English left in the app code', () => {
  const appDir = path.join(ROOT, 'src', 'app');
  const views = readdirSync(appDir).filter((f) => f.endsWith('.ts') && f !== 'sw.ts' && f !== 'sw-logic.ts');

  it('view code sets text only from the catalog', () => {
    // text: '...', textContent = '...', aria-label/title/alt/placeholder: '...' with two or more letters.
    const literal = /(?:\btext:\s*|textContent\s*=\s*|'aria-label':\s*|\b(?:title|alt|placeholder):\s*)(['"`])[^'"`]*[A-Za-z]{2,}[^'"`]*\1/;
    for (const f of views) {
      const lines = readFileSync(path.join(appDir, f), 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (/^\s*\/\//.test(line)) return;
        // Interpolations in template strings come from the catalog; only the literal parts count.
        assert.doesNotMatch(line.replace(/\$\{[^}]*\}/g, ''), literal, `${f}:${i + 1} sets English text directly`);
      });
    }
  });

  it('every text in index.html comes from the catalog and can be re-translated', () => {
    const html = readFileSync(path.join(appDir, 'index.html'), 'utf8');
    const body = html.slice(html.indexOf('<body>'), html.indexOf('</body>'));
    const textNodes = [...body.matchAll(/>([^<>]+)</g)].map((m) => m[1]!.trim()).filter((t) => t && t !== '·');
    for (const t of textNodes) assert.match(t, /^\{\{appText\.[a-zA-Z0-9]+\}\}$/, `literal text in index.html: ${t}`);
    // Each visible placeholder (outside <noscript> and the brand) carries a data-i18n marker.
    for (const m of body.matchAll(/<([a-z0-9]+)([^>]*)>\{\{appText\.([a-zA-Z0-9]+)\}\}</g)) {
      const [, tag, attrs, key] = m;
      if (key === 'title' || key === 'noscript') continue;
      assert.match(attrs!, new RegExp(`data-i18n="${key}"`), `<${tag}> with ${key} has no data-i18n marker`);
    }
    for (const m of body.matchAll(/aria-label="\{\{appText\.([a-zA-Z0-9]+)\}\}"([^>]*)/g)) {
      assert.match(m[2]!, new RegExp(`data-i18n-label="${m[1]}"`), `aria-label ${m[1]} has no data-i18n-label marker`);
    }
  });
});

describe('photo app colour pairs (WCAG)', () => {
  const css = readFileSync(path.join(ROOT, 'src', 'app', 'styles.css'), 'utf8');
  const tokens = (block: string): Map<string, string> => new Map([...block.matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1]!, m[2]!]));
  const light = tokens(/:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? '');
  const dark = new Map([...light, ...tokens(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? '')]);
  const lum = (hex: string): number => {
    const v = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]!;
  };
  const contrast = (a: string, b: string): number => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x! + 0.05) / (y! + 0.05);
  };

  for (const [name, theme] of [['light', light], ['dark', dark]] as const) {
    it(`${name}: text 4.5:1, control borders and focus 3:1`, () => {
      const t = (k: string): string => theme.get(k) ?? assert.fail(`${name}: no --${k}`);
      for (const [fg, bg, min] of [
        ['text', 'bg', 4.5],
        ['text', 'surface', 4.5],
        ['muted', 'bg', 4.5],
        ['muted', 'surface', 4.5],
        ['brand', 'bg', 4.5],
        ['brand-text', 'brand', 4.5],
        ['text', 'ok-bg', 4.5],
        ['text', 'fail-bg', 4.5],
        ['border-strong', 'bg', 3],
        ['border-strong', 'surface', 3],
        ['focus', 'bg', 3],
      ] as const) {
        const c = contrast(t(fg), t(bg));
        assert.ok(c >= min, `${name}: --${fg} on --${bg} is ${c.toFixed(2)}:1, needs ${min}`);
      }
    });
  }

  it('white badge text is readable on every severity colour', () => {
    for (const level of ['safe', 'low', 'medium', 'high', 'critical']) {
      const c = contrast('#ffffff', light.get(`sev-${level}`)!);
      assert.ok(c >= 4.5, `badge ${level}: ${c.toFixed(2)}:1`);
    }
  });

  it('the language picker has a visible border and a 44 px target', () => {
    assert.match(css, /\.lang select \{[^}]*min-height: 44px;[^}]*border: 2px solid var\(--border-strong\);/);
  });
});
