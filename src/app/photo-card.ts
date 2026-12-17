// One card per photo: what it reveals, Content Credentials, actions, and the
// cleaned result. All text comes from the message catalog.

import { signerDisplayName } from '../lib/c2pa.ts';
import { validateWithWasm, type C2paValidation } from '../lib/c2pa-validation.ts';
import { EXTENSIONS, MIME_TYPES, convertedOnPick } from '../lib/format.ts';
import { inspect } from '../lib/inspect.ts';
import { ResultUrlPool, saveShareState } from '../lib/result-actions.ts';
import { appText, c2paText, fmt, nothingFoundNote, riskSummaries, severityLabels, verifyText, videoText, visibleContentNote } from '../lib/messages.ts';
import { UnsupportedFormatError, strip } from '../lib/strip.ts';
import { describeEmbedded, formatBytes } from '../lib/text.ts';
import type { EmbeddedImage, Finding, ImageFormat, InspectReport, Severity, StripResult } from '../lib/types.ts';
import { verify } from '../lib/verify.ts';
import { inspectVideo, stripVideo, verifyVideo, type VideoItem, type VideoReport } from '../lib/video.ts';
import { addOnMegabytes } from './addons.ts';
import { c2paNeedsDownload, loadC2pa } from './c2pa-browser.ts';
import { announce, clear, h, uid } from './dom.ts';
import { RedactionEditor } from './editor.ts';
import { blobBytes, loadImage, renderClean, type LoadedImage } from './image-io.ts';
import { canShareFile, saveBlob, shareFile } from './share.ts';

const MAX_FILE_BYTES = 200 * 1024 * 1024;
const MAX_PREVIEW_BYTES = 8 * 1024 * 1024;
const SEVERITY_ICONS: Readonly<Record<Severity, string>> = { safe: '✓', low: 'i', medium: '!', high: '!!', critical: '!!!' };

function severityBadge(s: Severity): HTMLElement {
  return h(
    'span',
    { class: `badge sev-${s}` },
    h('span', { class: 'badge-icon', 'aria-hidden': 'true', text: SEVERITY_ICONS[s] }),
    fmt(appText.severityPrefix, { label: severityLabels[s] }),
  );
}

/**
 * A data value (coordinates, a file name, a size) in its own bidi isolate. Without it, under dir="rtl"
 * "48.85837, 2.29448" shows as "2.29448 ,48.85837" (UAX #9). Values with no letters are always left to
 * right; others follow their own first strong letter.
 */
function iso(text: string): HTMLElement {
  return h('bdi', { dir: /\p{L}/u.test(text) ? 'auto' : 'ltr', text });
}

/** Parts of a line, each isolated, joined by " · ". */
function isoJoin(parts: readonly string[]): (HTMLElement | string)[] {
  return parts.flatMap((p, i) => (i === 0 ? [iso(p)] : [' · ', iso(p)]));
}

function findingItem(f: Finding): HTMLLIElement {
  const values = h('dl', { class: 'values' });
  const shown = f.values.filter((v) => v.technical !== true);
  const technical = f.values.filter((v) => v.technical === true);
  for (const v of shown) values.append(h('dt', { text: v.label }), h('dd', {}, iso(v.value)));
  return h(
    'li',
    { class: `finding sev-${f.severity}` },
    h('div', { class: 'finding-head' }, severityBadge(f.severity), h('strong', { class: 'finding-title', text: f.title })),
    shown.length > 0 ? values : null,
    h('p', { class: 'finding-detail', text: f.detail }),
    technical.length > 0 ? technicalDetails(technical.map((v) => v.value)) : null,
  );
}

/** Developer text folded away, so a translated page shows no raw English unless asked. */
function technicalDetails(lines: readonly string[]): HTMLElement {
  return h('details', { class: 'technical' }, h('summary', { text: appText.technicalDetails }), ...lines.map((l) => h('p', { dir: 'ltr', lang: 'en', text: l })));
}

/** A failure while making the clean copy: translated text, announced, with the raw message folded away. */
function showFailure(result: HTMLElement, e: unknown): void {
  clear(result);
  result.hidden = false;
  const raw = e instanceof Error ? e.message : '';
  result.append(h('div', { class: 'error-box', role: 'alert' }, h('span', { class: 'error-icon', 'aria-hidden': 'true', text: '!' }), h('p', { class: 'error', text: appText.saveFailed })));
  if (raw) result.append(technicalDetails([raw]));
  announce(appText.saveFailed);
}

function safeBaseName(name: string): string {
  const dot = name.lastIndexOf('.');
  const base = (dot > 0 ? name.slice(0, dot) : name).replace(/[^\w.-]+/g, '_').slice(0, 60);
  return base.length > 0 ? base : 'photo';
}

