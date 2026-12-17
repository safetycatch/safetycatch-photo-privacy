// Service worker: makes the app work fully offline and refuses any network
// request to other servers. The file lists and versions are injected at build.
//
// Installing stores only the core app (about 0.45 MiB, see docs/ARCHITECTURE.md). The face finder and the
// Content Credentials checker (WebAssembly, about 15 MB and 9 MB) are stored
// the first time they are used, each in its own cache, so they keep working
// offline afterwards and survive app updates that do not change them.

import { addOnCacheFor, addOnCaches, cacheName, classifyRequest, expectedHash, freshRequests, staleCaches, toHex, type AddOn } from './sw-logic.ts';

declare const self: ServiceWorkerGlobalScope;
declare const __AG_VERSION__: string;
declare const __AG_CORE__: string[];
declare const __AG_ADDONS__: Record<string, AddOn>;
/** Path relative to the app's root -> SHA-256 (hex) of every file of this build. */
declare const __AG_HASHES__: Record<string, string>;

const CACHE = cacheName(__AG_VERSION__);
const ADDON_CACHES = addOnCaches(__AG_ADDONS__, self.location.href);

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(freshRequests(__AG_CORE__));
      // No skipWaiting(): a page that is open (perhaps with a photo half done) keeps the files it started
      // with. The new version takes over when every tab is closed, or when the person taps "Reload now".
    })(),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data as { type?: string } | null;
  if (data?.type === 'skip-waiting') void self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = [CACHE, ...ADDON_CACHES.values()];
      for (const key of staleCaches(await caches.keys(), keep)) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

/**
 * A stored copy, but only while it still has the hash this build recorded
 * (another page of the shared origin could have replaced it: THREAT_MODEL.md).
 * The body is read once and answered from that one buffer, so a large add-on
 * file is not held in memory twice. A changed copy is deleted.
 */
async function verifiedHit(cache: Cache, url: string, match: Request | string): Promise<Response | undefined> {
  const hit = await cache.match(match, { ignoreSearch: true });
  if (!hit) return undefined;
  const want = expectedHash(url, self.location.href, __AG_HASHES__);
  if (want === null) return hit;
  const body = await hit.arrayBuffer();
  if (toHex(await crypto.subtle.digest('SHA-256', body)) === want) return new Response(body, { status: hit.status, statusText: hit.statusText, headers: hit.headers });
  await cache.delete(match, { ignoreSearch: true });
  return undefined;
}

/** Answers from the cache, or fetches from this app's server and stores a copy
 * while the page reads the response (large files are not held in memory twice). */
async function cacheFirst(event: FetchEvent, cacheKey: string): Promise<Response> {
  const cache = await caches.open(cacheKey);
  const hit = await verifiedHit(cache, event.request.url, event.request);
  if (hit) return hit;
  const response = await fetch(event.request);
  if (response.ok && response.type === 'basic') event.waitUntil(cache.put(event.request, response.clone()));
  return response;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const decision = classifyRequest(req.url, self.location.origin, req.method, req.mode);
  if (decision === 'block') {
    event.respondWith(Response.error());
    return;
  }
  if (decision === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const index = new URL('./index.html', self.location.href).href;
        return (await verifiedHit(cache, index, index)) ?? (await verifiedHit(cache, req.url, req)) ?? fetch(req);
      })(),
    );
    return;
  }
  event.respondWith(cacheFirst(event, addOnCacheFor(ADDON_CACHES, req.url) ?? CACHE));
});
