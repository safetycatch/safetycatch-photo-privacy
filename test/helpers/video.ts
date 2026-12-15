// Synthetic MOV and MP4 files for the video tests and the browser smoke test. Built following
// the QuickTime File Format (Apple) and ISO/IEC 14496-12 layouts; they are not real phone
// videos, and the picture data is a placeholder.

const enc = new TextEncoder();
export const u32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
export const u16 = (n: number): number[] => [(n >>> 8) & 255, n & 255];

export function box(type: string, ...parts: Array<Uint8Array | number[]>): Uint8Array {
  const body = parts.flatMap((p) => Array.from(p));
  const t = Array.from(type, (c) => c.charCodeAt(0) & 255);
  return new Uint8Array([...u32(8 + body.length), ...t, ...body]);
}
export const text = (s: string): number[] => Array.from(enc.encode(s));
export const qtText = (s: string): number[] => [...u16(enc.encode(s).length), ...u16(0x15c7), ...text(s)];
const dataBox = (s: string): Uint8Array => box('data', u32(1), u32(0), text(s));
const itemBox = (index: number, value: string): Uint8Array => {
  const d = dataBox(value);
  return new Uint8Array([...u32(8 + d.length), ...u32(index), ...d]);
};
export const fixed = (v: number): number[] => u32(Math.round(v * 65536) >>> 0);

const PICTURE = text('PICTURE-AND-SOUND-BYTES-THAT-MUST-NOT-CHANGE');

interface Build {
  brand?: string;
  udta?: Uint8Array[];
  meta?: boolean;
  trackFormat?: string;
  trackEntry?: number[];
  xmp?: boolean;
  /** Extra boxes after "moov" at the top of the file. */
  top?: Uint8Array[];
  /** Extra boxes inside "moov". */
  inMoov?: Uint8Array[];
  /** Extra boxes inside the track. */
  inTrak?: Uint8Array[];
  /** Entries of a chunk offset table ("stco"), or a function of the offset of the first extra top box. */
  chunkOffsets?: (firstTop: number) => number[];
}

export function video(o: Build = {}): Uint8Array {
  const ftyp = box('ftyp', text(o.brand ?? 'qt  '), u32(0), text(o.brand ?? 'qt  '));
  const mvhd = box('mvhd', new Array(100).fill(0));
  const stsdEntry = box(o.trackFormat ?? 'avc1', o.trackEntry ?? new Array(20).fill(0));
  const stsd = box('stsd', u32(0), u32(1), stsdEntry);
  const build = (offsets: number[] | null): Uint8Array => {
    const stbl = offsets === null ? box('stbl', stsd) : box('stbl', stsd, box('stco', u32(0), u32(offsets.length), offsets.flatMap(u32)));
    return box('trak', box('tkhd', new Array(84).fill(0)), box('mdia', box('mdhd', new Array(24).fill(0)), box('minf', stbl)), ...(o.inTrak ?? []));
  };
  const assemble = (trak: Uint8Array): { out: Uint8Array; firstTop: number } => {
  const parts: Uint8Array[] = [mvhd, trak, ...(o.inMoov ?? [])];
  if (o.udta !== undefined) parts.push(box('udta', ...o.udta));
  if (o.meta === true) {
    const hdlr = box('hdlr', u32(0), u32(0), text('mdta'), new Array(12).fill(0), [0]);
    const keyEntry = (k: string): number[] => [...u32(8 + k.length), ...text('mdta'), ...text(k)];
    const keys = box('keys', u32(0), u32(3), keyEntry('com.apple.quicktime.location.ISO6709'), keyEntry('com.apple.quicktime.model'), keyEntry('com.apple.quicktime.creationdate'));
    const ilst = box('ilst', itemBox(1, '+51.5007-000.1246+012.000/'), itemBox(2, 'iPhone 16 Pro'), itemBox(3, '2026-11-30T09:15:00+0000'));
    parts.push(box('meta', hdlr, keys, ilst));
  }
  const moov = box('moov', ...parts);
  const extra = o.xmp === true ? [box('uuid', [0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8, 0x9c, 0x71, 0x99, 0x94, 0x91, 0xe3, 0xaf, 0xac], text('<x:xmpmeta><exif:GPSLatitude>51,30N</exif:GPSLatitude></x:xmpmeta>'))] : [];
  const mdat = box('mdat', PICTURE);
  const all = [ftyp, moov, ...extra, ...(o.top ?? []), mdat];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let o2 = 0;
  for (const p of all) {
    out.set(p, o2);
    o2 += p.length;
  }
  return { out, firstTop: ftyp.length + moov.length + extra.reduce((n, p) => n + p.length, 0) };
  };
  if (o.chunkOffsets === undefined) return assemble(build(null)).out;
  // the table has a fixed size, so a first pass with zeros gives the final layout
  const probe = assemble(build(o.chunkOffsets(0)));
  return assemble(build(o.chunkOffsets(probe.firstTop))).out;
}

export const iphone = (): Uint8Array => video({ meta: true, xmp: true });
export const android = (): Uint8Array => video({ brand: 'mp42', udta: [box('©xyz', qtText('+48.8584+002.2945/')), box('©mak', qtText('Google')), box('©mod', qtText('Pixel 10'))] });
