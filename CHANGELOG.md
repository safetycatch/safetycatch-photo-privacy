# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.8.2] - 2026-12-17

From the second independent review of round 5. No change in what the app does.

### Tests

- The "a new version is ready" note and the "do not run inside another page" check are now small modules (`src/app/update-note.ts`, `src/app/frame-guard.ts`) tested by behaviour with a stub document and stub windows (`test/round5-0.8.2.test.ts`): the note is added once at the top of the main area as a status with a button, nothing reloads until the button is pressed, and inside a frame only the notice is shown.

## [0.8.1] - 2026-12-17

Fixes from the independent review of round 5. No change in what the app does.

### Changed

- The Save/Share decision for a copy that failed its check and the release of earlier cleaned-copy addresses moved into `src/lib/result-actions.ts` (`saveShareState`, `ResultUrlPool`), so tests now check their behaviour instead of matching source text.

### Documentation

- README status line names the release; `scripts/check-docs.ts` now fails when the README "Status:" line differs from package.json and when a link leaves the repository.
- ROADMAP records two items deferred on purpose, with reasons: moving the heavy file work off the page (APP-F8) and Trusted Types (APP-F10).
- THREAT_MODEL: the shared-address residual risk now also names unregistering the app's service worker and scripting an app window.


## [0.8.0] - 2026-12-17

### Changed

- **A copy that fails its own check is not one tap away from sharing** (APP-F7). Save and Share stay locked until you tick the box "This copy still holds what is listed above. Tick this box to save or share it anyway.", and Save is no longer the main button. The new sentence is machine-translated in the seven other languages.
- **The service worker no longer trusts its stored copies** (APP-F1). The published copy shares its web address (`safetycatch.github.io`) with the other SafetyCatch apps, so another page there could change this app's cache. The build now records the SHA-256 of every file; a stored file is served only if it matches, otherwise it is deleted and downloaded again. THREAT_MODEL.md describes what is still shared and that real separation needs a separate web address per app.
- **Faces found automatically are always covered with a solid box**, now enforced in one tested function (`coverBoxes` in `src/lib/redact.ts`) used by the editor (APP-F12).
- **Old pictures are released from memory**: making a new copy revokes the previous copy's picture address (APP-F15).
- Sizes in README, ARCHITECTURE and the service worker comment corrected: the stored core app is about 0.45 MiB (16 files) since the languages were added in 0.6.0, not 0.15 MB (APP-F11).
- SECURITY.md names 0.8.x as the supported line (it still named 0.1.x); CONTRIBUTING says `pnpm add --save-exact`.

### Added

- `scripts/check-docs.ts`, run by `pnpm run check` and therefore in CI: the version has a CHANGELOG heading, SECURITY.md names the supported line, and every repo-relative link in the Markdown files resolves.
- `AGENTS.md` with the exact commands and rules for coding agents.
- Checked: 225 unit tests, 54 smoke checks in Chrome (local build), docs check, knip. Locally the frame test is refused by the frame-ancestors header; against the published copy (no headers) the script check must refuse it.
- Tests: the solid box for found faces, the hash checks, the new string in every language. Smoke test: the app refuses to run inside another page, an automatically found face stays solid black when pixelate is chosen, and a video copy that fails its check locks Save and Share until the box is ticked.

## [0.7.1] - 2026-12-17

### Changed

- **Shared colours come from the SafetyCatch tokens file.** `src/app/safetycatch-tokens.css` is a byte-identical copy of the suite's `design/safetycatch-tokens.css`, bundled into `app.css` (no extra request, the CSP is unchanged). The colours that equal a shared token in both the light and the dark scheme now point at it: the strong control border, the focus ring and the four severity edges (`--border-strong`, `--focus`, `--sev-low-line` to `--sev-critical-line`), and the dark-mode error text uses the high-severity edge colour it already equalled. The photo app's own page, surface, text and brand colours differ from the shared ones and keep their values. Nothing looks different: the computed colours of every element and screenshots in light and dark are identical before and after. `src/app/safetycatch-tokens.lock.json` records the copy's SHA-256; a test fails if the copy is edited by hand, and, when the suite sits next to this repository, if it differs from the suite's file. The build fails if `app.css` does not carry the tokens.

### Checked

- 219 unit tests (new `test/tokens-copy.test.ts`; the contrast tests now resolve colours through the tokens file, `test/helpers/theme.ts`), 48 smoke checks in Chrome.

## [0.7.0] - 2026-12-16

