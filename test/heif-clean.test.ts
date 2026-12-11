// HEIC / AVIF cleaning in place (src/lib/heif-clean.ts). The files are built by
// test/helpers/heif.ts; the "picture" bytes are made up, so these tests check
// the container work: what is overwritten, what must never change, and what is
// refused. Real phone files are checked by hand (see docs/ARCHITECTURE.md).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { summarizeExif } from '../src/lib/exif.ts';
import { convertedOnPick } from '../src/lib/format.ts';
import { inspect } from '../src/lib/inspect.ts';
import { UnsupportedFormatError, strip } from '../src/lib/strip.ts';
import { verify } from '../src/lib/verify.ts';
import { c2paStore } from './helpers/c2pa.ts';
import { type HeifItem, type HeifSpec, box, buildHeifFile, c2paUuidBox, exifItem, fullBox, pictureBytes } from './helpers/heif.ts';
import { ascii, concat, iccProfile, utf8 } from './helpers/jpeg.ts';
import { buildTiff, richExif } from './helpers/tiff.ts';
import { richXmp } from './helpers/xmp.ts';

const PICTURE = pictureBytes(96, 3);
const picture = (id = 1, type = 'hvc1'): HeifItem => ({ id, type, data: PICTURE });
const exif = (id = 2, orientation = 1): HeifItem => ({ id, type: 'Exif', data: exifItem(richExif({ orientation })) });
const xmp = (id = 3): HeifItem => ({ id, type: 'mime', contentType: 'application/rdf+xml', data: utf8(richXmp()) });
const phonePhoto = (extra: Partial<HeifSpec> = {}): HeifSpec => ({ items: [picture(), exif(), xmp()], refs: [['cdsc', 2, 1], ['cdsc', 3, 1]], ...extra });
const slice = (b: Uint8Array, r: { start: number; end: number }): Uint8Array => b.subarray(r.start, r.end);
const refused = (spec: HeifSpec, pattern: RegExp): void => {
  const { bytes } = buildHeifFile(spec);
  const copy = bytes.slice();
  assert.throws(() => strip(bytes), (e: unknown) => e instanceof UnsupportedFormatError && pattern.test(e.message) && /convert/i.test(e.message), 'must be refused');
  assert.deepEqual(bytes, copy, 'the input is never changed');
  assert.equal(verify(bytes).ok, false, 'a file that cannot be followed never passes the check');
};

