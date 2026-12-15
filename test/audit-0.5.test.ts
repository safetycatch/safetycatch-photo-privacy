import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildOrientationTiff, isMinimalOrientationTiff } from '../src/lib/exif.ts';
import { inspect } from '../src/lib/inspect.ts';
import { strip } from '../src/lib/strip.ts';
import { verify } from '../src/lib/verify.ts';
import { app1Exif, ascii, buildJpeg, concat, segment, utf8 } from './helpers/jpeg.ts';
import { buildTiff } from './helpers/tiff.ts';

// Third-audit fixes (0.5.0). All data is synthetic; names and places are made up.

const ARTIST = 0x013b;
const NAME = 'Jane Example, 12 Example Street';

/** An Exif block with Orientation and an Artist entry rewritten to the Exif 3.0 UTF-8 type (129). */
function utf8ArtistTiff(littleEndian: boolean): Uint8Array {
  const t = buildTiff({ littleEndian, ifd0: [{ tag: 0x0112, type: 3, value: [6] }, { tag: ARTIST, type: 2, value: NAME }] });
  for (let i = 8; i + 4 <= t.length; i += 2) {
    if (littleEndian && t[i] === 0x3b && t[i + 1] === 0x01 && t[i + 2] === 2 && t[i + 3] === 0) {
      t[i + 2] = 129;
      return t;
    }
    if (!littleEndian && t[i] === 0x01 && t[i + 1] === 0x3b && t[i + 2] === 0 && t[i + 3] === 2) {
      t[i + 3] = 129;
      return t;
    }
  }
  throw new Error('Artist entry not found');
}

const has = (bytes: Uint8Array, text: string): boolean => Buffer.from(bytes).includes(Buffer.from(text, 'latin1'));

describe('Exif 3.0 UTF-8 text (type 129)', () => {
  for (const le of [false, true]) {
    it(`a name written as UTF-8 text is shown (${le ? 'little' : 'big'}-endian)`, async () => {
      const r = await inspect(buildJpeg({ meta: [app1Exif(utf8ArtistTiff(le))] }));
      const owner = r.findings.find((f) => f.id === 'owner');
      assert.ok(owner, JSON.stringify(r.findings.map((f) => f.id)));
      assert.ok(owner.values.some((v) => v.value.includes('Jane Example')));
    });
  }

  it('a type-2 Artist still behaves as before', async () => {
    const t = buildTiff({ ifd0: [{ tag: ARTIST, type: 2, value: 'Jane Example' }] });
    const r = await inspect(buildJpeg({ meta: [app1Exif(t)] }));
    assert.ok(r.findings.some((f) => f.id === 'owner'));
  });
});

describe('verify: "rotation only" means exactly that', () => {
  it('Orientation plus a UTF-8 Artist is not rotation-only', () => {
    const v = verify(buildJpeg({ meta: [app1Exif(utf8ArtistTiff(false))] }));
    assert.equal(v.ok, false);
    assert.ok(v.problems.some((p) => p.kind === 'exif'));
  });

  it('Orientation-only entry followed by hidden bytes is not rotation-only', () => {
    const hidden = concat([buildOrientationTiff(6), ascii('GPS 48.85,2.35 home')]);
    assert.equal(isMinimalOrientationTiff(hidden), false);
    assert.equal(verify(buildJpeg({ meta: [app1Exif(hidden)] })).ok, false);
  });

  it('the block the cleaner writes passes in both byte orders, also with zero padding', () => {
    assert.equal(isMinimalOrientationTiff(buildOrientationTiff(6)), true);
    assert.equal(isMinimalOrientationTiff(concat([buildOrientationTiff(3), new Uint8Array(6)])), true);
    const le = buildTiff({ littleEndian: true, ifd0: [{ tag: 0x0112, type: 3, value: [8] }] });
    assert.equal(isMinimalOrientationTiff(le), true, 'a little-endian block from another tool');
    const cleaned = strip(buildJpeg({ meta: [app1Exif(utf8ArtistTiff(true))] }));
    assert.equal(has(cleaned.bytes, 'Jane Example'), false);
    assert.equal(verify(cleaned.bytes).ok, true);
  });
});

describe('JPEG: Adobe blocks and reserved markers', () => {
  const adobe = (extra: string): Uint8Array => segment(0xee, concat([ascii('Adobe'), new Uint8Array([0, 100, 0, 0, 0, 0, 1]), utf8(extra)]));

  it('an Adobe block longer than the standard 12 bytes fails verify, and strip keeps only the 12 bytes', () => {
    const original = buildJpeg({ meta: [adobe('owner Jane Example; home 48.85,2.35')] });
    assert.equal(verify(original).ok, false);
    const out = strip(original);
    assert.equal(has(out.bytes, 'Jane Example'), false);
    assert.equal(has(out.bytes, 'Adobe'), true, 'the colour transform is kept');
    assert.equal(verify(out.bytes).ok, true);
  });

  it('a normal 12-byte Adobe block passes and is kept as it is', () => {
    const original = buildJpeg({ meta: [adobe('')] });
    assert.equal(verify(original).ok, true);
    assert.equal(has(strip(original).bytes, 'Adobe'), true);
  });

  it('a reserved JPGn marker (0xF5) is removed by strip and fails verify', () => {
    const original = buildJpeg({ middle: [segment(0xf5, utf8('track-id 1234 example.test'))] });
    assert.equal(verify(original).ok, false);
    const out = strip(original);
    assert.equal(has(out.bytes, 'track-id'), false);
    assert.equal(verify(out.bytes).ok, true);
  });
});
