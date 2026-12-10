// Videos (0.2.0): location, device and date metadata in MOV and MP4 files, using the synthetic
// files from helpers/video.ts (not real phone videos).

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { run } from '../src/cli/run.ts';
import { detectFormat } from '../src/lib/format.ts';
import { detectVideo, inspectVideo, parseIso6709, stripVideo, verifyVideo } from '../src/lib/video.ts';
import { android, box, fixed, iphone, text, u16, u32, video } from './helpers/video.ts';

describe('videos', () => {
  it('are told apart from HEIC and AVIF', () => {
    assert.equal(detectVideo(iphone()), 'mov');
    assert.equal(detectVideo(android()), 'mp4');
    assert.equal(detectVideo(box('ftyp', text('heic'), u32(0), text('mif1'), text('heic'))), null);
    assert.equal(detectVideo(box('ftyp', text('avif'), u32(0), text('avif'))), null);
    assert.equal(detectVideo(new Uint8Array(text('not a video at all'))), null);
    assert.equal(detectFormat(iphone()), 'unknown', 'image detection does not claim videos');
  });

  it('reads ISO 6709 positions', () => {
    assert.deepEqual(parseIso6709('+37.3349-122.0090+010.000/'), { latitude: 37.3349, longitude: -122.009, altitude: 10 });
    assert.deepEqual(parseIso6709('-33.8568+151.2153/'), { latitude: -33.8568, longitude: 151.2153 });
    assert.equal(parseIso6709('+95.0000+010.0000/'), null);
    assert.equal(parseIso6709('hello'), null);
  });

  it('finds the location, phone model and date of an iPhone-style video', () => {
    const r = inspectVideo(iphone());
    assert.ok(r);
    assert.equal(r.complete, true);
    assert.deepEqual(r.location, { latitude: 51.5007, longitude: -0.1246, altitude: 12 });
    const kinds = r.items.map((i) => i.kind).sort();
    assert.deepEqual(kinds, ['date', 'device', 'location', 'xmp']);
    assert.equal(r.items.find((i) => i.kind === 'device')?.value, 'iPhone 16 Pro');
    assert.equal(r.locationTrack, false);
  });

  it('finds the location and phone of an Android-style video (©xyz, ©mak, ©mod)', () => {
    const r = inspectVideo(android());
    assert.ok(r);
    assert.deepEqual(r.location, { latitude: 48.8584, longitude: 2.2945 });
    assert.deepEqual(r.items.map((i) => i.value), ['+48.8584+002.2945/', 'Google', 'Pixel 10']);
  });

  it('reads a 3GPP loci box', () => {
    const loci = box('loci', u32(0), u16(0x15c7), text('Home'), [0], [0], fixed(-0.1246), fixed(51.5007), fixed(12));
    const r = inspectVideo(video({ brand: '3gp5', udta: [loci] }));
    assert.ok(r?.location);
    assert.ok(Math.abs(r.location.latitude - 51.5007) < 0.001 && Math.abs(r.location.longitude + 0.1246) < 0.001);
  });

  it('cleans without changing the size, the layout or the picture bytes', () => {
    for (const original of [iphone(), android()]) {
      const before = new Uint8Array(original);
      const result = stripVideo(original);
      assert.deepEqual(original, before, 'the original is not changed');
      assert.equal(result.bytes.length, original.length);
      assert.ok(result.removed.length >= 3);
      const s = new TextDecoder('latin1').decode(result.bytes);
      for (const secret of ['51.5007', '48.8584', 'iPhone 16 Pro', 'Pixel 10', 'location.ISO6709', 'GPSLatitude', 'Google']) assert.ok(!s.includes(secret), secret);
      assert.ok(s.includes('PICTURE-AND-SOUND-BYTES-THAT-MUST-NOT-CHANGE'));
      assert.equal(s.indexOf('mdat'), new TextDecoder('latin1').decode(original).indexOf('mdat'), 'the picture data has not moved');
      const v = verifyVideo(result.bytes);
      assert.equal(v.ok, true, JSON.stringify(v.remaining));
      const again = inspectVideo(result.bytes);
      assert.equal(again?.complete, true);
      assert.equal(again?.items.length, 0);
    }
  });

  it('a location stored in a data track is reported and never called clean', () => {
    for (const file of [video({ trackFormat: 'gpmd' }), video({ trackFormat: 'mebx', trackEntry: [...text('mdta'), ...text('com.apple.quicktime.location.ISO6709')] })]) {
      const r = inspectVideo(file);
      assert.equal(r?.locationTrack, true);
      const result = stripVideo(file);
      assert.equal(result.locationTrack, true);
      assert.equal(verifyVideo(result.bytes).ok, false);
    }
    // a timed-metadata track without location is fine
    assert.equal(inspectVideo(video({ trackFormat: 'mebx', trackEntry: text('com.apple.quicktime.still-image-time') }))?.locationTrack, false);
  });

  it('a damaged file is never half cleaned', () => {
    const bad = iphone().slice(0, 120);
    assert.equal(inspectVideo(bad)?.complete, false);
    assert.throws(() => stripVideo(bad));
    assert.equal(verifyVideo(bad).ok, false);
    assert.throws(() => stripVideo(new Uint8Array(text('not a video at all'))));
  });

  it('survives random damage without throwing in inspect and verify', () => {
    const base = iphone();
    let seed = 7;
    const rnd = (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let i = 0; i < 300; i++) {
      const b = new Uint8Array(base);
      for (let k = 0; k < 4; k++) b[Math.floor(rnd() * b.length)] = Math.floor(rnd() * 256);
      inspectVideo(b);
      verifyVideo(b);
    }
  });
});

