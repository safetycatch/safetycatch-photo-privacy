// 0.7.0 (fourth review): no take-over of an open page by a new version, install step bypasses the HTTP cache,
// tap buttons to move and resize boxes, translated failure and size-limit messages, no English parser text in a
// translated finding, data values isolated in right-to-left pages, final PNG HDR chunk names, stronger edges on
// quiet controls, 24 px checkboxes.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, describe, it } from 'node:test';
import { ar } from '../src/lib/i18n/ar.ts';
import { es } from '../src/lib/i18n/es.ts';
import { fr } from '../src/lib/i18n/fr.ts';
import { hi } from '../src/lib/i18n/hi.ts';
import { id } from '../src/lib/i18n/id.ts';
import { pt } from '../src/lib/i18n/pt.ts';
import { ur } from '../src/lib/i18n/ur.ts';
import { inspect } from '../src/lib/inspect.ts';
import { applyCatalog, englishCatalog } from '../src/lib/messages.ts';
import { strip } from '../src/lib/strip.ts';
import { freshRequests } from '../src/app/sw-logic.ts';
import { buildPng, chunk } from './helpers/png.ts';

const read = (p: string): string => readFileSync(new URL(p, import.meta.url), 'utf8');
const EN = englishCatalog();
const ALL = { en: EN, es, fr, pt, ar, hi, ur, id };

describe('updates', () => {
  it('the install step asks the server for every file', () => {
    const requests = freshRequests(['https://example.test/app.js', 'https://example.test/index.html']);
    assert.deepEqual(requests.map((r) => r.cache), ['reload', 'reload']);
    assert.match(read('../src/app/sw.ts'), /cache\.addAll\(freshRequests\(__AG_CORE__\)\)/);
  });

  it('a new version waits: skipWaiting only when the person taps "Reload now"', () => {
    const sw = read('../src/app/sw.ts');
    const install = sw.slice(sw.indexOf("addEventListener('install'"), sw.indexOf("addEventListener('message'"));
    assert.doesNotMatch(install, /self\.skipWaiting\(/);
    assert.match(sw, /data\?\.type === 'skip-waiting'\) void self\.skipWaiting\(\)/);
    const main = read('../src/app/main.ts');
    assert.match(main, /postMessage\(\{ type: 'skip-waiting' \}\)/);
    assert.match(main, /controllerchange/);
  });
});

describe('boxes without dragging (WCAG 2.2 SC 2.5.7)', () => {
  it('six tap buttons move and resize the chosen box', () => {
    const editor = read('../src/app/editor.ts');
    for (const key of ['boxMoveLeft', 'boxMoveRight', 'boxMoveUp', 'boxMoveDown', 'boxGrow', 'boxShrink']) assert.match(editor, new RegExp(`appText\\.${key}`), key);
    assert.match(editor, /role: 'group', 'aria-label': appText\.boxAdjustLabel/);
    const css = read('../src/app/styles.css');
    assert.match(css, /\.toolbar\.nudge \.nudge-button \{\s*min-width: 48px;\s*min-height: 48px;/);
  });
});

describe('messages', () => {
  it('every language has the new strings, with the size placeholder', () => {
    for (const [lang, c] of Object.entries(ALL)) {
      assert.match(c.appText.tooLarge, /\{size\}/, lang);
      for (const k of ['saveFailed', 'technicalDetails', 'updateReady', 'updateNow', 'boxAdjustLabel'] as const) assert.ok(c.appText[k].length > 3, `${lang} ${k}`);
      for (const k of ['extendedXmp', 'exifPartial', 'xmpPartial', 'partUnreadable'] as const) assert.ok(c.words[k].length > 3, `${lang} ${k}`);
      if (lang !== 'en') assert.notEqual(c.words.partUnreadable, EN.words.partUnreadable, lang);
    }
  });

  it('a file over the limit says so instead of "Could not open this file."', () => {
    const card = read('../src/app/photo-card.ts');
    assert.match(card, /fmt\(appText\.tooLarge, \{ size: formatBytes\(MAX_FILE_BYTES\) \}\)/);
  });

  it('a failed clean copy shows translated text in an alert, the raw message only under "Technical details"', () => {
    const card = read('../src/app/photo-card.ts');
    assert.match(card, /class: 'error-box', role: 'alert'/);
    assert.match(card, /announce\(appText\.saveFailed\)/);
    assert.doesNotMatch(card, /text: e instanceof Error && e\.message \? e\.message/);
    assert.equal((card.match(/showFailure\(result, e\)/g) ?? []).length, 2);
  });

  describe('a damaged file in Arabic', () => {
    after(() => applyCatalog(EN));
    it('shows the translated problem, and keeps the parser text as a technical value', async () => {
      applyCatalog(ar);
      const report = await inspect(buildPng({ noIend: true }));
      const damaged = report.findings.find((f) => f.id === 'damaged');
      assert.ok(damaged, JSON.stringify(report.findings.map((f) => f.id)));
      const shown = damaged.values.filter((v) => v.technical !== true);
      assert.deepEqual(shown.map((v) => v.value), [ar.words.partUnreadable]);
      assert.ok(damaged.values.some((v) => v.technical === true));
    });
  });
});

describe('right-to-left pages', () => {
  it('values and file lines are isolated with bdi', () => {
    const card = read('../src/app/photo-card.ts');
    assert.match(card, /h\('dd', \{\}, iso\(v\.value\)\)/);
    assert.match(card, /h\('bdi', \{ dir: \/\\p\{L\}\/u\.test\(text\) \? 'auto' : 'ltr', text \}\)/);
    assert.equal((card.match(/\.\.\.isoJoin\(/g) ?? []).length, 3);
    assert.match(card, /`\$\{videoText\.kinds\.location\}: `, iso\(where\)/);
  });
});

describe('PNG HDR chunks (PNG Third Edition names)', () => {
  it('mDCV and cLLI are image chunks: no "other metadata", kept by the clean', async () => {
    const png = buildPng({ before: [chunk('cICP', new Uint8Array([9, 16, 0, 1])), chunk('mDCV', new Uint8Array(24)), chunk('cLLI', new Uint8Array(8))] });
    const report = await inspect(png);
    assert.equal(report.findings.find((f) => f.id === 'other-metadata'), undefined, JSON.stringify(report.findings.map((f) => f.id)));
    assert.deepEqual(strip(png).bytes, png);
  });
});

describe('controls', () => {
  it('quiet controls use the 3:1 border, checkboxes are 24 px', () => {
    const css = read('../src/app/styles.css');
    assert.match(css, /\.button\.subtle \{\s*border-color: var\(--border-strong\);/);
    assert.match(css, /\.icon-button \{[^}]*border: 2px solid var\(--border-strong\);/);
    assert.match(css, /\.chip \{[^}]*border: 2px solid var\(--border-strong\);/);
    assert.match(css, /\.dropzone \{[^}]*border: 2px dashed var\(--border-strong\);/);
    assert.match(css, /\.check input,\s*\.radio input \{\s*width: 24px;\s*height: 24px;/);
  });
});
