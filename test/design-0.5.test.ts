import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

// 0.5.0 design fixes (third audit design review): severity edges visible in dark mode, the suite's focus colour, and
// logical properties ready for right-to-left languages. Contrast is WCAG relative luminance.

const css = readFileSync(new URL('../src/app/styles.css', import.meta.url), 'utf8');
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

describe('photo app design tokens', () => {
  for (const [name, theme] of [['light', light], ['dark', dark]] as const) {
    it(`${name}: severity edges and the focus ring reach 3:1 on the card surface`, () => {
      for (const level of ['low', 'medium', 'high', 'critical']) {
        const c = theme.get(`sev-${level}-line`)!;
        assert.ok(contrast(c, theme.get('surface')!) >= 3, `${name} ${level}: ${c}`);
      }
      assert.ok(contrast(theme.get('focus')!, theme.get('bg')!) >= 3, `${name} focus`);
      assert.ok(contrast(theme.get('focus')!, theme.get('surface')!) >= 3, `${name} focus on surface`);
    });
  }

  it('findings and the skip link use logical properties', () => {
    assert.doesNotMatch(css, /border-left|(?:^|\s)left:\s/m);
    assert.match(css, /\.finding\.sev-critical \{ border-inline-start-color: var\(--sev-critical-line\); \}/);
  });
});