describe('videos on the command line', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'safetycatch-photo-video-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const capture = (): { io: { out: (s: string) => void; err: (s: string) => void }; out: string[]; err: string[] } => {
    const out: string[] = [];
    const err: string[] = [];
    return { io: { out: (x) => out.push(x), err: (x) => err.push(x) }, out, err };
  };

  it('inspect, strip and verify a MOV and an MP4 in a folder', async () => {
    writeFileSync(path.join(dir, 'IMG_0001.MOV'), iphone());
    writeFileSync(path.join(dir, 'PXL_0002.mp4'), android());
    const i = capture();
    assert.equal(await run(['inspect', dir], i.io), 0);
    const text = i.out.join('\n');
    assert.match(text, /IMG_0001\.MOV {2}\(MOV,/);
    assert.match(text, /Where it was recorded: 51\.50070, -0\.12460/);
    assert.match(text, /iPhone 16 Pro/);
    assert.match(text, /Pixel 10/);
    assert.equal(i.err.join(''), '', 'videos are no longer "not checked"');

    const v = capture();
    assert.equal(await run(['verify', dir], v.io), 1, 'a folder with location in its videos does not pass');

    const s = capture();
    assert.equal(await run(['strip', dir], s.io), 0, s.err.join('\n'));
    assert.match(s.out.join('\n'), /Saved cleaned copy: .*IMG_0001\.clean\.MOV/);
    assert.match(s.out.join('\n'), /Removed: Where it was recorded/);
    const cleaned = readFileSync(path.join(dir, 'IMG_0001.clean.MOV'));
    assert.equal(cleaned.length, iphone().length);
    const ok = capture();
    assert.equal(await run(['verify', path.join(dir, 'IMG_0001.clean.MOV'), path.join(dir, 'PXL_0002.clean.mp4')], ok.io), 0, ok.out.join('\n'));
  });

  it('a video with a location track is cleaned as far as possible but fails', async () => {
    const file = path.join(dir, 'GOPR0001.MP4');
    writeFileSync(file, video({ brand: 'mp41', trackFormat: 'gpmd' }));
    const s = capture();
    assert.equal(await run(['strip', file, '--json'], s.io), 1);
    const j = JSON.parse(s.out.join('')) as { files: Array<{ verifyVideo?: { ok: boolean } }> };
    assert.equal(j.files[0]?.verifyVideo?.ok, false);
  });
});