describe('HEIC / AVIF: cleaning in place', () => {
  it('removes location, dates and names from a HEIC and an AVIF photo without moving or changing the picture', async () => {
    for (const brand of ['heic', 'avif']) {
      const { bytes, ranges } = buildHeifFile(phonePhoto({ brand, items: [picture(1, brand === 'avif' ? 'av01' : 'hvc1'), exif(), xmp()] }));
      const before = await inspect(bytes);
      assert.equal(before.format, brand);
      assert.equal(before.canStripLosslessly, true);
      assert.ok(before.gps && Math.abs(before.gps.latitude - 48.85837) < 1e-4);
      assert.ok(before.findings.some((f) => f.id === 'gps' && f.removable));
      assert.equal(verify(bytes).ok, false);

      const r = strip(bytes);
      assert.equal(r.format, brand);
      assert.equal(r.bytes.length, bytes.length, 'same size: nothing moved');
      assert.deepEqual(slice(r.bytes, ranges.get(1)![0]!), PICTURE, 'picture bytes untouched');
      assert.deepEqual(r.removed.map((x) => x.kind).sort(), ['exif', 'xmp']);
      const v = verify(r.bytes);
      assert.equal(v.ok, true, JSON.stringify(v.problems));
      const after = await inspect(r.bytes);
      assert.equal(after.gps, null);
      assert.deepEqual(after.findings, []);
      assert.deepEqual(after.dimensions, { width: 4032, height: 3024 });
      // The XMP packet is now spaces and the text is gone from the file.
      assert.ok(slice(r.bytes, ranges.get(3)![0]!).every((x) => x === 0x20));
      assert.ok(!Buffer.from(r.bytes).includes('XMP-SERIAL-99'));
    }
  });

  it('changes only the bytes of the hidden information', () => {
    const { bytes, ranges } = buildHeifFile(phonePhoto());
    const out = strip(bytes).bytes;
    const allowed = [...ranges.get(2)!, ...ranges.get(3)!];
    for (let i = 0; i < bytes.length; i++) {
      if (out[i] !== bytes[i]) assert.ok(allowed.some((r) => i >= r.start && i < r.end), `byte ${i} changed outside the Exif and XMP items`);
    }
  });

  it('keeps only the rotation note in the Exif item, or a neutral one on request', () => {
    const { bytes, ranges } = buildHeifFile(phonePhoto({ items: [picture(), exif(2, 6), xmp()] }));
    const r = strip(bytes);
    assert.equal(r.orientation, 6);
    assert.equal(r.orientationKept, true);
    const item = slice(r.bytes, ranges.get(2)![0]!);
    assert.deepEqual([...item.subarray(0, 4)], [0, 0, 0, 0], 'the block starts right after the 4-byte header');
    const s = summarizeExif(item.subarray(4));
    assert.equal(s.orientation, 6);
    assert.equal(s.orientationOnly, true);
    assert.ok(item.subarray(30).every((x) => x === 0), 'the rest of the item is zeros');
    assert.ok(verify(r.bytes).notes.length > 0);

    const dropped = strip(bytes, { keepOrientation: false });
    assert.equal(dropped.orientationKept, false);
    assert.equal(summarizeExif(slice(dropped.bytes, ranges.get(2)![0]!).subarray(4)).orientation, 1);
    assert.equal(verify(dropped.bytes).ok, true);
  });

  it('an Exif item too small for the rotation note becomes zeros', () => {
    const { bytes, ranges } = buildHeifFile({ items: [picture(), { id: 2, type: 'Exif', data: new Uint8Array([0, 0, 0, 0, 0x4d, 0x4d, 0, 42, 1, 2, 3, 4]) }] });
    const r = strip(bytes);
    assert.ok(slice(r.bytes, ranges.get(2)![0]!).every((x) => x === 0));
    assert.equal(verify(r.bytes).ok, true);
  });

  it('cleaning twice changes nothing the second time', () => {
    const once = strip(buildHeifFile(phonePhoto({ items: [picture(), exif(2, 8), xmp()] })).bytes);
    const twice = strip(once.bytes);
    assert.deepEqual(twice.removed, []);
    assert.deepEqual(twice.bytes, once.bytes);
    assert.equal(twice.orientationKept, true, 'the kept rotation note is still reported');
  });

  it('follows items stored in the meta box (idat) and items split into several parts', () => {
    const grid = new Uint8Array([0, 0, 1, 1, 0x0f, 0xc0, 0x0b, 0xd0]);
    const whole = exifItem(richExif({ orientation: 3 }));
    const { bytes, ranges } = buildHeifFile({
      items: [
        { id: 1, type: 'grid', data: grid, method: 1 },
        { id: 2, type: 'hvc1', data: [PICTURE.subarray(0, 40), PICTURE.subarray(40)] },
        { id: 3, type: 'Exif', data: [whole.subarray(0, 10), whole.subarray(10, 50), whole.subarray(50)] },
        { id: 4, type: 'Exif', data: exifItem(richExif()), method: 1 },
      ],
      primary: 1,
      refs: [['dimg', 1, 2], ['cdsc', 3, 1], ['cdsc', 4, 1]],
    });
    const r = strip(bytes);
    assert.equal(r.bytes.length, bytes.length);
    assert.deepEqual(slice(r.bytes, ranges.get(1)![0]!), grid, 'the grid description in idat is untouched');
    assert.deepEqual(concat(ranges.get(2)!.map((x) => slice(r.bytes, x))), PICTURE);
    const joined = concat(ranges.get(3)!.map((x) => slice(r.bytes, x)));
    assert.equal(summarizeExif(joined.subarray(4)).orientationOnly, true, 'the rotation note is written across the parts');
    assert.equal(summarizeExif(joined.subarray(4)).orientation, 3);
    assert.equal(r.removed.filter((x) => x.kind === 'exif').length, 2);
    assert.equal(verify(r.bytes).ok, true);
  });

  it('blanks Content Credentials, unknown boxes, other items, item names and the handler name', async () => {
    const note = utf8('{"taken_by":"Alex Example"}');
    const spec: HeifSpec = {
      items: [{ ...picture(), name: 'IMG_2041 Alex birthday.heic' }, exif(), { id: 5, type: 'mime', contentType: 'application/json', data: note }, { id: 6, type: 'uri ', data: utf8('private note') }],
      refs: [['cdsc', 2, 1]],
      handlerName: 'Alex Phone Camera',
      properties: [box('udes', utf8('\0\0\0\0en\0Alex at home\0\0\0'))],
      metaExtra: [box('uuid', utf8('0123456789abcdef hidden in meta'))],
      beforeData: [c2paUuidBox(c2paStore())],
    };
    const { bytes, ranges } = buildHeifFile(spec);
    assert.ok((await inspect(bytes)).contentCredentials, 'the Content Credentials are seen before cleaning');
    const problems = verify(bytes).problems.map((p) => p.kind);
    for (const kind of ['exif', 'c2pa', 'text', 'unknown']) assert.ok(problems.includes(kind as never), kind);

    const r = strip(bytes);
    assert.equal(r.bytes.length, bytes.length);
    assert.ok(r.removed.some((x) => x.kind === 'c2pa'));
    assert.deepEqual(slice(r.bytes, ranges.get(1)![0]!), PICTURE);
    for (const id of [5, 6]) assert.ok(slice(r.bytes, ranges.get(id)![0]!).every((x) => x === 0), `item ${id} is zeros`);
    const text = Buffer.from(r.bytes).toString('latin1');
    for (const gone of ['Alex', 'IMG_2041', 'hidden in meta', 'private note', 'c2pa', 'manifest']) assert.ok(!text.includes(gone), gone);
    assert.equal(verify(r.bytes).ok, true);
    const after = await inspect(r.bytes);
    assert.equal(after.contentCredentials, null);
    assert.deepEqual(after.findings, []);
  });

  it('zero-fills data that no item uses and cuts off what follows the last box', () => {
    const { bytes, ranges } = buildHeifFile(phonePhoto({ unused: utf8('left over from an edit: 51.5007,-0.1246'), tail: utf8('appended by an app'), afterData: [box('free', utf8('notes')), box('skip', new Uint8Array(12))] }));
    const kinds = verify(bytes).problems.map((p) => p.container);
    assert.ok(kinds.includes('data no part of the picture uses'));
    assert.ok(kinds.includes('after end of image'));
    const r = strip(bytes);
    assert.ok(r.bytes.length < bytes.length, 'padding boxes and bytes at the end are cut off');
    assert.equal(r.bytes.length, ranges.get(3)![0]!.end, 'the file now ends with the data box');
    assert.ok(!Buffer.from(r.bytes).includes('51.5007'));
    assert.deepEqual(slice(r.bytes, ranges.get(1)![0]!), PICTURE);
    assert.equal(verify(r.bytes).ok, true);
  });

  it('keeps the color profile and says so', () => {
    const colr = box('colr', concat([ascii('prof'), iccProfile()]));
    const r = strip(buildHeifFile(phonePhoto({ properties: [colr] })).bytes);
    assert.equal(r.iccKept, true);
    assert.ok(r.notes.some((n) => /color profile/i.test(n)));
    const v = verify(r.bytes);
    assert.equal(v.ok, true);
    assert.ok(v.notes.some((n) => /color profile/i.test(n)));
  });

  it('the check fails when anything is put back', () => {
    const { bytes, ranges } = buildHeifFile(phonePhoto());
    const clean = strip(bytes).bytes;
    const withTag = clean.slice();
    withTag.set(exifItem(buildTiff({ ifd0: [{ tag: 0x0112, type: 3, value: [1] }, { tag: 0x010f, type: 2, value: 'Phone Maker' }] })), ranges.get(2)![0]!.start);
    assert.deepEqual(verify(withTag).problems.map((p) => p.kind), ['exif']);
    const withXmp = clean.slice();
    withXmp.set(utf8('<x:xmpmeta>'), ranges.get(3)![0]!.start);
    assert.deepEqual(verify(withXmp).problems.map((p) => p.kind), ['xmp']);
    assert.equal(verify(concat([clean, new Uint8Array([1])])).ok, false);
  });
});

