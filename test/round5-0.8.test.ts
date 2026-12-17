// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// 0.8.0 (round 5 review): APP-F1 (shared origin), F7 (Save/Share after a failed
// check), F12 (faces found automatically are always solid), F15 (blob URLs).

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { coverBoxes, redactImage, styleForBox } from '../src/lib/redact.ts';
import { expectedHash, toHex } from '../src/app/sw-logic.ts';
import { appText } from '../src/lib/messages.ts';
import { ResultUrlPool, saveShareState } from '../src/lib/result-actions.ts';

const read = (p: string): string => readFileSync(new URL(p, import.meta.url), 'utf8');
const noise = (n: number): Uint8Array => Uint8Array.from({ length: n }, (_, i) => (i * 97 + 13) & 255);

test('F12: a face found automatically is covered with a solid black box even when pixelate is chosen', () => {
  const boxes = coverBoxes([
    { x: 0, y: 0, width: 8, height: 8, auto: true },
    { x: 8, y: 0, width: 8, height: 8, auto: false },
  ]);
  assert.equal(boxes[0]?.solid, true);
  assert.equal(boxes[1]?.solid, false);
  assert.equal(styleForBox(boxes[0]!, 'pixelate'), 'fill');
  assert.equal(styleForBox(boxes[1]!, 'pixelate'), 'pixelate');
  assert.equal(styleForBox(boxes[1]!, 'fill'), 'fill');

  // Draw the face box the way renderClean does, with the person's choice "pixelate".
  const width = 8;
  const height = 8;
  const data = new Uint8ClampedArray(noise(width * height * 4));
  redactImage({ data, width, height }, [{ x: 0, y: 0, width, height }], styleForBox(boxes[0]!, 'pixelate'), noise);
  for (let i = 0; i < data.length; i += 4) {
    assert.deepEqual([data[i], data[i + 1], data[i + 2]], [0, 0, 0], `pixel ${i / 4} is not black`);
  }
});

test('F12: the editor and the renderer both use the shared rule', () => {
  assert.match(read('../src/app/editor.ts'), /return coverBoxes\(this\.boxes\)/);
  assert.match(read('../src/app/image-io.ts'), /styleForBox\(b, style\)/);
});

test('F1: a stored copy is served only while it has the hash recorded at build time', () => {
  const base = 'https://safetycatch.github.io/safetycatch-photo-privacy/sw.js';
  const root = 'https://safetycatch.github.io/safetycatch-photo-privacy/';
  const table = { 'app.js': 'aa'.repeat(32), 'index.html': 'bb'.repeat(32), 'vendor/c2pa/c2pa_bg.wasm': 'cc'.repeat(32) };
  assert.equal(expectedHash(`${root}app.js`, base, table), 'aa'.repeat(32));
  assert.equal(expectedHash(`${root}app.js?x=1`, base, table), 'aa'.repeat(32));
  assert.equal(expectedHash(root, base, table), 'bb'.repeat(32));
  assert.equal(expectedHash(`${root}vendor/c2pa/c2pa_bg.wasm`, base, table), 'cc'.repeat(32));
  assert.equal(expectedHash('https://safetycatch.github.io/safetycatch-scam-checker/app.js', base, table), null);
  assert.equal(expectedHash('https://other.example/safetycatch-photo-privacy/app.js', base, table), null);
  assert.equal(toHex(createHash('sha256').update('x').digest().buffer.slice(0, 32) as ArrayBuffer), createHash('sha256').update('x').digest('hex'));
});

test('F1: the service worker checks stored copies and the build records every file', () => {
  const sw = read('../src/app/sw.ts');
  assert.match(sw, /const hit = await verifiedHit\(cache, event\.request\.url, event\.request\)/);
  assert.match(sw, /verifiedHit\(cache, index, index\)/);
  assert.match(sw, /cache\.delete\(match/);
  assert.match(read('../scripts/build.ts'), /__AG_HASHES__: JSON\.stringify\(fileHashes\)/);
  // Every stored name starts with the app's own name (the website and the scam checker use theirs).
  assert.match(read('../src/app/sw-logic.ts'), /const CACHE_PREFIX = 'safetycatch-photo-';/);
  assert.match(read('../src/app/i18n.ts'), /const STORAGE_KEY = 'safetycatch-photo\./);
});

test('F7: a copy that failed the check is not offered like a clean one', () => {
  // Behaviour (0.8.1): the decision the card uses.
  assert.deepEqual(saveShareState(true, false), { primary: true, locked: false, needsConfirm: false });
  assert.deepEqual(saveShareState(false, false), { primary: false, locked: true, needsConfirm: true });
  assert.deepEqual(saveShareState(false, true), { primary: false, locked: false, needsConfirm: true });
  // The card applies that decision when it is built and when the box changes.
  const card = read('../src/app/photo-card.ts');
  assert.match(card, /const initial = saveShareState\(ok, false\);/);
  assert.match(card, /lock\(initial\.locked\);/);
  assert.match(card, /lock\(saveShareState\(ok, box\.checked\)\.locked\)/);
  assert.ok(appText.keepAnyway.length > 20);
  for (const code of ['es', 'fr', 'pt', 'id', 'hi', 'ur', 'ar']) assert.match(read(`../src/lib/i18n/${code}.ts`), /keepAnyway: '/, code);
});

test('F15: making the cleaned copy again frees the earlier copy, but keeps the original preview', () => {
  // Behaviour (0.8.1): a fake URL factory records what is made and released.
  let n = 0;
  const revoked: string[] = [];
  const pool = new ResultUrlPool(() => `blob:copy-${++n}`, (u) => revoked.push(u));
  const urls = ['blob:original-preview'];
  const blob = new Blob(['x']);
  assert.equal(pool.next(blob, urls), 'blob:copy-1');
  assert.deepEqual(urls, ['blob:original-preview', 'blob:copy-1']);
  assert.equal(pool.next(blob, urls), 'blob:copy-2');
  assert.equal(pool.next(blob, urls), 'blob:copy-3');
  assert.deepEqual(revoked, ['blob:copy-1', 'blob:copy-2']);
  assert.deepEqual(urls, ['blob:original-preview', 'blob:copy-3']);
  // Another card's list is untouched by this card's copies.
  const other = ['blob:other-preview'];
  pool.next(blob, other);
  assert.deepEqual(revoked, ['blob:copy-1', 'blob:copy-2']);
  // The card uses the pool for every cleaned copy.
  assert.match(read('../src/app/photo-card.ts'), /const url = resultUrls\.next\(file, urls\);/);
});
