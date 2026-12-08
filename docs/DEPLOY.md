# Deploying SafetyCatch Photo

The app (`dist/app/`) is a plain static site. Any host that serves files over **HTTPS** works.

**Published copy:** https://safetycatch.github.io/safetycatch-photo-privacy/ (GitHub Pages, first deployed on 8 December 2026 by the workflow below).

## What the host must do

| Requirement | Why |
|---|---|
| **HTTPS** | Service workers and installing the app only work on secure pages. (`http://localhost` also counts, for development.) |
| Serve `sw.js` from the app's own folder | The service worker controls the folder it is served from. |
| Do **not** cache `sw.js` and `index.html` for a long time | Otherwise updates arrive late. All other files may be cached. |
| Keep all files in one folder | Every address in the app is relative (`./`), so it works at the top of a domain or in any sub-folder. |
| Serve `.wasm` files as `application/wasm` | The face finder and the Content Credentials checker are WebAssembly. |

The host never receives a photo. The app only downloads its own files: the core app (about 0.15 MB) on the first visit, and the two add-ons (face finder, about 15 MB; Content Credentials checker, about 9 MB) the first time each is used.

## Build

```bash
pnpm install --frozen-lockfile
pnpm run check      # typecheck, tests, build -> dist/app and dist/cli
pnpm run smoke      # optional: real-browser test (needs Chrome or Edge)
```

Upload the **contents** of `dist/app/`.

## GitHub Pages

The workflow is [`.github/workflows/deploy-pages.yml`](../.github/workflows/deploy-pages.yml). It runs only when started by hand (**Actions**, then **Deploy to GitHub Pages**, then **Run workflow**) from the `main` branch; pushes and tags do not publish. Pages is set to Source: **GitHub Actions** in the repository settings. In a fork, set that too before the first run.

The workflow runs `pnpm audit --prod` and `pnpm run check`, and publishes `dist/app`. Every action is pinned to a commit.

After each deploy, run the smoke test against the published copy:

```bash
SMOKE_URL=https://safetycatch.github.io/safetycatch-photo-privacy/ pnpm run smoke
```

It runs the same checks as the local run; where the local run shuts its server down, it switches the browser to offline mode. The first run on 8 December 2026 passed 32 of 32.

**What GitHub Pages cannot do:** it cannot send custom HTTP headers. The app is built for that:

- The Content Security Policy is also in a `<meta>` tag, which works everywhere.
- `frame-ancestors` only exists as a header. Without it the app protects itself from being framed with a script check: inside a frame it shows one sentence and does nothing else.
- The `Referrer-Policy` is also set with a `<meta>` tag.
- `Permissions-Policy` only exists as a header. The app never asks for the camera, the microphone or the location, so the browser defaults are enough.

## Hosts with header support (recommended)

`dist/app/_headers` is written by the build for hosts that read that file (Cloudflare Pages, Netlify). It sets the Content Security Policy as a header for every file, plus `Referrer-Policy`, `X-Content-Type-Options`, `Permissions-Policy` and `Cross-Origin-Opener-Policy`, and `Cache-Control: no-cache` for `sw.js`. For other servers, send the same headers; they are listed in `src/app/csp.ts`.

Turn off access logs for this site if you can. The app puts nothing about a photo into an address, but a log still shows who opened the app and when.