function outputFormat(format: ImageFormat, lossless: boolean): ImageFormat {
  if (lossless) return format;
  if (format === 'png' || format === 'gif') return 'png';
  if (format === 'webp') return 'webp';
  return 'jpeg';
}

function previewable(e: EmbeddedImage): e is EmbeddedImage & { data: Uint8Array } {
  return e.data !== undefined && e.mime.startsWith('image/') && e.byteLength > 0 && e.byteLength <= MAX_PREVIEW_BYTES;
}

export interface PhotoCardOptions {
  index: number;
  onRemove(card: HTMLElement): void;
}

export async function createPhotoCard(file: File, opts: PhotoCardOptions): Promise<HTMLElement> {
  const titleId = uid('photo-title');
  const card = h('article', { class: 'photo-card', 'aria-labelledby': titleId });
  const title = h('h2', { id: titleId, tabindex: -1, text: fmt(appText.photoHeading, { index: opts.index }) });
  const urls: string[] = [];
  const removeBtn = h('button', {
    type: 'button',
    class: 'icon-button',
    'aria-label': appText.removePhoto,
    text: '×',
    onclick: () => {
      for (const u of urls) URL.revokeObjectURL(u);
      opts.onRemove(card);
    },
  });

  if (file.size > MAX_FILE_BYTES) {
    card.append(h('header', { class: 'card-head' }, h('div', {}, title, h('p', { class: 'error', role: 'alert', text: fmt(appText.tooLarge, { size: formatBytes(MAX_FILE_BYTES) }) })), removeBtn));
    return card;
  }

  let bytes: Uint8Array;
  let report: InspectReport;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
    const video = inspectVideo(bytes);
    if (video !== null) return videoCard(file, bytes, video, card, title, removeBtn, urls, opts);
    report = await inspect(bytes);
  } catch {
    card.append(h('header', { class: 'card-head' }, h('div', {}, title, h('p', { class: 'error', text: appText.readFailed })), removeBtn));
    return card;
  }

  let loaded: LoadedImage | null = null;
  try {
    loaded = await loadImage(file);
    urls.push(loaded.url);
  } catch {
    loaded = null;
  }

  // ---------- Header ----------
  const meta = [file.name, report.format.toUpperCase(), formatBytes(report.fileSize)];
  if (report.dimensions) meta.push(`${report.dimensions.width} × ${report.dimensions.height}`);
  const thumb = loaded
    ? h('img', { class: 'thumb', src: loaded.url, alt: fmt(appText.photoHeading, { index: opts.index }) })
    : h('div', { class: 'thumb placeholder', 'aria-hidden': 'true', text: report.format.toUpperCase() });
  card.append(
    h(
      'header',
      { class: 'card-head' },
      thumb,
      h(
        'div',
        { class: 'card-title' },
        title,
        h('p', { class: 'file-meta' }, ...isoJoin(meta)),
        h('p', { class: `risk sev-${report.risk}` }, severityBadge(report.risk), ' ', riskSummaries[report.risk]),
      ),
      removeBtn,
    ),
  );

  // ---------- What this photo reveals ----------
  const reveals = h('section', { class: 'reveals' }, h('h3', { text: appText.revealsHeading }));
  if (convertedOnPick(file.name, report.format)) reveals.append(h('p', { class: 'warning-note', text: appText.convertedOnPick }));
  if (report.findings.length === 0) {
    reveals.append(h('p', { text: appText.nothingFound }), h('p', { class: 'help', text: nothingFoundNote }));
  } else {
    const ul = h('ul', { class: 'findings' });
    for (const f of report.findings) ul.append(findingItem(f));
    reveals.append(ul);
  }
  card.append(reveals);

  // ---------- Hidden pictures ----------
  const shown = report.embeddedImages.filter(previewable).slice(0, 6);
  if (shown.length > 0) {
    const grid = h('div', { class: 'hidden-previews' });
    shown.forEach((e, i) => {
      const url = URL.createObjectURL(new Blob([new Uint8Array(e.data)], { type: e.mime }));
      urls.push(url);
      const label = `${describeEmbedded(e.source)} ${i + 1}`;
      grid.append(h('figure', {}, h('img', { src: url, alt: label, loading: 'lazy' }), h('figcaption', { text: `${label} · ${formatBytes(e.byteLength)}` })));
    });
    card.append(
      h('section', { class: 'previews' }, h('h3', { text: appText.hiddenPreviewsHeading }), h('p', { class: 'help', text: appText.hiddenPreviewsNote }), grid),
    );
  }

  // ---------- Content Credentials ----------
  if (report.contentCredentials) {
    const cc = report.contentCredentials;
    const signer = signerDisplayName(cc);
    const checking = h('p', { text: appText.credentialsChecking });
    const status = h('div', { class: 'cc-status', role: 'status' }, checking);
    const section = h(
      'section',
      { class: 'credentials' },
      h('h3', { text: appText.credentialsHeading }),
      h('p', { text: signer ? fmt(c2paText.signedBy, { signer }) : c2paText.signedByUnknown }),
      cc.aiGenerated ? h('p', { class: 'note', text: c2paText.aiNote }) : null,
      cc.cameraCapture ? h('p', { class: 'note', text: c2paText.captureNote }) : null,
      status,
    );
    card.append(section);
    void (async () => {
      let v: C2paValidation;
      if (await c2paNeedsDownload()) checking.textContent = fmt(appText.credentialsCheckingDownload, { size: addOnMegabytes('c2pa') });
      const mod = await loadC2pa();
      if (mod) v = await validateWithWasm(mod, MIME_TYPES[report.format], bytes);
      else v = { state: 'error', messages: [c2paText.couldNotCheck, c2paText.proves, c2paText.doesNotProve], trustChecked: false, codes: [] };
      clear(status);
      for (const m of v.messages) status.append(h('p', { text: m }));
      if (v.state === 'none') status.append(h('p', { text: c2paText.couldNotCheck }), h('p', { text: c2paText.doesNotProve }));
    })();
  }

  // ---------- Actions ----------
  const keepIcc = h('input', { type: 'checkbox' });
  const hide = h('input', { type: 'checkbox', disabled: loaded === null });
  const neutral = h('input', { type: 'checkbox', checked: true });
  const editorSlot = h('div', { class: 'editor-slot', hidden: true });
  let editor: RedactionEditor | null = null;
  hide.addEventListener('change', () => {
    if (hide.checked && loaded && !editor) {
      editor = new RedactionEditor(loaded);
      editorSlot.append(editor.root);
    }
    editorSlot.hidden = !hide.checked;
  });
  const isHeif = report.format === 'heic' || report.format === 'avif';
  const needsConversion = !report.canStripLosslessly || !report.complete;
  const canProcess = !needsConversion || loaded !== null;
  const prepare = h('button', {
    type: 'button',
    class: 'button primary',
    text: needsConversion ? appText.convert : appText.prepare,
    disabled: !canProcess,
  });
  const result = h('section', { class: 'result', hidden: true, 'aria-live': 'polite' });
  const actions = h(
    'section',
    { class: 'actions' },
    h('h3', { text: appText.actionsHeading }),
    h('p', { class: 'fixed-action' }, h('span', { 'aria-hidden': 'true', text: '✓ ' }), h('strong', { text: appText.actionRemove })),
    h('p', { class: 'help', text: appText.actionRemoveNote }),
    report.canStripLosslessly && !isHeif ? h('label', { class: 'check' }, keepIcc, ` ${appText.actionKeepIcc}`) : null,
    h('label', { class: 'check' }, hide, ` ${appText.actionHide}`),
    editorSlot,
    h('label', { class: 'check' }, neutral, ` ${appText.actionNeutralName}`),
    canProcess ? null : h('p', { class: 'error', text: isHeif ? appText.convertFailed : appText.unsupportedFile }),
    prepare,
  );
  card.append(actions, result);

  prepare.addEventListener('click', () => {
    void (async () => {
      prepare.disabled = true;
      const label = prepare.textContent ?? '';
      prepare.textContent = appText.preparing;
      announce(appText.preparing);
      try {
        const boxes = hide.checked && editor ? editor.getBoxes() : [];
        let out: Uint8Array;
        let format: ImageFormat;
        let lossless = false;
        let note: string;
        let cleaned: StripResult | null = null;
        if (boxes.length === 0 && !needsConversion) {
          try {
            cleaned = strip(bytes, { keepIcc: keepIcc.checked, keepOrientation: true });
          } catch (e) {
            // A HEIC or AVIF file built in a way that cannot be cleaned in place: convert it when this browser can open it.
            if (!(e instanceof UnsupportedFormatError) || !loaded) throw e;
          }
        }
        if (cleaned) {
          out = cleaned.bytes;
          format = cleaned.format;
          lossless = true;
          note = appText.resultLossless;
        } else {
          if (!loaded) throw new Error(appText.convertFailed);
          format = outputFormat(report.format, false);
          const mime = MIME_TYPES[format] as 'image/jpeg' | 'image/png' | 'image/webp';
          const enc = await renderClean(loaded, boxes, editor?.getStyle() ?? 'fill', mime);
          // The canvas output has the rotation applied, so no orientation note is needed.
          const r = strip(await blobBytes(enc.blob), { keepIcc: false, keepOrientation: false });
          out = r.bytes;
          format = r.format;
          note = enc.downscaled ? `${appText.resultReencoded} ${fmt(appText.resultDownscaled, { width: enc.width, height: enc.height })}` : appText.resultReencoded;
        }
        const v = verify(out, { allowIcc: lossless && keepIcc.checked });
        const name = neutral.checked ? `photo-${opts.index}.${EXTENSIONS[format]}` : `${safeBaseName(file.name)}-clean.${EXTENSIONS[format]}`;
        const type = MIME_TYPES[format];
        const outFile = new File([new Uint8Array(out)], name, { type });
        showResult(result, outFile, note, v.ok, v.problems.map((p) => p.message), v.notes, urls);
        announce(v.ok ? verifyText.ok : verifyText.failed);
      } catch (e) {
        showFailure(result, e);
      } finally {
        prepare.disabled = false;
        prepare.textContent = label;
      }
    })();
  });

  return card;
}

