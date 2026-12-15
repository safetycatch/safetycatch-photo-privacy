// SafetyCatch Photo PWA entry point.

import { appText, fmt } from '../lib/messages.ts';
import { VERSION } from '../version.ts';
import { localeInfo, LOCALES } from '../lib/i18n/locales.ts';
import { announce } from './dom.ts';
import { applyStaticText, saveLocale, startLocale, useLocale } from './i18n.ts';
import { createPhotoCard } from './photo-card.ts';

let counter = 0;
let offlineReady = false;
let waitingWorker: ServiceWorker | null = null;
let reloading = false;

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
}

async function addFiles(files: Iterable<File>): Promise<void> {
  const list = byId<HTMLElement>('photos');
  let first: HTMLElement | null = null;
  for (const file of files) {
    counter++;
    announce(fmt(appText.readingFile, { name: file.name }));
    const card = await createPhotoCard(file, {
      index: counter,
      onRemove: (c) => {
        c.remove();
        byId<HTMLButtonElement>('pick-button').focus();
      },
    });
    list.append(card);
    first ??= card;
  }
  if (first) {
    const heading = first.querySelector<HTMLElement>('h2');
    heading?.focus();
  }
}

function setUpPicker(): void {
  const input = byId<HTMLInputElement>('file-input');
  const button = byId<HTMLButtonElement>('pick-button');
  const zone = byId<HTMLElement>('dropzone');
  button.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const files = input.files ? [...input.files] : [];
    input.value = '';
    void addFiles(files);
  });
  const stop = (e: DragEvent): void => {
    e.preventDefault();
    e.stopPropagation();
  };
  zone.addEventListener('dragenter', (e) => {
    stop(e);
    zone.classList.add('dragging');
  });
  zone.addEventListener('dragover', (e) => {
    stop(e);
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  zone.addEventListener('dragleave', (e) => {
    stop(e);
    zone.classList.remove('dragging');
  });
  zone.addEventListener('drop', (e) => {
    stop(e);
    zone.classList.remove('dragging');
    const files = e.dataTransfer ? [...e.dataTransfer.files] : [];
    void addFiles(files);
  });
  // Dropping anywhere else must not navigate away from the app.
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());
}

/**
 * A new version is installed and waiting. It is not forced on the page (the
 * person may be halfway through a photo): a note offers "Reload now".
 */
function showUpdateNote(waiting: ServiceWorker): void {
  waitingWorker = waiting;
  let note = document.getElementById('update-note');
  if (!note) {
    note = document.createElement('div');
    note.id = 'update-note';
    note.className = 'update-note';
    note.setAttribute('role', 'status');
    const text = document.createElement('p');
    text.id = 'update-text';
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'update-now';
    button.className = 'button';
    button.addEventListener('click', () => {
      reloading = true;
      waitingWorker?.postMessage({ type: 'skip-waiting' });
    });
    note.append(text, button);
    document.getElementById('main')?.prepend(note);
  }
  refreshText();
}

function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) location.reload();
  });
  navigator.serviceWorker
    .register('./sw.js', { scope: './' })
    .then((registration) => {
      const check = (): void => {
        if (registration.waiting && navigator.serviceWorker.controller) showUpdateNote(registration.waiting);
      };
      check();
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        installing?.addEventListener('statechange', () => {
          if (installing.state === 'installed') check();
        });
      });
      return navigator.serviceWorker.ready;
    })
    .then(() => {
      offlineReady = true;
      refreshText();
    })
    .catch(() => {
      /* The app still works online without a service worker. */
    });
}

/** Text that the page sets itself (not marked with data-i18n). */
function refreshText(): void {
  const version = document.getElementById('version');
  if (version) version.textContent = fmt(appText.versionLabel, { version: VERSION });
  const offline = document.getElementById('offline-status');
  if (offline) offline.textContent = offlineReady ? appText.offlineReady : '';
  const updateText = document.getElementById('update-text');
  if (updateText) updateText.textContent = appText.updateReady;
  const updateNow = document.getElementById('update-now');
  if (updateNow) updateNow.textContent = appText.updateNow;
}

/** Show the machine-translation notice for languages not yet checked by a native speaker. */
function showLanguageNote(code: string): void {
  const note = document.getElementById('lang-note');
  if (note) note.hidden = localeInfo(code)?.reviewed !== false;
}

function setUpLanguagePicker(current: string): void {
  const select = byId<HTMLSelectElement>('lang-select');
  for (const l of LOCALES) {
    const option = document.createElement('option');
    option.value = l.code;
    option.lang = l.code;
    option.dir = l.dir;
    option.textContent = l.name;
    option.selected = l.code === current;
    select.append(option);
  }
  select.addEventListener('change', () => {
    const code = select.value;
    saveLocale(code);
    // Photos already on screen keep the language they were checked in; new
    // ones, and the page around them, use the new language.
    void useLocale(code).then((applied) => {
      applyStaticText();
      refreshText();
      showLanguageNote(applied);
    });
  });
  showLanguageNote(current);
}

async function boot(): Promise<void> {
  const lang = await useLocale(startLocale());
  applyStaticText();
  // Never run inside a frame of another page: that page could cover the screen
  // and trick someone into picking or sharing a photo. Hosts that support
  // headers also send frame-ancestors 'none'; this check covers hosts that
  // cannot (GitHub Pages).
  if (globalThis.top !== globalThis.self) {
    const main = document.getElementById('main');
    if (main) main.textContent = appText.framed;
    return;
  }
  refreshText();
  setUpLanguagePicker(lang);
  setUpPicker();
  registerServiceWorker();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => void boot());
else void boot();