### Added

- **Move and resize a box with taps alone.** Six labelled 48 px buttons under the picture (left, right, up, down, bigger, smaller) act on the chosen box, so a person who cannot drag precisely can still cover a face or a sign (WCAG 2.2 SC 2.5.7 Dragging Movements). Dragging and the keyboard keys work as before.
- **"A new version of this app is ready. Reload now."** An update no longer takes over a page that is already open.

### Fixed

- **An update could break an open page.** The service worker called `skipWaiting()` on install, deleted the old files and took over the page while it still ran the old code, so a language switch could fail and fall back to English. It now waits until every tab is closed or the person taps "Reload now".
- **The install step could store the previous release's files** from the browser's 10-minute HTTP cache; it now always asks the server (`cache: 'reload'`).
- **Coordinates and file names in Arabic and Urdu.** "48.85837, 2.29448" showed as "2.29448 ,48.85837" (latitude and longitude visually swapped). Every value and every part of the file line is now its own bidi isolate (`<bdi>`, left to right for values without letters). The smoke test measures the rendered order in Arabic.
- **No raw English in a translated page.** Parser errors ("read outside the file"), "extended XMP" and "EXIF data that could not be fully read" are now translated; the parser's own message is folded under "Technical details".
- **When making the clean copy fails**, the app shows a translated message (it names low memory as the likely cause and says what to do) in an alert with an icon and an edge, not red text alone, and tells screen readers. The raw error is under "Technical details".
- **Files over 200 MB** say so, with what to do instead (trim the video or use the command-line tool), instead of "Could not open this file." The limit is now in the README.
- **PNG HDR chunks** `mDCV` and `cLLI` (final PNG Third Edition names) are kept as picture data; only the draft spellings `mDCv`/`cLLi` were known, so HDR PNGs got a false "other metadata" finding and lost their HDR data on cleaning.
- Quiet controls ("Clear boxes", box chips, the remove button, the drop area) use the 3:1 border colour (were 1.55:1); checkboxes and radio buttons are 24 px (were 20 px).
- Cleaning a video no longer makes an extra full copy of it in memory.

### Checked

- 216 unit tests (new `test/round4-0.7.test.ts`), 48 smoke checks in Chrome (new: tap-only box moves, coordinate order in Arabic).

## [0.6.0] - 2026-12-16

### Added

- **Eight interface languages.** The app is now available in English, Spanish, French, Portuguese, Arabic, Hindi, Urdu and Indonesian, the same set as the SafetyCatch scam checker. It starts in the browser's language (or the saved choice) and has a language picker in the header; Arabic and Urdu set `dir="rtl"` (the layout already used logical CSS properties). Everything the app shows is translated, including the library's findings, verify and clean messages, and video notes. Only the two-letter language code is stored (local storage).
- **The seven non-English catalogs are machine translations awaiting native review.** Each file says so, and the app shows a notice under the picker for them.
- Each language is a separate file loaded only when chosen; the service worker stores them with the core app, so a language works offline.

### Changed

- All app text comes from one typed catalog (`PhotoCatalog` in `src/lib/messages.ts`); `applyCatalog` copies a translation over the English objects. The command line never calls it and stays English.
- The language picker has a 3:1 border (`--border-strong`) and a 44 px target.

### Checked

- 206 tests (33 new in `test/i18n-0.6.test.ts`): every catalog has every key and the same placeholders, is really translated (Arabic, Urdu and Hindi checked by script), keeps the product name, carries the review notice; no English literal is set by the view code and every text in `index.html` is marked for translation; colour pairs of both themes meet WCAG (text 4.5:1, control borders and focus 3:1, badge text 4.5:1).
- Browser smoke 46/46 (4 new): switching to Arabic sets `dir=rtl` and translates the headings, the choice survives a reload, and switching back restores English.

## [0.5.1] - 2026-12-15

Design fixes from the third audit's design review.

### Changed

- **Severity is visible in dark mode.** The coloured edge of each finding used the light-theme colours, which were 1.3:1 to 2.7:1 against the dark card. Dark mode now has its own edge colours (7:1 and above); the words in each badge still carry the level.
- **Same focus colour as the other SafetyCatch apps** (blue, amber was used before), 3:1 or more on every background.
- Findings and the skip link use logical CSS properties, so the layout is ready for right-to-left languages.

### Checked

- 173 tests (3 new in `test/design-0.5.test.ts`).

## [0.5.0] - 2026-12-15