function videoItemText(i: VideoItem): string {
  return i.value ? `${videoText.kinds[i.kind]}: ${i.value}` : videoText.kinds[i.kind];
}

/** Videos: no preview (the page allows no media), only the details stored beside the video. */
function videoCard(
  file: File,
  bytes: Uint8Array,
  r: VideoReport,
  card: HTMLElement,
  title: HTMLElement,
  removeBtn: HTMLElement,
  urls: string[],
  opts: PhotoCardOptions,
): HTMLElement {
  title.textContent = fmt(videoText.heading, { index: opts.index });
  const level: Severity = r.location !== null || r.locationTrack || r.items.some((i) => i.kind === 'location') ? 'high' : r.items.length > 0 || !r.complete ? 'medium' : 'safe';
  const summary = level === 'high' ? videoText.riskHigh : r.items.length > 0 ? videoText.riskMedium : videoText.riskNone;
  const ext = r.format === 'mov' ? 'mov' : 'mp4';
  card.append(
    h(
      'header',
      { class: 'card-head' },
      h('div', { class: 'thumb placeholder', 'aria-hidden': 'true', text: r.format.toUpperCase() }),
      h(
        'div',
        { class: 'card-title' },
        title,
        h('p', { class: 'file-meta' }, ...isoJoin([file.name, r.format.toUpperCase(), formatBytes(file.size)])),
        h('p', { class: `risk sev-${level}` }, severityBadge(level), ' ', summary),
      ),
      removeBtn,
    ),
  );

  const reveals = h('section', { class: 'reveals' }, h('h3', { text: videoText.revealsHeading }));
  const ul = h('ul', { class: 'findings' });
  if (r.location !== null) {
    const where = `${r.location.latitude.toFixed(5)}, ${r.location.longitude.toFixed(5)}`;
    ul.append(h('li', { class: 'finding sev-high' }, h('div', { class: 'finding-head' }, severityBadge('high'), h('strong', { class: 'finding-title' }, `${videoText.kinds.location}: `, iso(where)))));
  }
  for (const i of r.items) {
    if (i.kind === 'location' && r.location !== null && i.value !== undefined) continue;
    const sev: Severity = i.kind === 'location-track' || i.kind === 'location' ? 'high' : i.kind === 'xmp' || i.kind === 'device' || i.kind === 'hidden' || i.kind === 'text-track' ? 'medium' : 'low';
    ul.append(h('li', { class: `finding sev-${sev}` }, h('div', { class: 'finding-head' }, severityBadge(sev), h('strong', { class: 'finding-title', text: videoItemText(i) }))));
  }
  if (ul.childElementCount > 0) reveals.append(ul);
  else reveals.append(h('p', { text: videoText.riskNone }));
  if (r.locationTrack) reveals.append(h('p', { class: 'note', text: videoText.locationTrackNote }));
  if (r.items.some((i) => i.kind === 'text-track')) reveals.append(h('p', { class: 'note', text: videoText.textTrackNote }));
  if (!r.complete) reveals.append(h('p', { class: 'error', text: videoText.incomplete }));
  card.append(reveals);

  const neutral = h('input', { type: 'checkbox', checked: true });
  const prepare = h('button', { type: 'button', class: 'button primary', text: appText.prepare, disabled: !r.complete });
  const result = h('section', { class: 'result', hidden: true, 'aria-live': 'polite' });
  card.append(
    h(
      'section',
      { class: 'actions' },
      h('h3', { text: appText.actionsHeading }),
      h('p', { class: 'fixed-action' }, h('span', { 'aria-hidden': 'true', text: '✓ ' }), h('strong', { text: appText.actionRemove })),
      h('p', { class: 'help', text: videoText.removeNote }),
      h('label', { class: 'check' }, neutral, ` ${appText.actionNeutralName}`),
      prepare,
    ),
    result,
  );
  prepare.addEventListener('click', () => {
    prepare.disabled = true;
    announce(appText.preparing);
    try {
      const s = stripVideo(bytes);
      const v = verifyVideo(s.bytes);
      const name = neutral.checked ? `video-${opts.index}.${ext}` : `${safeBaseName(file.name)}-clean.${ext}`;
      // No extra copy of a video that may be hundreds of megabytes (the bytes are a plain ArrayBuffer).
      const outFile = new File([s.bytes as Uint8Array<ArrayBuffer>], name, { type: r.format === 'mov' ? 'video/quicktime' : 'video/mp4' });
      const notes: string[] = [videoText.datesNote];
      if (s.locationTrack) notes.push(videoText.locationTrackNote);
      if (v.remaining.some((i) => i.kind === 'text-track')) notes.push(videoText.textTrackNote);
      showResult(result, outFile, videoText.cleaned, v.ok, v.remaining.map(videoItemText), notes, urls, false);
      announce(v.ok ? verifyText.ok : verifyText.failed);
    } catch (e) {
      showFailure(result, e);
    } finally {
      prepare.disabled = false;
    }
  });
  return card;
}

