// 0.4: the video allow-list. Boxes a player does not need, at the top of the file, inside "moov" and inside a
// track, are reported and blanked; a file whose picture data lies inside such a box is refused; more kinds of
// location track and any text track keep the check from passing. Synthetic files only (helpers/video.ts).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { VIDEO_REFUSED, inspectVideo, stripVideo, verifyVideo } from '../src/lib/video.ts';
import { box, text, u32, video } from './helpers/video.ts';

const latin = (b: Uint8Array): string => new TextDecoder('latin1').decode(b);
const UNKNOWN_UUID = [0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff, 0x00];
const SPHERICAL = [0xff, 0xcc, 0x82, 0x63, 0xf8, 0x55, 0x4a, 0x93, 0x88, 0x14, 0x58, 0x7a, 0x02, 0x52, 0x1f, 0xdd];

describe('video allow-list', () => {
  it('a plain video is left byte for byte as it was, and passes', () => {
    const plain = video({ brand: 'mp42' });
    const r = inspectVideo(plain);
    assert.deepEqual(r?.items, []);
    assert.deepEqual(stripVideo(plain).bytes, plain);
    assert.equal(verifyVideo(plain).ok, true);
  });

  it('reports and blanks unknown top-level boxes, a maker uuid box and padding that holds data', () => {
    const file = video({
      brand: 'mp42',
      top: [box('sefd', text('SAMSUNG-TRAILER-DATA')), box('gps0', text('GPSLOG 48.0001,2.0001')), box('uuid', UNKNOWN_UUID, text('MAKER-PROFILE-DATA')), box('free', text('GPS 48.0,2.0'))],
    });
    const r = inspectVideo(file);
    assert.ok(r);
    assert.equal(r.complete, true);
    assert.deepEqual(r.items.map((i) => i.kind), ['hidden', 'location', 'hidden', 'hidden']);
    assert.equal(verifyVideo(file).ok, false, 'the original does not pass');
    const s = stripVideo(file);
    assert.equal(s.bytes.length, file.length);
    assert.equal(s.removed.length, 4);
    const out = latin(s.bytes);
    for (const secret of ['SAMSUNG-TRAILER', 'GPSLOG', '48.0001', 'MAKER-PROFILE', 'GPS 48.0', 'sefd', 'gps0']) assert.ok(!out.includes(secret), secret);
    assert.ok(out.includes('PICTURE-AND-SOUND-BYTES-THAT-MUST-NOT-CHANGE'));
    assert.equal(out.indexOf('mdat'), latin(file).indexOf('mdat'));
    const v = verifyVideo(s.bytes);
    assert.equal(v.ok, true, JSON.stringify(v.remaining));
  });

  it('does the same inside moov and inside a track', () => {
    const file = video({ inMoov: [box('AllF', u32(1)), box('free', text('CAMERA-SERIAL-12345'))], inTrak: [box('gsen', text('SENSOR-LOG'))] });
    const r = inspectVideo(file);
    assert.deepEqual(r?.items.map((i) => i.where), ['moov/trak/gsen', 'moov/AllF', 'moov/free (padding that holds data)']);
    const s = stripVideo(file);
    const out = latin(s.bytes);
    assert.ok(!out.includes('CAMERA-SERIAL') && !out.includes('SENSOR-LOG'));
    assert.equal(verifyVideo(s.bytes).ok, true);
  });

  it('keeps empty padding, the "wide" box and the 360-degree box', () => {
    const file = video({ top: [box('free', new Array(32).fill(0)), box('wide'), box('skip')], inTrak: [box('uuid', SPHERICAL, text('<rdf:SphericalVideo/>'))] });
    assert.deepEqual(inspectVideo(file)?.items, []);
    assert.deepEqual(stripVideo(file).bytes, file);
  });

  it('refuses a file whose chunk offsets point into a box that would be blanked', () => {
    const file = video({ top: [box('free', text('SAMPLE-DATA-KEPT-IN-PADDING'))], chunkOffsets: (firstTop) => [firstTop + 8] });
    assert.equal(inspectVideo(file)?.complete, true);
    assert.throws(() => stripVideo(file), (e: unknown) => e instanceof Error && e.message === VIDEO_REFUSED);
  });

  it('cleans normally when the chunk offsets point into mdat', () => {
    const base = video({ top: [box('free', text('NOTE-IN-PADDING'))], chunkOffsets: () => [0] });
    const mdat = latin(base).indexOf('mdat');
    const file = video({ top: [box('free', text('NOTE-IN-PADDING'))], chunkOffsets: () => [mdat + 4] });
    const s = stripVideo(file);
    assert.ok(!latin(s.bytes).includes('NOTE-IN-PADDING'));
    assert.equal(verifyVideo(s.bytes).ok, true);
  });

  it('a compressed movie header is "could not read", never "nothing found"', () => {
    const file = video({ inMoov: [box('cmov', text('zzzz'))] });
    assert.equal(inspectVideo(file)?.complete, false);
    assert.throws(() => stripVideo(file));
    assert.equal(verifyVideo(file).ok, false);
  });
});

describe('more location tracks, and text tracks', () => {
  it('drone, Sony and dash-cam data tracks are location tracks', () => {
    for (const fmt of [['dj', 'md'], ['rt', 'md'], ['db', 'gi'], ['fd', 'sc'], ['ma', 'rl'], ['ss', 'md']].map((p) => p.join(''))) {
      const file = video({ trackFormat: fmt });
      assert.equal(inspectVideo(file)?.locationTrack, true, fmt);
      assert.equal(verifyVideo(stripVideo(file).bytes).ok, false, fmt);
    }
  });

  it('timed text metadata is a location track, except the Motion Photo tracks of Android phones', () => {
    assert.equal(inspectVideo(video({ trackFormat: 'mett', trackEntry: [...new Array(8).fill(0), ...text('application/gps-log')] }))?.locationTrack, true);
    const motion = inspectVideo(video({ trackFormat: 'mett', trackEntry: [...new Array(8).fill(0), ...text('application/motionphoto-highlights')] }));
    assert.equal(motion?.locationTrack, false);
    assert.deepEqual(motion?.items, []);
  });

  it('a text or subtitle track is reported, is not removed, and keeps the check from passing', () => {
    const file = video({ trackFormat: 'tx3g' });
    const r = inspectVideo(file);
    assert.deepEqual(r?.items.map((i) => i.kind), ['text-track']);
    assert.equal(r?.locationTrack, false);
    const s = stripVideo(file);
    assert.deepEqual(s.removed, []);
    assert.deepEqual(s.bytes, file);
    assert.equal(verifyVideo(s.bytes).ok, false);
  });

  it('ordinary picture and sound tracks are quiet', () => {
    for (const fmt of ['avc1', 'hvc1', 'mp4a']) assert.deepEqual(inspectVideo(video({ trackFormat: fmt }))?.items, [], fmt);
  });
});

describe('random damage with the new boxes', () => {
  it('never throws in inspect and verify', () => {
    const base = video({ top: [box('sefd', text('TRAILER')), box('free', text('DATA'))], inTrak: [box('gsen', text('LOG'))], chunkOffsets: () => [40, 80] });
    let seed = 11;
    const rnd = (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let i = 0; i < 400; i++) {
      const b = new Uint8Array(base);
      for (let k = 0; k < 4; k++) b[Math.floor(rnd() * b.length)] = Math.floor(rnd() * 256);
      inspectVideo(b);
      verifyVideo(b);
      try {
        const s = stripVideo(b);
        assert.equal(s.bytes.length, b.length);
      } catch {
        // refused: fine, as long as nothing was half cleaned
      }
    }
  });
});