describe('HEIC / AVIF: files the cleaner refuses', () => {
  it('hidden information that shares its bytes with the picture', () => {
    refused({ items: [picture(), exif()], overlap: { a: 2, b: 1 } }, /shares its bytes/);
  });

  it('an item that points outside the data boxes', () => {
    refused({ items: [picture(), exif()], outside: 2 }, /outside the data boxes/);
  });

  it('an item stored in another file, or in a way that cannot be followed', () => {
    refused({ items: [picture(), { ...exif(), dataRef: 1 }] }, /outside this file/);
    refused({ items: [picture(), { ...exif(), method: 2 }] }, /cannot be followed/);
  });

  it('an image sequence or video', () => {
    refused(phonePhoto({ afterData: [box('moov', new Uint8Array(16))] }), /image sequence/);
  });

  it('a main picture, or a part of it, in a coding this tool does not know', () => {
    refused({ items: [picture(1, 'zzz1'), exif()] }, /does not know/);
    refused({ items: [{ id: 1, type: 'grid', data: new Uint8Array(8), method: 1 }, picture(2, 'jxl1')], primary: 1, refs: [['dimg', 1, 2]] }, /does not know/);
  });

  it('an unknown property that the picture cannot be shown without', () => {
    refused(phonePhoto({ properties: [fullBox('zzzP', 0, new Uint8Array(4))], essential: [2] }), /property/);
    // The same property, not marked as needed, is blanked instead.
    const r = strip(buildHeifFile(phonePhoto({ properties: [fullBox('zzzP', 0, utf8('note'))] })).bytes);
    assert.ok(r.removed.some((x) => x.container.includes('zzzP')));
    assert.equal(verify(r.bytes).ok, true);
  });

  it('an item list in the old form, and a broken file', () => {
    refused(phonePhoto({ oldItemList: true }), /old form/);
    const { bytes } = buildHeifFile(phonePhoto());
    assert.throws(() => strip(bytes.subarray(0, bytes.length - 20)), UnsupportedFormatError);
    assert.throws(() => strip(bytes.subarray(0, 40)), UnsupportedFormatError);
  });
});