Fixes from the third audit (a multi-agent review of the code against what other tools and the specifications allow).

### Fixed

- **Exif 3.0 UTF-8 text is read.** Exif 3.0 (CIPA DC-008-2023) added field type 129 for UTF-8 text. Such entries were skipped as "unknown type", so a name or an address written that way (Artist, Copyright, ImageDescription, CameraOwnerName and others) was not shown, and the photo looked as if it revealed almost nothing. Type 129 is now read like ordinary text. The cleaner already removed these blocks.
- **"Rotation only" now means exactly that.** `verify` accepted an Exif block as rotation-only when it held one readable Orientation entry, even if it also held an entry of a type it could not read, or bytes that no entry points to. Both can hide a name or coordinates. A rotation-only block must now be the smallest possible Orientation block (in either byte order), followed by nothing but zero bytes, and entries that cannot be read are counted instead of ignored.
- **Adobe blocks and reserved JPEG markers.** An APP14 "Adobe" block was kept whatever its length, and markers that are not part of the picture (the reserved JPGn markers 0xF0-0xFD and others) were treated as picture data, so text in them survived cleaning and passed `verify`. The cleaner now keeps only the 12 standard Adobe bytes (the colour transform matters for CMYK pictures) and removes reserved markers; `verify` reports both.

### Checked

- 170 tests (9 new in `test/audit-0.5.test.ts`).

## [0.4.0] - 2026-12-15

### Changed

- **Videos are now cleaned with an allow-list, like photos.** Until now only
  the `udta`, `meta` and XMP boxes of a MOV or MP4 were looked at, and any box
  the tool did not know was skipped without a word, so a video could pass the
  check while it still held a GPS log. Now, at the top of the file, inside the
  movie header and inside each track, only the boxes a player needs are kept.
  Everything else is reported ("Data in a place players do not read") and
  overwritten: unknown boxes (for example `gps0`, `gdat`, `gsen`, the Samsung
  `sefd` trailer), makers' own `uuid` boxes, and `free` / `skip` padding
  that is not empty. The file keeps its size and layout. Box names are from
  the ExifTool QuickTime tag list.
- **A video is refused, not damaged,** when its chunk offset tables (`stco`,
  `co64`) point into a box that would be overwritten. The message says to
  share an exported copy instead.
- **More location tracks** keep the check from passing: Sony `rtmd`, DJI
  `djmd` and `dbgi`, `fdsc`, `marl`, `ssmd`, and `mett` timed text metadata
  (except the Motion Photo tracks of Android phones).
- **Text and subtitle tracks are reported** and keep the check from passing,
  because drones and dash cams write the position into them and the tool
  cannot tell.
- A compressed movie header (`cmov`) is reported as "could not be read".
- A location box without readable coordinates is shown as high risk in the app
  (it was left out of the list).

### Limits

- Tested with synthetic files built in the tests and in a real browser, not
  with real Samsung, DJI, GoPro or dash-cam videos, and no cleaned real video
  was played back. If a cleaned video does not play, please open an issue
  (without attaching a private video).
- The 360-degree `uuid` box is kept, because players need it to show the
  picture. It can name the stitching software.
- Boxes below the track level are not on the allow-list yet.
- 12 new tests (161).

## [0.3.0] - 2026-12-11

### Added

- **HEIC and AVIF photos are cleaned without converting them.** Until now the
  iPhone's default photo type could only be inspected. The cleaner overwrites
  the hidden information where it lies: the Exif item becomes a rotation note
  only, the XMP packet becomes spaces, Content Credentials and unknown boxes
  become empty `free` boxes, other items that are not pictures and unused
  data become zeros, item names and the handler name are blanked. Nothing in
  the file moves, so the picture is not re-compressed and the file keeps its
  size. The color profile is kept and the result says so.
- **A check for HEIC and AVIF** (`verify`): it passes only when the cleaner
  would change nothing, so the two cannot disagree.
- **Refused, never half cleaned:** image sequences and bursts, data stored
  outside the file, hidden information that shares bytes with the picture, a
  main picture in a coding the tool does not know, an unknown property the
  picture needs. The app then converts to JPEG as before, where the browser
  can open the photo.
- **"The picture can still show the place."** After every cleaned copy the app
  and the command line now say that computer programs can often guess where a
  photo was taken from buildings, streets, plants or a window view
  (arXiv 2504.19373, 2025), and suggest cropping or covering.
