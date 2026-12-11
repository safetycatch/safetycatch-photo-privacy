// Builds small HEIC / AVIF files for tests: ftyp, meta (hdlr, pitm, iinf,
// iloc, iref, iprp, optional idat), optional extra boxes, mdat. The "picture"
// bytes are made up; nothing here can be decoded as an image.

import { ascii, concat } from './jpeg.ts';

export interface HeifItem {
  id: number;
  type: string;
  /** For "mime" items. */
  contentType?: string;
  name?: string;
  /** The item's bytes; several parts are stored as several extents. */
  data: Uint8Array | Uint8Array[];
  /** 0 = in mdat (default), 1 = in idat, 2 = something this tool cannot follow. */
  method?: 0 | 1 | 2;
  dataRef?: number;
}

export interface HeifSpec {
  brand?: string;
  items?: HeifItem[];
  primary?: number;
  /** Links between items: [type, from, to...]. */
  refs?: [string, number, ...number[]][];
  /** Extra boxes in the property list, after ispe. */
  properties?: Uint8Array[];
  /** 1-based property indexes marked "the picture cannot be shown without it" for the primary item. */
  essential?: number[];
  handlerName?: string;
  /** Extra boxes inside meta. */
  metaExtra?: Uint8Array[];
  /** Boxes between meta and mdat. */
  beforeData?: Uint8Array[];
  /** Boxes after mdat. */
  afterData?: Uint8Array[];
  /** Bytes at the start of mdat that no item uses. */
  unused?: Uint8Array;
  /** Bytes after the last box. */
  tail?: Uint8Array;
  /** Make item `a` use the same bytes as item `b`. */
  overlap?: { a: number; b: number };
  /** Point this item at the first bytes of the file instead of the data box. */
  outside?: number;
  /** Write infe entries in the old version 0 form. */
  oldItemList?: boolean;
}

const u16 = (v: number): Uint8Array => new Uint8Array([(v >> 8) & 255, v & 255]);
const u32 = (v: number): Uint8Array => new Uint8Array([(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255]);

export function box(type: string, payload: Uint8Array): Uint8Array {
  return concat([u32(8 + payload.length), ascii(type), payload]);
}

export function fullBox(type: string, version: number, payload: Uint8Array, flags = 0): Uint8Array {
  return box(type, concat([new Uint8Array([version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255]), payload]));
}

/** A Content Credentials box as cameras write it. */
export function c2paUuidBox(store: Uint8Array): Uint8Array {
  const uuid = new Uint8Array([0xd8, 0xfe, 0xc3, 0xd6, 0x1b, 0x0e, 0x48, 0x3c, 0x92, 0x97, 0x58, 0x28, 0x87, 0x7e, 0xc4, 0x81]);
  return box('uuid', concat([uuid, new Uint8Array(4), ascii('manifest\0'), new Uint8Array(8), store]));
}

/** An Exif item's bytes: the 4-byte header, "Exif\0\0", then the TIFF block (as iPhones write it). */
export function exifItem(tiff: Uint8Array): Uint8Array {
  return concat([u32(6), ascii('Exif\0\0'), tiff]);
}

/** Made-up picture bytes that are easy to recognize. */
export function pictureBytes(length = 64, seed = 7): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) out[i] = ((i * 31 + seed * 17) % 251) + 1;
  return out;
}

export interface BuiltHeif {
  bytes: Uint8Array;
  /** Where each item's parts ended up in the file. */
  ranges: Map<number, { start: number; end: number }[]>;
}

