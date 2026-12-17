// Request and cache policy of the service worker, kept pure so it can be
// unit-tested. The app never talks to any other server: every cross-origin
// request (and every non-GET request) is refused, as a second layer behind
// the CSP.

export type RequestDecision = 'block' | 'navigate' | 'cache-first';

export function classifyRequest(url: string, appOrigin: string, method: string, mode: string): RequestDecision {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return 'block';
  }
  if (u.origin !== appOrigin) return 'block';
  if (method !== 'GET') return 'block';
  if (mode === 'navigate') return 'navigate';
  return 'cache-first';
}

const CACHE_PREFIX = 'safetycatch-photo-';

export function cacheName(version: string): string {
  return `${CACHE_PREFIX}${version}`;
}

/**
 * A large optional part of the app (the face finder, the Content Credentials
 * checker). It is not stored when the app is installed: its files are cached
 * the first time they are used. `version` is a hash of its files, so an app
 * update that does not change them keeps the stored copy.
 */
export interface AddOn {
  version: string;
  files: readonly string[];
}

/** Maps the absolute URL of every add-on file to the name of the cache that keeps it. */
export function addOnCaches(addOns: Readonly<Record<string, AddOn>>, base: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const [name, addOn] of Object.entries(addOns)) {
    for (const f of addOn.files) map.set(new URL(f, base).href, cacheName(`${name}-${addOn.version}`));
  }
  return map;
}

/** The add-on cache for a request URL (query and fragment ignored), if it is an add-on file. */
export function addOnCacheFor(caches: ReadonlyMap<string, string>, url: string): string | undefined {
  const u = new URL(url);
  u.search = '';
  u.hash = '';
  return caches.get(u.href);
}

/** This app's caches that the current version no longer uses (to delete on activation). */
export function staleCaches(keys: readonly string[], keep: readonly string[]): string[] {
  return keys.filter((k) => k.startsWith(CACHE_PREFIX) && !keep.includes(k));
}

/**
 * Requests for the install step that skip the browser's HTTP cache. GitHub
 * Pages sends max-age=600 and the entry files keep their names across
 * releases, so a plain addAll could store the previous release's app.js next
 * to this release's chunks. `cache: 'reload'` always asks the server.
 */
export function freshRequests(files: readonly string[]): Request[] {
  return files.map((file) => new Request(file, { cache: 'reload' }));
}

/**
 * The expected SHA-256 (hex) of one of this build's files, or null for any
 * other address. The web origin (safetycatch.github.io) is shared with the
 * scam checker and the website, and Cache Storage belongs to the origin, so a
 * stored copy is served only while it still has the hash the build recorded.
 * @param url   request address
 * @param base  the service worker's own address (its folder is the app's root)
 * @param table path relative to the app's root -> hex SHA-256
 */
export function expectedHash(url: string, base: string, table: Readonly<Record<string, string>>): string | null {
  try {
    const u = new URL(url);
    const root = new URL('./', base);
    if (u.origin !== root.origin || !u.pathname.startsWith(root.pathname)) return null;
    let rel = decodeURIComponent(u.pathname.slice(root.pathname.length));
    if (rel === '') rel = 'index.html';
    return Object.hasOwn(table, rel) ? (table[rel] as string) : null;
  } catch {
    return null;
  }
}

/** Lower-case hex of a digest. */
export function toHex(digest: ArrayBuffer): string {
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
