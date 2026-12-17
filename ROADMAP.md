# Roadmap

SafetyCatch Photo 0.1.0 inspects, cleans and verifies JPEG/PNG/WebP losslessly,
explains HEIC/AVIF, redacts faces and areas irreversibly, and checks Content
Credentials offline. This is what comes next.

## Next milestones

### 0.2 — Everyday convenience
- **Batch in the app:** "Clean all", one verification summary, save as a ZIP
  (store-only ZIP writer in our own code, no dependency).
- **Android share target:** receive photos straight from the gallery's share
  sheet (Web Share Target API). Needs a service-worker route for one
  same-origin POST, which the current worker deliberately blocks.
- **Offline "where is this?" map:** show the GPS point on a small bundled
  world map so people understand the risk without any network request.
- **Freehand brush** for irregular areas (signs, tattoos), in addition to boxes.
- **Crop check:** compare the hidden preview with the main picture and say
  "the hidden preview shows more than your photo" when they differ.
- **Native review of the seven machine translations** (es, fr, pt, ar, hi, ur, id; shipped in 0.6.0, marked "machine translation, needs native review" until checked). More languages after that.

### 0.3 — HEIC and more formats
- Done in 0.3.0: **lossless HEIC/AVIF cleaning** in place (Exif, XMP, Content
  Credentials, other items, item names), with its own allow-list check.
- Check HEIC cleaning on real phones: the Photos apps of iOS and Android, Live
  Photos, bursts, portrait photos, and camera-signed Content Credentials.
- Report, and offer to blank, extra pictures inside a HEIC (depth map, gain
  map, preview) the way hidden previews in JPEG are reported.
- HEIC decoding in browsers that cannot open it (needs a permissively licensed
  decoder; libheif is LGPL, so it does not fit our rules as-is).
- GIF (comment and application extensions), TIFF/DNG.

### 0.4 — Content Credentials, both ways
- **Trust list:** bundle the official C2PA trust list (after checking its
  license) so a signer can be shown as "on the official list" — still without
  saying "real".
- Read credentials in HEIF/AVIF (BMFF hashing) and MP4.
- **C2PA signing:** "sign your original" so you can later prove a photo is
  yours and unedited, using the CAI SDK's Builder with a key that never leaves
  the device (WebCrypto non-extractable key), plus CAWG identity assertions.
- Durable credentials (watermark + fingerprint lookup) once open,
  permissively licensed decoders are mature.

### Later
- **Video:** ~~remove MP4/MOV location atoms and other metadata~~ (done in
  0.2.0); remove location tracks and cover faces in video with WebCodecs.
- **iOS share extension** (native wrapper with c2pa-swift and the Vision
  framework) and an Android app wrapper (Trusted Web Activity).
- **Licence plates, screens and documents:** on-device detectors with
  permissive licenses, as hints to cover.
- **Full-range face model** (BlazeFace full-range, Apache-2.0) in a Web Worker
  for distant faces; a sensitivity setting.
- **Child-safety mode:** cover every face except the ones you select.
- Reproducible builds and signed releases; integrity check of vendored
  WebAssembly at runtime.

### Deferred on purpose (round-5 review, December 2026)
- **Move the heavy work off the page (APP-F8).** Reading, cleaning and
  checking a file (up to 200 MB) and the 9 MB Content Credentials WebAssembly
  run on the page's main thread, so a very large file can freeze the screen
  and use two to three times its size in memory. Deferred because moving it to
  a worker means sending the file and its preview back and forth and
  re-testing every format; it has not been measured on a real phone yet. Do it
  after the first real-phone timings show how long the freeze is.
- **Trusted Types and a tighter page policy (APP-F10).** The page policy
  allows `connect-src 'self'`, `blob:` images and `wasm-unsafe-eval` (the
  face finder and the Content Credentials reader need WebAssembly), and does
  not require Trusted Types. Deferred because the app builds its page only
  with `createElement` and `textContent` (no `innerHTML`; see `src/app/dom.ts`),
  so Trusted Types would add little today; adding
  `require-trusted-types-for 'script'` needs a check that MediaPipe and the
  C2PA loader do not write HTML.

## Prior-art check (2026-11-26, about 10 minutes, best effort)

| Tool | What it is | What we do differently | Ideas we took or noted |
|---|---|---|---|
| [ExifCleaner](https://github.com/szTheory/exifcleaner) (MIT, Electron + ExifTool, active Nov 2026) | Desktop drag-and-drop cleaner, batch, verifies cleaned files before overwriting (v4.8), optional "preserve orientation", 25 languages | Runs in the browser and on phones (PWA) plus a CLI; no ExifTool/Perl; our own lossless parsers; allow-list `verify`; redaction; Content Credentials | Verify after cleaning (done). Orientation handling (done, by default). Eight languages since 0.6.0 (seven machine-translated, awaiting review). We deliberately do **not** copy original file timestamps, which can reveal when a photo was taken. |
| [Scrambled Exif](https://gitlab.com/juanitobananas/scrambled-exif) (GPL-3.0, Android, active Oct 2026) | Removes metadata from the share sheet and renames files; the author warns users not to rely on it blindly | Cross-platform PWA + CLI; explains *what* is removed first; verifies after cleaning | Plain file names (done: app default, CLI `--rename`). Share-sheet flow (roadmap: share target). Honest warnings (done: Limitations). |
| [mat2](https://github.com/jvoisin/mat2) (LGPL-3.0, Python) | Broad-format cleaner (images, audio, office, PDF); "lightweight" mode keeps data intact but may leave metadata; warns that an empty `--show` does not prove a file is clean | Focus on photos; lossless by default and redraw only when needed; our `verify` addresses the same warning with an allow-list instead of a block-list | Separate "lossless" and "redraw" paths (done). Office/PDF belong to other SafetyCatch tools. |
| [Image Scrubber](https://github.com/everestpipkin/image-scrubber) (MIT, web, last commit 2020) | Protest-photo anonymizer: paint tool and "blur" with pixel shuffling and noise; offline by airplane mode or by downloading the files; scales images over 2500 px down | Real offline install (service worker), automatic face finding, solid-fill default, no downscaling for lossless cleaning, Content Credentials | Its author also recommends solid paint over blur for sensitive details (we agree and made it the default). Freehand brush (roadmap). |
| [ObscuraCam](https://github.com/guardianproject/ObscuraCam) (GPL-3.0, Android, stale) | Camera/editor with face detection and pixelate/redact modes for photos and video | Web-based, works on iPhone too, metadata explanation and verification, credentials | Video redaction and capture-time privacy (roadmap). |

## Known gaps

- No C2PA trust list yet: "intact" is shown, "trusted signer" is not.
- Automatic face detection is tuned for faces that fill a good part of the
  picture; small, turned or covered faces can be missed.
- HEIC/AVIF: cleaned in place since 0.3.0, checked on eight real files but
  not yet on a phone's own Photos app. Covering parts of a HEIC works only
  where the browser can decode it (Safari).
- The browser smoke test is automated for headless Chrome (41 checks passed on
  Chrome 157, including offline use of the face finder and the C2PA checker
  after their first download). Firefox, Safari and real phones were not tested automatically;
  manual testing on iOS and Android devices is still needed. Headless Edge did
  not start in our test environment.
- Pixel-level hidden data (invisible watermarks, steganography) is out of scope.
