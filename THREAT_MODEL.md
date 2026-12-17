# Threat model

## What we protect (assets)

1. **The person's privacy when sharing a photo:** location, time, identity,
   device, contacts, people in the picture, and anything cropped out.
2. **The photos themselves:** they must never leave the device through this tool.
3. **Trust in the tool's answers:** "clean", "safe" and "intact" must never be
   said when they are not true.

## Who might attack, and how

| Attacker | Goal | Examples |
|---|---|---|
| **Viewer of a shared photo** (stalker, abuser, harasser, doxxer, curious stranger) | Learn where/when/who from the file | Reads GPS, serial numbers, names, thumbnails, Motion Photo video, people tags |
| **Platform or data broker** | Link photos to a person or device | Serial numbers, unique IDs, camera fingerprints in metadata |
| **Crafter of hostile files** | Crash, hang or trick the tool | Truncated files, huge declared sizes, IFD loops, zip bombs in PNG text, deeply nested JUMBF/CBOR, malformed XML, fake C2PA manifests |
| **Forger** | Make a fake look authentic, or a real photo look fake | Fake or tampered Content Credentials |
| **Supply-chain attacker** | Run code in the app or exfiltrate photos | Compromised npm package or model file, CDN tampering |
| **Someone undoing redaction** | Recover hidden faces or text | De-blurring, de-pixelation, reading data outside the visible box |

## Trust boundaries

- **Photo bytes → parsers:** fully untrusted. All parsers are bounds-checked,
  capped (counts, sizes, depth), loop-protected, and fuzz-tested with
  truncation and random corruption. Inspection never throws; stripping refuses
  damaged files instead of writing half-cleaned ones.
- **App page → network:** none. CSP `default-src 'none'`, `connect-src 'self'`,
  no inline/remote scripts; the service worker blocks all foreign and non-GET
  requests; MediaPipe's usage-logging URL is replaced at build time; the build
  scans for remote hosts.
- **Third-party code → our page:** MediaPipe and c2pa-wasm run in the page.
  They are pinned to exact versions, served locally (no CDN), the model file is
  checksum-verified at build time, and the CSP blocks any attempt to call home.
- **Shared web address → this app:** the published copy lives on
  `https://safetycatch.github.io`, the same origin as SafetyCatch Mobile and
  the project website. Browsers separate storage by origin, not by folder, so
  these apps share Cache Storage and `localStorage`. This app's caches start
  with `safetycatch-photo-` and its one storage key is `safetycatch-photo.lang`;
  its service worker deletes only its own caches. Since 0.8.0 it also does not
  trust what it finds in the cache: the build records the SHA-256 of every
  file (`__AG_HASHES__` in `sw.js`), and a stored copy is served only if its
  hash matches; otherwise it is deleted and downloaded again. The language
  setting is read as untrusted input (only known codes are used).
  **Residual risk:** besides the storage below, a page on the same origin can
  unregister this app's service worker or open the app in a window it controls
  and script it, so the hash check protects stored files, not the running code.
  Another app on the same origin, or a flaw in one, can
  still delete this app's caches (it then downloads them again) or change the
  language. No photo is ever stored, so there is nothing else to read. Real
  isolation needs a separate origin per app (a custom domain), which is an
  owner decision not made yet. Self-hosting on your own domain removes this.
- **CLI → file system:** reads only the paths given, writes only new files
  (`wx` mode unless `--force`), never overwrites the original, does not follow
  symbolic links inside folders, and sanitizes control characters in printed
  names. `fetch` is disabled.

## Design decisions that answer the threats

- **Allow-list stripping and verification:** keep only what the picture needs;
  anything unrecognized is removed by `strip` and fails `verify`.
- **Fail safe:** damaged, unsupported or unreadable → "could not read the whole
  file", never "safe".
- **Thumbnails and extras:** EXIF/Photoshop/JFIF/MPF thumbnails, trailing data
  (Motion Photo video, extra images), extended XMP (depth maps, originals) and
  C2PA thumbnails are detected, shown to the user and removed.
- **HEIC and AVIF cleaned in place:** one plan of overwrites is applied by the
  cleaner and must be empty for the check to pass; anything the cleaner cannot
  follow is refused. The color profile is kept.
- **Irreversible redaction:** solid fill by default, or very large pixel blocks
  plus strong secure random noise. No light blur. Faces found automatically are
  always filled solid. Redaction is applied to the
  full-resolution canvas and the result is re-encoded, so no original pixels or
  metadata survive in the covered area.
- **A failed check is not one tap away from sharing** (0.8.0): when the
  cleaned copy fails its own check, Save and Share are locked behind an extra
  tick box ("keep it anyway") and Save is no longer the main button.
- **Honest credentials:** we separate "intact" from "trusted", state that no
  trust list is bundled, and never say "real" or "fake".

## Out of scope (not protected)

- Information visible in the picture (signs, plates, screens, uniforms,
  reflections, landmarks) unless the user covers it. This includes the place:
  AI models can often locate a photo from buildings, streets and plants alone.
  The app says so after every cleaned copy.
- The original photo in the phone's library. On iOS the browser may give the
  app a converted copy; the original keeps its location until it is shared
  with Location turned off.
- Extra pictures inside a HEIC or AVIF file (preview, depth map, HDR gain map)
  and text inside the color profile: kept as they are.
- Photos already shared or uploaded, and copies held by others.
- Faces the detector misses (the UI says so and asks the user to check).
- Data hidden in the pixels themselves (invisible watermarks such as SynthID,
  steganography). Lossless cleaning does not change pixels; re-encoding may
  weaken but does not reliably remove such marks.
- A compromised device, browser or operating system.
- Identifying people by their face, body, voice or surroundings. Removing
  metadata does not make a person anonymous.
- Confirming a signer's real-world identity (no trust list yet).
- Denial of service by extremely large files beyond the app's size limit
  (200 MB per file in the app).
