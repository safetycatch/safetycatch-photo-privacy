// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// 0.8.2 (round 5, second revalidation, APP-F13): the update note and the
// frame check are tested by behaviour, with a stub document and stub windows.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isFramed, showFramedNotice } from '../src/app/frame-guard.ts';
import { ensureUpdateNote } from '../src/app/update-note.ts';

/** The few DOM features the note uses. */
class StubEl {
  id = '';
  className = '';
  type = '';
  textContent: string | null = '';
  readonly children: StubEl[] = [];
  readonly attrs = new Map<string, string>();
  readonly listeners = new Map<string, (() => void)[]>();
  readonly tagName: string;
  private readonly doc: StubDoc;
  constructor(tagName: string, doc: StubDoc) {
    this.tagName = tagName;
    this.doc = doc;
  }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  addEventListener(type: string, fn: () => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  append(...els: StubEl[]): void {
    this.children.push(...els);
    for (const el of els) this.doc.register(el);
  }
  prepend(...els: StubEl[]): void {
    this.children.unshift(...els);
    for (const el of els) this.doc.register(el);
  }
  click(): void {
    for (const fn of this.listeners.get('click') ?? []) fn();
  }
}
class StubDoc {
  private readonly byId = new Map<string, StubEl>();
  readonly main = new StubEl('main', this);
  constructor() {
    this.main.id = 'main';
    this.byId.set('main', this.main);
  }
  register(el: StubEl): void {
    if (el.id) this.byId.set(el.id, el);
    for (const child of el.children) this.register(child);
  }
  createElement(tag: string): StubEl {
    return new StubEl(tag, this);
  }
  getElementById(id: string): StubEl | null {
    return this.byId.get(id) ?? null;
  }
}

test('0.8.2: the update note is put at the top of the main area once, as a status with a button', () => {
  const doc = new StubDoc();
  let reloads = 0;
  const note = ensureUpdateNote(doc as unknown as Document, () => reloads++) as unknown as StubEl;
  assert.equal(doc.main.children[0], note);
  assert.equal(note.attrs.get('role'), 'status');
  assert.deepEqual(
    note.children.map((c) => [c.tagName, c.id]),
    [
      ['p', 'update-text'],
      ['button', 'update-now'],
    ],
  );
  assert.equal(note.children[1]!.type, 'button');
  // A second waiting worker does not add a second note.
  const again = ensureUpdateNote(doc as unknown as Document, () => reloads++);
  assert.equal(again as unknown, note);
  assert.equal(doc.main.children.length, 1);
  // Nothing reloads until the person presses the button, and then only once per press.
  assert.equal(reloads, 0);
  note.children[1]!.click();
  assert.equal(reloads, 1);
});

test('0.8.2: main.ts uses the tested note and frame check', () => {
  const src = readFileSync(new URL('../src/app/main.ts', import.meta.url), 'utf8');
  assert.match(src, /ensureUpdateNote\(document,/);
  assert.match(src, /if \(isFramed\(globalThis\)\) \{\s*showFramedNotice\(/);
  assert.doesNotMatch(src, /globalThis\.top !== globalThis\.self/);
});

test('0.8.2: inside a frame the app shows only the notice; as the top page it runs', () => {
  const top = {};
  assert.equal(isFramed({ top, self: top }), false);
  assert.equal(isFramed({ top: {}, self: {} }), true);
  const throwing = Object.defineProperty({ self: {} }, 'top', {
    get() {
      throw new Error('blocked');
    },
  }) as { top: unknown; self: unknown };
  assert.equal(isFramed(throwing), true);
  const main = { textContent: 'picker and buttons' as string | null };
  showFramedNotice(main, 'Open it in its own tab.');
  assert.equal(main.textContent, 'Open it in its own tab.');
  showFramedNotice(null, 'x'); // no main area: nothing to do, no error
});
