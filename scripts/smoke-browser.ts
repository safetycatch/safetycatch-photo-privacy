// End-to-end smoke test of the built PWA in a real headless browser (Chrome
// or Edge), driven through the Chrome DevTools Protocol. Not part of
// `pnpm run check` (it needs a browser); run it with: pnpm run build && pnpm run smoke
//
// It checks: the app installs its service worker, which stores only the core
// app; the face finder and the C2PA WebAssembly SDK are downloaded on first use
// (with a one-time notice) and stored; the app keeps working after the web
// server is shut down (fully offline), including face detection and Content
// Credentials checks; it explains a synthetic photo; the browser applies the
// EXIF orientation; lossless cleaning keeps orientation; redaction re-encodes
// and verifies; no request ever leaves the app's origin; there are no CSP
// violations or errors; and the browser and its temporary profile are gone
// afterwards (see scripts/browser.ts).
//
// Set SMOKE_URL=<address of the app's folder> to test a deployed copy instead
// of dist/app (for example https://safetycatch.github.io/safetycatch-photo-privacy/).
// The browser is then switched to offline mode where the local run shuts its
// server down. Run it only against a site you may test: it uses the site like a
// visitor would, and downloads the two add-ons (about 24 MB) once.

import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './browser.ts';
import { startServer, type RunningServer } from './serve.ts';
import { app11Jumbf, app1Exif, app1Xmp, buildJpeg } from '../test/helpers/jpeg.ts';
import { c2paStore } from '../test/helpers/c2pa.ts';
import { richExif } from '../test/helpers/tiff.ts';
import { richXmp } from '../test/helpers/xmp.ts';
import { drawFace } from '../test/helpers/drawn-face.ts';
import { box, text, video } from '../test/helpers/video.ts';
import { buildHeifFile, exifItem, pictureBytes } from '../test/helpers/heif.ts';
import { encodePng } from './icons.ts';
import { makeSignedJpeg } from '../test/helpers/signed-photo.ts';
import { ar } from '../src/lib/i18n/ar.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

type Json = Record<string, unknown>;