export function buildHeifFile(spec: HeifSpec = {}): BuiltHeif {
  const brand = spec.brand ?? 'heic';
  const items = spec.items ?? [{ id: 1, type: brand === 'avif' ? 'av01' : 'hvc1', data: pictureBytes() }];
  const primary = spec.primary ?? items[0]?.id ?? 1;
  const parts = (it: HeifItem): Uint8Array[] => (Array.isArray(it.data) ? it.data : [it.data]);

  const ftyp = box('ftyp', ascii(`${brand}\0\0\0\0mif1${brand}`));
  const hdlr = fullBox('hdlr', 0, concat([new Uint8Array(4), ascii('pict'), new Uint8Array(12), ascii(`${spec.handlerName ?? ''}\0`)]));
  const pitm = fullBox('pitm', 0, u16(primary));
  const infe = (it: HeifItem): Uint8Array =>
    spec.oldItemList
      ? fullBox('infe', 0, concat([u16(it.id), u16(0), ascii(`${it.name ?? ''}\0`), ascii('\0\0')]))
      : fullBox('infe', 2, concat([u16(it.id), u16(0), ascii(it.type), ascii(`${it.name ?? ''}\0`), it.type === 'mime' ? ascii(`${it.contentType ?? ''}\0`) : new Uint8Array(0)]));
  const iinf = fullBox('iinf', 0, concat([u16(items.length), ...items.map(infe)]));
  const iref =
    spec.refs && spec.refs.length > 0
      ? fullBox('iref', 0, concat(spec.refs.map(([type, from, ...to]) => box(type, concat([u16(from), u16(to.length), ...to.map(u16)])))))
      : new Uint8Array(0);
  const ispe = fullBox('ispe', 0, concat([u32(4032), u32(3024)]));
  const ipco = box('ipco', concat([ispe, ...(spec.properties ?? [])]));
  const assoc = [1, ...(spec.essential ?? [])];
  const ipma = fullBox(
    'ipma',
    0,
    concat([u32(1), u16(primary), new Uint8Array([assoc.length]), new Uint8Array(assoc.map((index, i) => (i === 0 ? index : 0x80 | index)))]),
  );
  const iprp = box('iprp', concat([ipco, ipma]));

  // Data: idat holds the method-1 items, mdat the rest.
  const idatParts: Uint8Array[] = [];
  const mdatParts: Uint8Array[] = [spec.unused ?? new Uint8Array(0)];
  const where = new Map<number, { inIdat: boolean; offset: number; length: number }[]>();
  let idatAt = 0;
  let mdatAt = spec.unused?.length ?? 0;
  for (const it of items) {
    const list: { inIdat: boolean; offset: number; length: number }[] = [];
    for (const part of parts(it)) {
      if (it.method === 1) {
        list.push({ inIdat: true, offset: idatAt, length: part.length });
        idatParts.push(part);
        idatAt += part.length;
      } else {
        list.push({ inIdat: false, offset: mdatAt, length: part.length });
        mdatParts.push(part);
        mdatAt += part.length;
      }
    }
    where.set(it.id, list);
  }
  if (spec.overlap) where.set(spec.overlap.a, where.get(spec.overlap.b) ?? []);
  const idat = idatParts.length > 0 ? box('idat', concat(idatParts)) : new Uint8Array(0);

  const makeIloc = (mdatPayload: number): Uint8Array => {
    const rows: Uint8Array[] = [];
    for (const it of items) {
      const list = where.get(it.id) ?? [];
      rows.push(u16(it.id), u16(it.method ?? 0), u16(it.dataRef ?? 0), u16(list.length));
      for (const e of list) rows.push(u32(spec.outside === it.id ? 0 : e.inIdat ? e.offset : mdatPayload + e.offset), u32(e.length));
    }
    // version 1: offset and length 4 bytes, no base offset, no extent index
    return fullBox('iloc', 1, concat([new Uint8Array([0x44, 0x00]), u16(items.length), ...rows]));
  };
  const makeMeta = (mdatPayload: number): Uint8Array => fullBox('meta', 0, concat([hdlr, pitm, iinf, makeIloc(mdatPayload), iref, iprp, idat, ...(spec.metaExtra ?? [])]));
  const before = concat(spec.beforeData ?? []);
  const metaLength = makeMeta(0).length;
  const mdatPayload = ftyp.length + metaLength + before.length + 8;
  const meta = makeMeta(mdatPayload);
  const bytes = concat([ftyp, meta, before, box('mdat', concat(mdatParts)), ...(spec.afterData ?? []), spec.tail ?? new Uint8Array(0)]);

  // Where idat's payload is, for the ranges handed back to tests.
  const idatPayload = ftyp.length + metaLength - idat.length - concat(spec.metaExtra ?? []).length + 8;
  const ranges = new Map<number, { start: number; end: number }[]>();
  for (const [id, list] of where) {
    ranges.set(
      id,
      list.map((e) => {
        const start = spec.outside === id ? 0 : e.inIdat ? idatPayload + e.offset : mdatPayload + e.offset;
        return { start, end: start + e.length };
      }),
    );
  }
  return { bytes, ranges };
}
