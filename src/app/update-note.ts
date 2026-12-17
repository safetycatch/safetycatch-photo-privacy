// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// The "a new version is ready" note. A new version is never forced on the page
// (the person may be halfway through a photo): the note offers "Reload now".
// Kept apart from main.ts so it can be tested with a stub document.

/**
 * Show the note at the top of the main area, or return the one already shown.
 * Its text is filled in by the caller (it follows the chosen language).
 * `onReload` runs when the person presses the button.
 */
export function ensureUpdateNote(doc: Document, onReload: () => void): HTMLElement {
  const existing = doc.getElementById('update-note');
  if (existing) return existing;
  const note = doc.createElement('div');
  note.id = 'update-note';
  note.className = 'update-note';
  note.setAttribute('role', 'status');
  const text = doc.createElement('p');
  text.id = 'update-text';
  const button = doc.createElement('button');
  button.type = 'button';
  button.id = 'update-now';
  button.className = 'button';
  button.addEventListener('click', () => onReload());
  note.append(text, button);
  doc.getElementById('main')?.prepend(note);
  return note;
}