describe('HEIC / AVIF: damaged input', () => {
  it('never crashes, never grows the file, and whatever it returns passes the check', () => {
    const { bytes } = buildHeifFile(phonePhoto({ properties: [box('colr', concat([ascii('prof'), iccProfile()]))], beforeData: [c2paUuidBox(c2paStore())] }));
    let seed = 20261211;
    const next = (): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed;
    };
    let cleaned = 0;
    const started = Date.now();
    for (let round = 0; round < 3000; round++) {
      const b = bytes.slice();
      const flips = 1 + (next() % 3);
      for (let k = 0; k < flips; k++) b[next() % b.length] = next() & 255;
      let out: Uint8Array;
      try {
        out = strip(b).bytes;
      } catch (e) {
        assert.ok(e instanceof UnsupportedFormatError, `round ${round}: ${String(e)}`);
        assert.equal(verify(b).ok, false, `round ${round}: a refused file must not pass the check`);
        continue;
      }
      cleaned++;
      assert.ok(out.length <= b.length);
      const v = verify(out);
      assert.equal(v.ok, true, `round ${round}: ${JSON.stringify(v.problems)}`);
    }
    assert.ok(cleaned > 300, `only ${cleaned} of 3000 damaged files were cleaned`);
    assert.ok(Date.now() - started < 20_000);
  });
});

describe('photos converted when picked', () => {
  it('a file named .heic that arrives as JPEG is a converted copy', () => {
    assert.equal(convertedOnPick('IMG_2041.HEIC', 'jpeg'), true);
    assert.equal(convertedOnPick('IMG_2041.heif ', 'jpeg'), true);
    assert.equal(convertedOnPick('IMG_2041.heic', 'heic'), false);
    assert.equal(convertedOnPick('IMG_2041.jpeg', 'jpeg'), false);
    assert.equal(convertedOnPick('heic.png', 'png'), false);
  });
});