- **Converted copies on iPhone.** When a file named `.heic` arrives as a JPEG,
  the app says the phone handed over a converted copy and that the original in
  Photos still holds its location.
- Tests: 20 new, 149 in all (HEIC/AVIF cleaning, refusals, 3,000 randomly
  damaged files, command line). The browser smoke test picks a HEIC, cleans it and checks the
  copy (41 checks).

### Changed

- **Faces found automatically are always covered with a solid box**, also when
  "large pixels" is chosen, and that choice is now labelled "not for faces".
  Large pixels leave rough colors and outline, which can be enough for someone
  who knows the person (McPherson et al., 2016, re-identified 57% of faces
  behind finer mosaics).
- The finding "Needs converting before it can be cleaned" is gone; findings in
  HEIC and AVIF photos are now marked removable.
- A HEIC or AVIF file with data appended after its last box is read up to
  there and the appended data is reported, instead of the whole file being
  called damaged.
- A cleaned copy the browser cannot draw (HEIC outside Safari) is shown
  without a broken preview picture.

### Checked by hand, and not checked

- Eight real photos (iPhone 8, XR, 11 Pro, 13 Pro Max; Samsung S24 FE; Nokia
  8.3; two AVIF): location, dates and camera details gone, check passed, and
  the pixels decoded by Windows were identical before and after.
- Not checked: the Photos apps on real phones, Live Photos, bursts, portrait
  photos, HEIC files with Content Credentials from a camera.

## [0.2.0] - 2026-12-10

### Added

- **Videos (MOV and MP4).** The app and the command line now check `.mov`,
  `.mp4`, `.m4v` and `.3gp` files and show where the video was recorded
  (QuickTime `©xyz`, `com.apple.quicktime.location.ISO6709`, 3GPP `loci`),
  the phone make and model, dates, other text and app data, and XMP. Cleaning
  renames each `udta`, `meta` and XMP box to `free` and fills it with
  zeros, so the video is not re-compressed, its picture and sound bytes are
  unchanged, and the file keeps its size. The copy is then read back and
  checked. A damaged or incomplete file is refused rather than half cleaned.
- Location tracks (GoPro `gpmd`, `camm`, Apple timed-location `mebx`) are
  reported as high risk. They cannot be removed without changing the video, so
  cleaning says so and the check fails.
- The browser smoke test now also picks a synthetic phone video, checks the
  location is shown, cleans it and verifies the copy.

### Changed

- Folders: video files are no longer listed as "Not checked"; they are
  checked like photos. The file picker in the app accepts videos.

Tested with videos built from the format specifications, not yet with a wide
set of real phone videos.

## [0.1.2] - 2026-12-10

### Fixed

- **Checking a folder no longer passes while it holds files this tool cannot read.** `inspect`, `strip` and `verify` on a folder used to skip JPEG XL (`.jxl`), raw camera and ProRAW (`.dng`, `.cr2`, `.cr3`, `.nef`, `.arw`, `.orf`, `.rw2`, `.raf`), TIFF, GIF, Photoshop and video files (`.mov`, `.mp4`, `.m4v`, `.3gp`, such as the video half of a Live Photo) without a word, although all of them can hold a location. Each such file is now named ("Not checked: … This kind of file can hold your location, but this tool cannot read it yet"), and `verify` exits 1 when there are any. Other files (documents, text) are still ignored quietly.

## [0.1.1] - 2026-12-08

### Added

- The app is published at <https://safetycatch.github.io/safetycatch-photo-privacy/>
  (GitHub Pages). The workflow `Deploy to GitHub Pages` builds, checks and
  publishes `dist/app`; it runs only when started by hand. See
  `docs/DEPLOY.md`.
- The app refuses to run inside a frame of another page. GitHub Pages cannot
  send the `frame-ancestors` header, so the app checks this itself.
- `SMOKE_URL=<address> pnpm run smoke` runs the browser smoke test against a
  deployed copy; the browser is switched to offline mode where the local run
  shuts its server down.

### Fixed

- The home-screen name was still "AG Photo" from before the rename. It is
  now "Photo privacy".

### Changed

- The app no longer downloads the face finder (about 15 MB) and the Content
  Credentials checker (about 9 MB) when it is installed. Installing now
  stores only the core app (0.14 MB instead of 23.6 MB; about 53 KiB with
  Brotli instead of 5.2 MiB). Each add-on is downloaded from the app's own
  server the first time it is used, with a one-time notice that gives its
  size, and is then stored in its own cache for offline use; app updates
  that do not change an add-on keep the stored copy. If the first use
  happens offline, the app says the face finder could not be downloaded.