/** Blob URLs of cleaned copies (as opposed to the original photo's preview, which stays). */
const resultUrls = new ResultUrlPool(
  (blob) => URL.createObjectURL(blob),
  (url) => URL.revokeObjectURL(url),
);

function showResult(result: HTMLElement, file: File, note: string, ok: boolean, problems: string[], notes: string[], urls: string[], image = true): void {
  clear(result);
  result.hidden = false;
  const status = h('div', { class: `verify ${ok ? 'ok' : 'fail'}` }, h('p', {}, h('strong', { text: ok ? verifyText.ok : verifyText.failed })));
  for (const p of problems) status.append(h('p', { text: p }));
  for (const n of notes) status.append(h('p', { class: 'help', text: n }));
  if (ok && image) status.append(h('p', { class: 'help', text: visibleContentNote }));
  // A copy that failed the check (a video that still has a location track, for example) is not
  // offered like a clean one: Save and Share are plain buttons and stay locked until the person
  // ticks that they know what is left (round 5, APP-F7).
  const initial = saveShareState(ok, false);
  const saveBtn = h('button', {
    type: 'button',
    class: initial.primary ? 'button primary' : 'button',
    text: appText.save,
    onclick: () => {
      saveBlob(file, file.name);
      announce(fmt(appText.saved, { name: file.name }));
    },
  });
  const shareBtn = canShareFile(file)
    ? h('button', {
        type: 'button',
        class: 'button',
        text: appText.share,
        onclick: () => {
          void shareFile(file).then((outcome) => {
            if (outcome === 'failed') announce(appText.shareFailed);
          });
        },
      })
    : null;
  let confirm: HTMLElement | null = null;
  const lock = (locked: boolean): void => {
    saveBtn.disabled = locked;
    if (shareBtn) shareBtn.disabled = locked;
  };
  lock(initial.locked);
  if (initial.needsConfirm) {
    const box = h('input', { type: 'checkbox', class: 'keep-anyway-box' }) as HTMLInputElement;
    box.addEventListener('change', () => lock(saveShareState(ok, box.checked).locked));
    confirm = h('label', { class: 'check keep-anyway' }, box, ` ${appText.keepAnyway}`);
  }
  result.append(
    h('h3', { text: appText.resultHeading }),
    ...(image ? [resultImage(file, urls)] : []),
    h('p', { class: 'file-meta' }, ...isoJoin([file.name, formatBytes(file.size)])),
    h('p', { text: note }),
    status,
    ...(confirm ? [confirm] : []),
    h('div', { class: 'toolbar' }, saveBtn, shareBtn),
  );
}

function resultImage(file: File, urls: string[]): HTMLElement {
  // Only the newest cleaned copy is shown: free the earlier ones now instead of when the card is
  // removed, so cleaning a large photo again and again does not keep every copy in memory (APP-F15).
  const url = resultUrls.next(file, urls);
  const img = h('img', { class: 'result-image', src: url, alt: appText.resultHeading });
  // Not every browser can draw every type it can clean (HEIC outside Safari): then there is no preview.
  img.addEventListener('error', () => img.remove());
  return img;
}