class Cdp {
  private readonly ws: WebSocket;
  private nextId = 0;
  private readonly pending = new Map<number, { resolve: (v: Json) => void; reject: (e: Error) => void }>();
  readonly events: { method: string; params: Json; sessionId?: string }[] = [];
  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (ev: MessageEvent) => {
      const msg = JSON.parse(String(ev.data)) as { id?: number; result?: Json; error?: { message: string }; method?: string; params?: Json; sessionId?: string };
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) p?.reject(new Error(msg.error.message));
        else p?.resolve(msg.result ?? {});
      } else if (msg.method) {
        this.events.push({ method: msg.method, params: msg.params ?? {}, ...(msg.sessionId ? { sessionId: msg.sessionId } : {}) });
      }
    });
  }
  static connect(url: string): Promise<Cdp> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      ws.addEventListener('open', () => resolve(new Cdp(ws)));
      ws.addEventListener('error', () => reject(new Error('could not connect to the browser')));
    });
  }
  send(method: string, params: Json = {}, sessionId?: string): Promise<Json> {
    const id = ++this.nextId;
    this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  close(): void {
    this.ws.close();
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  const results: { name: string; ok: boolean; detail: string }[] = [];
  const check = (name: string, ok: boolean, detail = ''): void => {
    results.push({ name, ok, detail });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  };
  const browser = await launchBrowser('safetycatch-photo-smoke-', ['--enable-unsafe-swiftshader']);
  let server: RunningServer | null = null;
  let conn: Cdp | null = null;
  try {
    const files = {
      rotated: path.join(browser.work, 'phone-photo.jpg'),
      credentials: path.join(browser.work, 'with-credentials.jpg'),
      face: path.join(browser.work, 'drawn-face.png'),
      signed: path.join(browser.work, 'signed.jpg'),
      video: path.join(browser.work, 'phone-video.mov'),
      heic: path.join(browser.work, 'phone-photo.heic'),
      track: path.join(browser.work, 'gps-track-video.mp4'),
    };
    // a video with a GPS log TRACK: removing it would mean rewriting the video, so the check fails (0.8.0)
    writeFileSync(files.track, video({ brand: 'mp42', trackFormat: 'mett', trackEntry: [...new Array(8).fill(0), ...text('application/gps-log')] }));
    // an iPhone-style video with two boxes players do not read (a maker trailer and a GPS log)
    writeFileSync(files.video, video({ meta: true, xmp: true, top: [box('sefd', text('MAKER-TRAILER')), box('gps0', text('GPSLOG'))] }));
    writeFileSync(
      files.heic,
      buildHeifFile({ items: [{ id: 1, type: 'hvc1', data: pictureBytes(4000) }, { id: 2, type: 'Exif', data: exifItem(richExif({ orientation: 6 })) }], refs: [['cdsc', 2, 1]] }).bytes,
    );
    writeFileSync(files.signed, await makeSignedJpeg('Example Signed Camera Org'));
    writeFileSync(files.face, encodePng(256, 256, drawFace(256)));
    writeFileSync(files.rotated, buildJpeg({ width: 64, height: 48, meta: [app1Exif(richExif({ orientation: 6, thumbnail: buildJpeg({ width: 8, height: 8 }) })), app1Xmp(richXmp())] }));
    writeFileSync(files.credentials, buildJpeg({ width: 64, height: 48, meta: app11Jumbf(c2paStore({ signer: { O: 'Example News Org' } })) }));

    const remote = process.env['SMOKE_URL'];
    /** Console entries the test caused on purpose (the header refusing the frame test). */
    const expectedEvents = new Set<unknown>();
    if (!remote) server = await startServer(path.join(ROOT, 'dist', 'app'), 0, '127.0.0.1');
    const appUrl = remote ? (remote.endsWith('/') ? remote : `${remote}/`) : (server?.url ?? '').replace('localhost', '127.0.0.1');
    if (remote) console.log(`Testing the deployed app at ${appUrl}`);
    const origin = new URL(appUrl).origin;
    const cdp = await Cdp.connect(browser.wsUrl);
    conn = cdp;
    const { targetId } = (await cdp.send('Target.createTarget', { url: 'about:blank' })) as { targetId: string };
    const { sessionId } = (await cdp.send('Target.attachToTarget', { targetId, flatten: true })) as { sessionId: string };
    const s = (method: string, params: Json = {}): Promise<Json> => cdp.send(method, params, sessionId);
    for (const d of ['Page.enable', 'Runtime.enable', 'Network.enable', 'Log.enable', 'DOM.enable']) await s(d);
    // Optional: SMOKE_SCREENSHOTS=<folder> saves phone-sized screenshots of key steps.
    const shotDir = process.env['SMOKE_SCREENSHOTS'];
    if (shotDir) await s('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 1, mobile: true });
    const screenshot = async (name: string, selector?: string): Promise<void> => {
      if (!shotDir) return;
      if (selector) await evaluate(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView()`);
      const shot = (await s('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !selector })) as { data: string };
      writeFileSync(path.join(shotDir, `${name}.png`), Buffer.from(shot.data, 'base64'));
    };
    const evaluate = async <T>(expression: string): Promise<T> => {
      const r = (await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })) as { result: { value: T }; exceptionDetails?: { text: string } };
      if (r.exceptionDetails) throw new Error(`evaluate failed: ${r.exceptionDetails.text}`);
      return r.result.value;
    };
    const waitFor = async (expression: string, timeoutMs = 30000): Promise<boolean> => {
      const end = Date.now() + timeoutMs;
      while (Date.now() < end) {
        if (await evaluate<boolean>(`Boolean(${expression})`).catch(() => false)) return true;
        await sleep(200);
      }
      return false;
    };
    const load = async (navigate: () => Promise<unknown>): Promise<void> => {
      await navigate();
      await waitFor(`document.readyState === 'complete'`, 15000);
    };
    const pick = async (paths: string[]): Promise<void> => {
      const { root } = (await s('DOM.getDocument')) as { root: { nodeId: number } };
      const { nodeId } = (await s('DOM.querySelector', { nodeId: root.nodeId, selector: '#file-input' })) as { nodeId: number };
      await s('DOM.setFileInputFiles', { nodeId, files: paths });
    };
    /** Every file in this origin's caches, as "cache-name /path". */
    const stored = (): Promise<string[]> =>
      evaluate<string[]>(`caches.keys().then(async (ks) => { const out = []; for (const k of ks) for (const r of await (await caches.open(k)).keys()) out.push(k + ' ' + new URL(r.url).pathname); return out; })`);
    /** Records each one-time download notice the page shows (call again after a reload). */
    const watchNotices = (): Promise<boolean> =>
      evaluate<boolean>(
        `(() => { window.agNotices = []; new MutationObserver(() => { for (const el of document.querySelectorAll('.cc-status, .editor-status')) { const t = el.textContent; if (t.includes('only once') && !window.agNotices.includes(t)) window.agNotices.push(t); } }).observe(document.body, { subtree: true, childList: true, characterData: true }); return true; })()`,
      );
    const notices = (): Promise<string[]> => evaluate<string[]>('window.agNotices');
    /** Opens the editor of a photo card, presses "Find faces" and returns the final status. */
    const findFacesIn = async (card: string): Promise<string> => {
      await evaluate(`(() => { const c = [...${card}.querySelectorAll('.actions input[type=checkbox]')][1]; c.click(); })()`);
      await waitFor(`${card}.querySelector('.editor canvas')`, 5000);
      await evaluate(`${card}.querySelector('.editor .toolbar .button').click()`);
      await waitFor(`(() => { const t = ${card}.querySelector('.editor-status')?.textContent ?? ''; return t.length > 0 && !t.startsWith('Looking'); })()`, 60000);
      return evaluate<string>(`${card}.querySelector('.editor-status').textContent`);
    };

    // 1. Online first visit: the service worker installs and stores the core app only.
    await load(() => s('Page.navigate', { url: appUrl }));
    check('page loads', await waitFor(`document.querySelector('h1')?.textContent === 'SafetyCatch Photo'`));
    const swReady = await evaluate<boolean>(`navigator.serviceWorker.ready.then((r) => !!r.active)`);
    check('service worker installed', swReady);
    await waitFor('navigator.serviceWorker.controller', 15000);
    const installed = await stored();
    const large = installed.filter((e) => /\/(vendor|models)\/|\/chunks\/(vision_bundle|c2pa)-/.test(e));
    check('installing stores only the core app (no WebAssembly, model or add-on code)', installed.length > 0 && large.length === 0, `${installed.length} files stored${large.length ? `; unexpected: ${large.slice(0, 3).join(', ')}` : ''}`);

    // Frame-busting (round 5, F13): the app refuses to run inside another page. The page's own policy
    // is lifted for this one step. Where the host sends headers (the local server), frame-ancestors
    // 'none' refuses the frame before any script runs; on GitHub Pages (no headers) the app's script
    // check refuses it, so that is checked against the published copy.
    await s('Page.setBypassCSP', { enabled: true });
    await load(() => s('Page.navigate', { url: appUrl }));
    const framesFrom = cdp.events.length;
    await evaluate(`(() => { const f = document.createElement('iframe'); f.id = 'frame-test'; f.src = location.pathname; document.body.append(f); })()`);
    if (remote) {
      check('inside a frame the app shows only "open it in its own tab" (script check, no headers on this host)', await waitFor(`document.querySelector('#frame-test')?.contentDocument?.body?.textContent.includes('does not run inside another page')`, 15000));
    } else {
      const deadline = Date.now() + 15000;
      let refused: (typeof cdp.events)[number] | undefined;
      while (!refused && Date.now() < deadline) {
        refused = cdp.events.slice(framesFrom).find((e) => e.method === 'Log.entryAdded' && /frame-ancestors 'none'/.test(String((e.params['entry'] as Json)['text'])));
        if (!refused) await new Promise((r) => setTimeout(r, 100));
      }
      if (refused) expectedEvents.add(refused);
      check('inside a frame the app is refused by the frame-ancestors header (the script check is tested on the published copy)', refused !== undefined);
    }
    await s('Page.setBypassCSP', { enabled: false });
    await load(() => s('Page.navigate', { url: appUrl }));

    // 2. First use, still online: the face finder and the credential checker are
    //    downloaded once, with a notice that gives their size, and stored.
    await watchNotices();
    await pick([files.face, files.signed]);
    check('two photo cards appear', await waitFor(`document.querySelectorAll('.photo-card').length === 2`, 20000));
    const firstFaces = await findFacesIn(`document.querySelectorAll('.photo-card')[0]`);
    check('face finder downloads and runs on first use', /^Found [1-9]/.test(firstFaces), firstFaces);
    const signedFirst = `document.querySelectorAll('.photo-card')[1]`;
    await waitFor(`!${signedFirst}.querySelector('.cc-status')?.textContent?.includes('Checking')`, 30000);
    const ccFirst = await evaluate<string>(`${signedFirst}.querySelector('.credentials').textContent`);
    check('credential checker downloads and runs on first use', ccFirst.includes('The credentials are intact'), ccFirst.slice(0, 120));
    const shown = await notices();
    check(
      'first use shows a one-time download notice with the size',
      shown.some((t) => /face finder \(about \d+ MB\).*only once/.test(t)) && shown.some((t) => /checker \(about \d+ MB\).*only once/.test(t)),
      shown.join(' | ').slice(0, 300),
    );
    const want = ['vision_wasm_internal.wasm', 'blaze_face_short_range.tflite', 'c2pa_bg.wasm'];
    let addOns: string[] = [];
    const storedBy = Date.now() + 30000;
    while (Date.now() < storedBy) {
      addOns = (await stored()).filter((e) => /^safetycatch-photo-(faces|c2pa)-/.test(e));
      if (want.every((w) => addOns.some((e) => e.endsWith(w)))) break;
      await sleep(250);
    }
    check('add-ons are stored in their own caches after first use', want.every((w) => addOns.some((e) => e.endsWith(w))), `${addOns.length} add-on files`);

    // 3. Shut the server down: from now on the app must work fully offline.
    if (server) {
      await server.close();
      server = null;
    } else {
      // A deployed site cannot be shut down: switch the page and the app's
      // service worker to offline mode instead.
      const offline = { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 };
      await s('Network.emulateNetworkConditions', offline);
      const { targetInfos } = (await cdp.send('Target.getTargets')) as unknown as { targetInfos: { targetId: string; type: string; url: string }[] };
      for (const t of targetInfos.filter((i) => i.type === 'service_worker' && i.url.startsWith(appUrl))) {
        const { sessionId: id } = (await cdp.send('Target.attachToTarget', { targetId: t.targetId, flatten: true })) as { sessionId: string };
        await cdp.send('Network.enable', {}, id);
        await cdp.send('Network.emulateNetworkConditions', offline, id);
      }
    }
    const offlineFrom = cdp.events.length;
    await load(() => s('Page.reload', { ignoreCache: false }));
    check(remote ? 'works offline (browser switched to offline mode)' : 'works offline after the server is gone', await waitFor(`document.querySelector('h1')?.textContent === 'SafetyCatch Photo'`, 15000));
    check('page is controlled by the service worker', await evaluate<boolean>(`Boolean(navigator.serviceWorker.controller)`));
    await watchNotices();

    // 4. Pick four photos (offline from here on).
    await pick([files.rotated, files.credentials, files.face, files.signed]);
    check('four photo cards appear', await waitFor(`document.querySelectorAll('.photo-card').length === 4`, 20000));
    await screenshot('1-what-it-reveals', '.photo-card');
    const card1 = `document.querySelectorAll('.photo-card')[0]`;
    const card2 = `document.querySelectorAll('.photo-card')[1]`;
    const text1 = await evaluate<string>(`${card1}.textContent`);
    check('explains the location in plain language', text1.includes('Shows where the photo was taken') && text1.includes('48.85837, 2.29448'));
    check('shows the hidden preview picture', await evaluate<boolean>(`${card1}.querySelectorAll('.hidden-previews img').length > 0`));
    const thumb = await evaluate<[number, number]>(`(() => { const i = ${card1}.querySelector('img.thumb'); return [i.naturalWidth, i.naturalHeight]; })()`);
    check('browser applies EXIF orientation (64x48 stored, 48x64 shown)', thumb[0] === 48 && thumb[1] === 64, thumb.join('x'));

    // 5. Lossless clean keeps the orientation.
    await evaluate(`${card1}.querySelector('.actions .button.primary').click()`);
    check('lossless clean verifies', await waitFor(`${card1}.querySelector('.result .verify.ok')`, 15000));
    const out1 = await evaluate<[number, number]>(
      `new Promise((res) => { const i = ${card1}.querySelector('.result-image'); const f = () => res([i.naturalWidth, i.naturalHeight]); i.complete ? f() : i.onload = f; })`,
    );
    check('cleaned photo is still upright', out1[0] === 48 && out1[1] === 64, out1.join('x'));

    // 6. Face detection loads offline and runs; then redaction re-encodes.
    await evaluate(`(() => { const c = [...${card1}.querySelectorAll('.actions input[type=checkbox]')][1]; c.click(); })()`);
    check('editor opens', await waitFor(`${card1}.querySelector('.editor canvas')`, 5000));
    await evaluate(`${card1}.querySelector('.editor .toolbar .button').click()`);
    await waitFor(`(() => { const t = ${card1}.querySelector('.editor-status')?.textContent ?? ''; return t.length > 0 && !t.startsWith('Looking'); })()`, 60000);
    const faceStatus = await evaluate<string>(`${card1}.querySelector('.editor-status').textContent`);
    check('face detector loads and runs offline', /^(Found [1-9]|No faces found)/.test(faceStatus), faceStatus);
    await evaluate(`[...${card1}.querySelectorAll('.editor .toolbar .button')][1].click()`);
    check('a box can be added with a button', await waitFor(`${card1}.querySelectorAll('.box-list li').length === 1`, 5000));
    // WCAG 2.2 SC 2.5.7: the box can be moved and resized with taps alone (no drag, no keys).
    const canvasNow = `${card1}.querySelector('.editor canvas').toDataURL()`;
    const beforeNudge = await evaluate<string>(canvasNow);
    await evaluate(`${card1}.querySelector('.nudge-button[data-nudge="move:1,0"]').click()`);
    const afterMove = await evaluate<string>(canvasNow);
    await evaluate(`${card1}.querySelector('.nudge-button[data-nudge="resize:1,1"]').click()`);
    const afterGrow = await evaluate<string>(canvasNow);
    const nudgeSizes = await evaluate<boolean>(`[...${card1}.querySelectorAll('.nudge-button')].every((b) => b.getBoundingClientRect().width >= 48 && b.getBoundingClientRect().height >= 48 && b.getAttribute('aria-label'))`);
    check('the box moves and grows with tap buttons alone (48 px, labelled)', afterMove !== beforeNudge && afterGrow !== afterMove && nudgeSizes);
    await evaluate(`${card1}.querySelector('.actions > .button.primary').click()`);
    await waitFor(`${card1}.querySelector('.result p')?.textContent?.length > 0`, 15000);
    await sleep(500);
    check('redacted copy verifies', await waitFor(`${card1}.querySelector('.result .verify.ok') && ${card1}.querySelector('.result').textContent.includes('redrawn')`, 15000));
    const out2 = await evaluate<[number, number]>(
      `new Promise((res) => { const i = ${card1}.querySelector('.result-image'); const f = () => res([i.naturalWidth, i.naturalHeight]); i.complete && i.naturalWidth ? f() : i.onload = f; })`,
    );
    check('redacted photo has the rotation applied to its pixels', out2[0] === 48 && out2[1] === 64, out2.join('x'));
    await screenshot('2-editor-and-result', '.photo-card .editor');
    await screenshot('3-cleaned-copy', '.photo-card .result');

    // 6b. Positive detection on a synthetic drawn face (no real person).
    const card3 = `document.querySelectorAll('.photo-card')[2]`;
    const drawnStatus = await findFacesIn(card3);
    const boxes3 = await evaluate<number>(`${card3}.querySelectorAll('.box-list li').length`);
    check('finds the face in a synthetic drawn portrait', /^Found [1-9]/.test(drawnStatus) && boxes3 >= 1, drawnStatus);
    // Round 5, F12: with "pixelate" chosen, the face found automatically is still covered with solid black.
    await evaluate(`(() => { const r = ${card3}.querySelector('input[type=radio][value=pixelate]'); r.click(); r.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await evaluate(`${card3}.querySelector('.actions > .button.primary').click()`);
    await waitFor(`${card3}.querySelector('.result .result-image')?.complete`, 15000);
    const blackShare = await evaluate<number>(
      `new Promise((res) => { const i = ${card3}.querySelector('.result-image'); const go = () => { const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let k = 0; for (let p = 0; p < d.length; p += 4) if (d[p] === 0 && d[p + 1] === 0 && d[p + 2] === 0) k++; res(k / (d.length / 4)); }; i.complete && i.naturalWidth ? go() : (i.onload = go); })`,
    );
    check('with "pixelate" chosen, the face found automatically is still a solid black box', blackShare > 0.05, `${(blackShare * 100).toFixed(1)}% of the copy is pure black`);

    // 7. Content Credentials: the SDK loads offline and does not call a fake manifest valid.
    await waitFor(`!${card2}.querySelector('.cc-status')?.textContent?.includes('Checking')`, 30000);
    const cc = await evaluate<string>(`${card2}.querySelector('.credentials').textContent`);
    check('shows who signed the credentials', cc.includes('signed by Example News Org'));
    check('a synthetic unsigned manifest is not reported as intact', !cc.includes('are intact'), cc.slice(0, 160));

    // 7b. A genuinely signed photo (throwaway test certificate) checks out as intact in the browser.
    const card4 = `document.querySelectorAll('.photo-card')[3]`;
    await waitFor(`!${card4}.querySelector('.cc-status')?.textContent?.includes('Checking')`, 30000);
    const cc4 = await evaluate<string>(`${card4}.querySelector('.credentials').textContent`);
    await screenshot('4-content-credentials', '.photo-card:nth-of-type(4) .credentials');
    check('a genuinely signed photo is reported intact, without claiming the signer is trusted', cc4.includes('The credentials are intact') && cc4.includes('did not check the signer against an official trust list') && cc4.includes('Example Signed Camera Org'), cc4.slice(0, 200));

    // 7c. A synthetic phone video: location shown, cleaned in place, verified; no preview.
    await pick([files.video]);
    check('a video card appears', await waitFor(`document.querySelectorAll('.photo-card').length === 5`, 15000));
    const card5 = `document.querySelectorAll('.photo-card')[4]`;
    const text5 = await evaluate<string>(`${card5}.textContent`);
    check('explains where the video was recorded', text5.includes('Video 5') && text5.includes('Where it was recorded') && text5.includes('51.50070, -0.12460') && text5.includes('iPhone 16 Pro'), text5.slice(0, 200));
    check('names the boxes players do not read', text5.includes('Data in a place players do not read') && text5.split('Where it was recorded').length === 3);
    await evaluate(`${card5}.querySelector('.actions .button.primary').click()`);
    check('video clean verifies', await waitFor(`${card5}.querySelector('.result .verify.ok')`, 15000));
    const meta5 = await evaluate<string>(`${card5}.querySelector('.result .file-meta').textContent`);
    check('cleaned video gets a plain .mov name and no image preview', /^video-\d+\.mov · /.test(meta5) && (await evaluate<number>(`${card5}.querySelectorAll('img').length`)) === 0, meta5);
    await screenshot('5-video', '.photo-card:nth-of-type(5)');

    // 7d. A synthetic HEIC photo (made-up picture data, so no browser can draw it): location shown, cleaned in place
    // without converting, verified.
    await pick([files.heic]);
    check('a HEIC card appears', await waitFor(`document.querySelectorAll('.photo-card').length === 6`, 15000));
    const card6 = `document.querySelectorAll('.photo-card')[5]`;
    const text6 = await evaluate<string>(`${card6}.textContent`);
    check('explains the location inside a HEIC photo', text6.includes('Shows where the photo was taken') && text6.includes('48.85837, 2.29448'), text6.slice(0, 200));
    await evaluate(`${card6}.querySelector('.actions .button.primary').click()`);
    check('HEIC clean verifies, without converting', await waitFor(`${card6}.querySelector('.result .verify.ok') && ${card6}.querySelector('.result').textContent.includes('not re-compressed')`, 15000));
    const result6 = await evaluate<string>(`${card6}.querySelector('.result').textContent`);
    const meta6 = await evaluate<string>(`${card6}.querySelector('.result .file-meta').textContent`);
    check('cleaned HEIC keeps its type and gets a plain name', /^photo-\d+\.heic · /.test(meta6), meta6);
    check('reminds that the picture itself can still show the place', result6.includes('buildings, streets'), result6.slice(0, 200));
    await screenshot('6-heic', '.photo-card:nth-of-type(6)');

    // 7e. A copy that fails the check (a location track is left): Save and Share are plain and locked
    // until the person ticks that they know what is left (round 5, APP-F7).
    await pick([files.track]);
    check('a video with a location track gets a card', await waitFor(`document.querySelectorAll('.photo-card').length === 7`, 15000));
    const card7 = `document.querySelectorAll('.photo-card')[6]`;
    await evaluate(`${card7}.querySelector('.actions .button.primary').click()`);
    check('a copy that still has a location track is reported as not clean', await waitFor(`${card7}.querySelector('.result .verify.fail')`, 15000));
    const locked = await evaluate<string>(`(() => { const r = ${card7}.querySelector('.result'); const b = [...r.querySelectorAll('.toolbar button')]; return b.map((x) => (x.disabled ? 'off' : 'on') + (x.classList.contains('primary') ? '-primary' : '')).join(',') + '|' + Boolean(r.querySelector('.keep-anyway-box')); })()`);
    check('Save and Share are locked and not the main button until the box is ticked', /^off(,off)?\|true$/.test(locked), locked);
    await evaluate(`(() => { const b = ${card7}.querySelector('.keep-anyway-box'); b.click(); })()`);
    check('ticking the box unlocks Save', await evaluate<boolean>(`!${card7}.querySelector('.result .toolbar button').disabled`));

    const again = await notices();
    check('stored add-ons are reused offline (no second download notice)', again.length === 0, again.join(' | ').slice(0, 200));

    // 7b. Languages: the picker switches the page to Arabic (right-to-left), the choice survives a reload, and English comes back.
    const chooseLanguage = (code: string): Promise<boolean> =>
      evaluate<boolean>(`(() => { const s = document.getElementById('lang-select'); s.value = ${JSON.stringify(code)}; s.dispatchEvent(new Event('change')); return true; })()`);
    const arabicShown = `document.documentElement.dir === 'rtl' && document.documentElement.lang === 'ar' && document.querySelector('.tagline')?.textContent === ${JSON.stringify(ar.appText.tagline)} && document.getElementById('about-title')?.textContent === ${JSON.stringify(ar.appText.aboutHeading)}`;
    await chooseLanguage('ar');
    check('switching to Arabic sets dir=rtl and translates the headings', await waitFor(arabicShown, 10000));
    check('the machine-translation notice shows for Arabic', await evaluate<boolean>(`document.getElementById('lang-note')?.hidden === false`));
    await load(() => s('Page.reload'));
    check('the language choice survives a reload', await waitFor(arabicShown, 10000));
    // Coordinates in an Arabic page keep latitude first on screen (each value is its own bidi isolate).
    await pick([files.heic]);
    await waitFor(`document.querySelectorAll('.photo-card dd bdi').length > 0`, 15000);
    const coordOrder = await evaluate<string>(`(() => {
      const bdi = [...document.querySelectorAll('.photo-card dd bdi')].find((b) => b.textContent.includes('48.85837'));
      if (!bdi) return 'no bdi';
      const node = bdi.firstChild, text = node.textContent, at = (s) => { const r = document.createRange(); r.setStart(node, text.indexOf(s)); r.setEnd(node, text.indexOf(s) + s.length); return r.getBoundingClientRect().left; };
      return bdi.getAttribute('dir') === 'ltr' && at('48.85837') < at('2.29448') ? '' : 'reversed';
    })()`);
    check('Arabic: coordinates keep latitude before longitude on screen', coordOrder === '', coordOrder);
    await screenshot('7-arabic');
    await chooseLanguage('en');
    check('switching back to English restores the page', await waitFor(`document.documentElement.dir === 'ltr' && document.documentElement.lang === 'en' && document.getElementById('pick-button')?.textContent === 'Choose photos' && document.getElementById('lang-note')?.hidden === true`, 10000));

    // 8. Network and console hygiene.
    const requests = cdp.events.filter((e) => e.method === 'Network.requestWillBeSent').map((e) => String((e.params['request'] as Json)['url']));
    const foreign = requests.filter((u) => !u.startsWith(origin) && !u.startsWith('blob:') && !u.startsWith('data:'));
    check('no request leaves the app origin', foreign.length === 0, foreign.slice(0, 3).join(', '));
    const fromCache = (file: string): boolean =>
      cdp.events.slice(offlineFrom).some((e) => {
        const r = e.params['response'] as Json | undefined;
        return e.method === 'Network.responseReceived' && String(r?.['url']).endsWith(file) && r?.['fromServiceWorker'] === true;
      });
    check('face finder WebAssembly loaded from the offline cache', fromCache('vision_wasm_internal.wasm'));
    check('C2PA WebAssembly loaded from the offline cache', fromCache('c2pa_bg.wasm'));
    const problems = cdp.events
      .filter((e) => !expectedEvents.has(e))
      .filter(
        (e) =>
          (e.method === 'Runtime.exceptionThrown') ||
          (e.method === 'Log.entryAdded' && ['error'].includes(String((e.params['entry'] as Json)['level']))) ||
          (e.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(String(e.params['type']))),
      )
      .map((e) => JSON.stringify(e.params));
    const cspViolations = problems.filter((p) => p.includes('Content Security Policy') || p.includes('Refused to'));
    check('no CSP violations', cspViolations.length === 0, cspViolations[0]?.slice(0, 300) ?? '');
    // MediaPipe's WebAssembly prints its own internal log lines to the console
    // (for example "INFO: Created TensorFlow Lite XNNPACK delegate for CPU.").
    // Those come from the vendored loader script and are not app errors.
    const libraryLogs = cdp.events.filter(
      (e) => e.method === 'Runtime.consoleAPICalled' && JSON.stringify(e.params['stackTrace'] ?? '').includes('/vendor/mediapipe/'),
    ).length;
    const unexpected = problems.filter((p) => !p.includes('net::ERR') && !p.includes('Failed to load resource') && !p.includes('/vendor/mediapipe/'));
    check('no app errors, warnings or exceptions in the console', unexpected.length === 0, unexpected[0]?.slice(0, 300) ?? `${libraryLogs} MediaPipe library log line(s) ignored`);
  } finally {
    conn?.close();
    if (server) await server.close();
    const left = await browser.close();
    check('browser and its temporary profile are gone afterwards', left.length === 0, left.join('; ') || `no ${browser.name} process left, ${path.basename(browser.work)} deleted`);
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} smoke checks passed (${browser.name}).`);
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(e);
  process.exitCode = 1;
});