- Face finding first checks that the browser supports WebAssembly SIMD
  (needed by MediaPipe 1.2's only builds), so browsers without it do not
  download 15 MB they cannot run.
- The service worker stores new files while the page reads them, instead of
  holding a whole response in memory first.
- The browser smoke test (`pnpm run smoke`) checks the new first-use and
  offline behaviour (32 checks, was 23), always kills the browser's whole
  process tree and deletes its temporary profile (with retries for Windows
  file locks), also on failure or Ctrl+C, and removes leftovers of an earlier
  run that was killed outright. Earlier runs could leave headless browsers
  running.
- TypeScript now reports unused locals and parameters
  (`noUnusedLocals`, `noUnusedParameters`); `pnpm run check` uses
  `node --run test` instead of `npm test`.

- Switched from npm to pnpm 11 (`packageManager: pnpm@11.29.0`, `pnpm-lock.yaml`). pnpm keeps one shared copy of each package on disk and hard-links it into every project, which cut the suite's dependency footprint on a development PC. pnpm 11 is used because it is plain JavaScript; pnpm 12 ships an unsigned native executable. Dependency install scripts are not allowed to run (`pnpm-workspace.yaml`). Package scripts chain with `node --run`.
- CI uses `pnpm/action-setup` and current pinned versions of `actions/checkout` and `actions/setup-node`.

### Added

- `pnpm run knip` (Knip 6 via `pnpm dlx`, with `KNIP_DISABLE_RAW_TRANSFER=1`
  for low-memory PCs) and a Knip job in CI on Linux.
- [docs/PERFORMANCE.md](docs/PERFORMANCE.md) with measured before/after sizes.

### Removed

- Unused code found by Knip: the unused library entry file `src/lib/index.ts`,
  unused helpers (`u8`, `view`, `encodeUtf8`, `put16be`, `isAiKeyword`,
  `tagName` with its two tag-name tables), and `export` from 40 names used
  only inside their own file.

## [0.1.0] - 2026-11-26

### Added

- Shared TypeScript library (`src/lib/`, runs in browsers and Node.js) with
  hand-written, bounds-checked parsers for JPEG (APP0-APP15, COM, MPF,
  trailing data), PNG (all text chunks incl. compressed ones, eXIf, tIME,
  iCCP, caBX, ImageMagick raw profiles), WebP (RIFF, VP8X), HEIC/AVIF
  (ISO-BMFF items, for inspection), EXIF/TIFF IFDs (GPS, dates, camera,
  serial numbers, owner, maker notes, IFD1 thumbnails), XMP (namespace-aware
  linear tokenizer), IPTC/Photoshop resources, ICC profiles, JUMBF, CBOR,
  X.509 (DER) and C2PA manifest stores.
- `inspect`: plain-language findings with SafetyCatch severities, including
  GPS coordinates, hidden preview pictures, people tags, Motion Photo video,
  depth maps, AI generation settings and Content Credentials. Fails safe:
  damaged or unsupported files are never reported as "safe".
- `strip`: lossless metadata removal for JPEG, PNG and WebP (picture data is
  copied byte for byte), VP8X flag and RIFF size fixing, optional ICC
  keeping, and a minimal Orientation-only EXIF so photos never show sideways.
- `verify`: allow-list check that nothing but picture data (plus the
  orientation note / ICC when allowed) remains.
- Content Credentials checking with the official CAI WebAssembly SDK
  (`@contentauth/c2pa-wasm` 0.15.2), offline, with honest wording.
- CLI `safetycatch-photo` with `inspect`, `strip`, `verify`, `--json`, folders,
  recursion, `--rename`, safe output naming and exit codes.
- Installable offline PWA: pick/drop photos, "What this photo reveals",
  hidden preview display, on-device face detection (MediaPipe Tasks Vision +
  BlazeFace short range, bundled locally, tiled for small faces), manual
  redaction boxes (pointer and keyboard), irreversible solid or noisy
  pixelation, canvas re-encoding with rotation applied, HEIC/AVIF conversion
  where the browser can decode it, verification, Save and Web Share.
- Strict CSP, service worker that blocks all foreign requests, build-time
  neutralization of MediaPipe usage logging, and a build privacy scan.
- 117 automated tests (fixtures generated by code, including a genuinely
  signed C2PA photo made with a throwaway certificate) and an optional
  headless-browser smoke test (23 checks).
