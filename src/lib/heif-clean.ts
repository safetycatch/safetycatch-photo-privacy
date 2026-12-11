// HEIC / AVIF: cleaning in place, and the check that a file is clean.
//
// A HEIC or AVIF photo is a list of "items" (the picture tiles, a preview,
// an Exif block, an XMP packet ...) whose bytes sit in a data box, plus a
// table saying where each item is. Removing an item would move everything
// behind it and every entry of that table, so the cleaner never moves
// anything: it overwrites the hidden information where it lies.
//
//   Exif item            -> a rotation note only (the same one-tag block the
//                           JPEG cleaner writes), the rest zeros
//   XMP item             -> spaces
//   other items that are -> zeros
//   not pictures
//   Content Credentials, -> the box is renamed to "free" and zero-filled
//   other uuid / unknown
//   boxes, unknown
//   properties
//   item names, the      -> "_" for every character / zeros
//   handler name
//   data no item uses    -> zeros
//   empty boxes and any  -> cut off
//   bytes at the end
//
// The file keeps its size (apart from what is cut off at the end) and the
// picture data is not touched, so nothing is re-compressed.
//
// One plan serves both jobs: stripHeif() applies it, verifyHeif() passes only
// when the plan is empty. So a file the cleaner wrote always passes the check.
//
// Safety rules. The cleaner refuses (ParseError), and never half cleans, when:
// the file is an image sequence or video; an item is stored outside this file
// or in a way that cannot be followed; an item lies outside the data boxes;
// hidden information shares bytes with another item; the main picture, or a
// part it is built from, has a coding this tool does not know; or a property
// that a picture cannot be shown without is one this tool does not know.

import { ParseError, ascii, inRange, indexOfZero, put32be, toHex, u16be, u32be } from './bytes.ts';
import { buildOrientationTiff, summarizeExif } from './exif.ts';
import { detectFormat } from './format.ts';
import { type Box, C2PA_UUID, type ItemLocation, isBlank, parseIloc, readBoxes, readTopBoxes } from './heif.ts';
import { fmt, kindLabels, stripText, verifyText } from './messages.ts';
import { formatBytes } from './text.ts';
import type { BlockKind, RemovedItem, StripOptions, StripResult, VerifyProblem, VerifyResult } from './types.ts';

interface Range {
  start: number;
  end: number;
}

interface Item {
  id: number;
  type: string;
  contentType: string;
  /** The item's name inside its "infe" entry (without the closing zero). */
  name: Range;
  /** Where the item's bytes are. */
  ranges: Range[];
}

interface Layout {
  top: Box[];
  /** End of the last whole top-level box; what follows is not part of the photo. */
  boxesEnd: number;
  metaChildren: Box[];
  /** Children of "iprp" other than the property list and its association table. */
  iprpExtra: Box[];
  properties: Box[];
  items: Item[];
  /** Payloads of the boxes that may hold item data (mdat boxes and idat). */
  dataAreas: Range[];
  /** Items the main picture is, or is built from. */
  structural: Set<number>;
  /** 1-based indexes of properties some item cannot be shown without. */
  essential: Set<number>;
}

/** One thing to overwrite. */
interface Edit {
  kind: BlockKind;
  container: string;
  bytes: number;
  apply: (out: Uint8Array) => void;
}

interface Plan {
  layout: Layout;
  edits: Edit[];
  /** Length of the cleaned file. */
  length: number;
  /** Bytes after the last box. */
  tail: number;
  /** Unused bytes inside the data boxes that are not zero. */
  unused: number;
  orientation: number | null;
  orientationKept: number | null;
  iccKept: boolean;
}

/** Coded pictures, and pictures derived from them, that this tool knows how to leave alone. */
const IMAGE_ITEM_TYPES: ReadonlySet<string> = new Set(['hvc1', 'hev1', 'lhv1', 'av01', 'avc1', 'grid', 'iovl', 'iden', 'tmap', 'mski']);
const META_BOXES: ReadonlySet<string> = new Set(['hdlr', 'pitm', 'iloc', 'iinf', 'iref', 'iprp', 'idat', 'dinf', 'grpl']);
/** Item properties that describe how to decode or show the picture. */
const PROPERTY_BOXES: ReadonlySet<string> = new Set([
  'ispe', 'pixi', 'colr', 'hvcC', 'lhvC', 'av1C', 'avcC', 'auxC', 'irot', 'imir', 'clap', 'pasp', 'clli', 'mdcv', 'cclv', 'amve', 'lsel', 'a1op', 'a1lx', 'oinf', 'tols',
]);
const FREE = [0x66, 0x72, 0x65, 0x65];
const UNDERSCORE = 0x5f;
const MAX_BLANKED_ITEMS = 256;
/** "dinf" as every phone writes it: one entry saying "the data is in this file". */
const DINF_SELF = [0, 0, 0, 0x1c, 0x64, 0x72, 0x65, 0x66, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0x0c, 0x75, 0x72, 0x6c, 0x20, 0, 0, 0, 1];

const printable = (s: string): string => s.replace(/[^\x20-\x7e]/g, '?');
const isPadding = (box: Box): boolean => box.type === 'free' || box.type === 'skip';

function isZero(b: Uint8Array, start: number, end: number): boolean {
  for (let i = start; i < end; i++) if (b[i] !== 0) return false;
  return true;
}

function rangesOf(b: Uint8Array, loc: ItemLocation | undefined, idat: Box | undefined): Range[] {
  if (!loc) return []; // an item with no data of its own
  if (loc.dataRef !== 0) throw new ParseError('a part of the picture is stored outside this file', 0);
  const out: Range[] = [];
  for (const ext of loc.extents) {
    let start: number;
    let limit: number;
    if (loc.method === 0) {
      start = loc.base + ext.offset;
      limit = b.length;
    } else if (loc.method === 1 && idat) {
      start = idat.payload + loc.base + ext.offset;
      limit = idat.end;
    } else {
      throw new ParseError('a part of the picture is stored in a way that cannot be followed', 0);
    }
    // A length of zero means "the rest of the file" or "the rest of the box": no phone writes that, so it is not followed.
    if (ext.length <= 0 || !Number.isSafeInteger(start) || start + ext.length > limit) {
      throw new ParseError('a part of the picture is stored in a way that cannot be followed', 0);
    }
    out.push({ start, end: start + ext.length });
  }
  return out;
}

/** Reads the item list. Unlike the reader used for explaining, this one refuses what it cannot fully follow. */
function readItems(b: Uint8Array, iinf: Box, locs: Map<number, ItemLocation>, idat: Box | undefined): Item[] {
  if (!inRange(b, iinf.payload, 6)) throw new ParseError('the list of picture parts is cut short', iinf.offset);
  const items: Item[] = [];
  const seen = new Set<number>();
  const entries = readBoxes(b, iinf.payload + (b[iinf.payload] === 0 ? 6 : 8), iinf.end);
  for (const infe of entries) {
    if (infe.type !== 'infe') throw new ParseError('the list of picture parts holds something else', infe.offset);
    const v = b[infe.payload]!;
    if (v !== 2 && v !== 3) throw new ParseError('the list of picture parts is in an old form', infe.offset);
    let q = infe.payload + 4;
    const idSize = v === 2 ? 2 : 4;
    if (q + idSize + 2 + 4 + 1 > infe.end) throw new ParseError('an entry in the list of picture parts is cut short', infe.offset);
    const id = v === 2 ? u16be(b, q) : u32be(b, q);
    q += idSize + 2; // id, protection index
    const type = ascii(b, q, 4);
    q += 4;
    const nameEnd = indexOfZero(b, q, infe.end);
    if (nameEnd < 0) throw new ParseError('an entry in the list of picture parts is cut short', infe.offset);
    let contentType = '';
    if (type === 'mime') {
      const ctEnd = indexOfZero(b, nameEnd + 1, infe.end);
      contentType = ascii(b, nameEnd + 1, (ctEnd < 0 ? infe.end : ctEnd) - (nameEnd + 1)).toLowerCase();
    }
    if (seen.has(id)) throw new ParseError('two picture parts have the same number', infe.offset);
    seen.add(id);
    items.push({ id, type, contentType, name: { start: q, end: nameEnd }, ranges: rangesOf(b, locs.get(id), idat) });
  }
  for (const id of locs.keys()) if (!seen.has(id)) throw new ParseError('data is listed for a picture part that does not exist', iinf.offset);
  return items;
}

/** The main picture and everything it is built from (tiles, previews, depth and gain maps). */
function readStructure(b: Uint8Array, children: readonly Box[]): Set<number> {
  const ids = new Set<number>();
  const pitm = children.find((x) => x.type === 'pitm');
  if (pitm && inRange(b, pitm.payload, 6)) ids.add(b[pitm.payload] === 0 ? u16be(b, pitm.payload + 4) : inRange(b, pitm.payload, 8) ? u32be(b, pitm.payload + 4) : 0);
  const iref = children.find((x) => x.type === 'iref');
  if (iref && inRange(b, iref.payload, 4)) {
    const wide = b[iref.payload] !== 0;
    const size = wide ? 4 : 2;
    const read = (p: number): number => (wide ? u32be(b, p) : u16be(b, p));
    for (const ref of readBoxes(b, iref.payload + 4, iref.end)) {
      if (ref.payload + size + 2 > ref.end) throw new ParseError('the list of links between picture parts is cut short', ref.offset);
      const from = read(ref.payload);
      const count = u16be(b, ref.payload + size);
      let p = ref.payload + size + 2;
      if (p + count * size > ref.end) throw new ParseError('the list of links between picture parts is cut short', ref.offset);
      // "cdsc" = "this item describes that one": the describing item (Exif, XMP) is not part of the picture.
      if (ref.type !== 'cdsc') ids.add(from);
      for (let i = 0; i < count; i++, p += size) ids.add(read(p));
    }
  }
  return ids;
}

/** 1-based indexes of the properties that some item is marked as not showable without. */
function readEssential(b: Uint8Array, ipma: Box | undefined): Set<number> {
  const out = new Set<number>();
  if (!ipma) return out;
  if (!inRange(b, ipma.payload, 8)) throw new ParseError('the property table is cut short', ipma.offset);
  const version = b[ipma.payload]!;
  const wideIndex = (b[ipma.payload + 3]! & 1) !== 0;
  const entries = u32be(b, ipma.payload + 4);
  let p = ipma.payload + 8;
  for (let e = 0; e < entries; e++) {
    p += version < 1 ? 2 : 4;
    if (p + 1 > ipma.end) throw new ParseError('the property table is cut short', ipma.offset);
    const count = b[p]!;
    p += 1;
    for (let i = 0; i < count; i++) {
      if (p + (wideIndex ? 2 : 1) > ipma.end) throw new ParseError('the property table is cut short', ipma.offset);
      const v = wideIndex ? u16be(b, p) : b[p]!;
      p += wideIndex ? 2 : 1;
      if (wideIndex ? (v & 0x8000) !== 0 : (v & 0x80) !== 0) out.add(wideIndex ? v & 0x7fff : v & 0x7f);
    }
  }
  return out;
}

function readLayout(b: Uint8Array): Layout {
  const { boxes: top, end: boxesEnd } = readTopBoxes(b);
  if (top.some((x) => x.type === 'moov' || x.type === 'moof')) throw new ParseError('this file is an image sequence or a video, not a single photo', 0);
  if (top[0]?.type !== 'ftyp') throw new ParseError('the file does not start with a file type box', 0);
  const metas = top.filter((x) => x.type === 'meta');
  const meta = metas[0];
  if (!meta || metas.length !== 1) throw new ParseError('the file has no single "meta" box', 0);
  if (!inRange(b, meta.payload, 4)) throw new ParseError('the "meta" box is cut short', meta.offset);
  const metaChildren = readBoxes(b, meta.payload + 4, meta.end);
  const one = (type: string): Box | undefined => {
    const found = metaChildren.filter((x) => x.type === type);
    if (found.length > 1) throw new ParseError(`the file has more than one "${type}" box`, found[1]!.offset);
    return found[0];
  };
  const iinf = one('iinf');
  const iloc = one('iloc');
  const idat = one('idat');
  const iprp = one('iprp');
  one('pitm');
  one('iref');
  if (!iinf || !iloc) throw new ParseError('the list of picture parts is missing', meta.offset);
  const items = readItems(b, iinf, parseIloc(b, iloc), idat);
  const iprpChildren = iprp ? readBoxes(b, iprp.payload, iprp.end) : [];
  const ipcos = iprpChildren.filter((x) => x.type === 'ipco');
  const ipmas = iprpChildren.filter((x) => x.type === 'ipma');
  if (ipcos.length > 1 || ipmas.length > 1) throw new ParseError('the file has more than one property list', iprp?.offset ?? 0);
  const properties = ipcos[0] ? readBoxes(b, ipcos[0].payload, ipcos[0].end) : [];
  const dataAreas: Range[] = top.filter((x) => x.type === 'mdat').map((x) => ({ start: x.payload, end: x.end }));
  if (idat) dataAreas.push({ start: idat.payload, end: idat.end });
  return {
    top,
    boxesEnd,
    metaChildren,
    iprpExtra: iprpChildren.filter((x) => x.type !== 'ipco' && x.type !== 'ipma'),
    properties,
    items,
    dataAreas,
    structural: readStructure(b, metaChildren),
    essential: readEssential(b, ipmas[0]),
  };
}

const inside = (r: Range, areas: readonly Range[]): boolean => areas.some((a) => r.start >= a.start && r.end <= a.end);

function itemBytes(b: Uint8Array, ranges: readonly Range[]): Uint8Array {
  let total = 0;
  for (const r of ranges) total += r.end - r.start;
  const out = new Uint8Array(total);
  let o = 0;
  for (const r of ranges) {
    out.set(b.subarray(r.start, r.end), o);
    o += r.end - r.start;
  }
  return out;
}

/** Writes `content` over the item's bytes in order and fills what is left with `pad`. */
function overwrite(out: Uint8Array, ranges: readonly Range[], content: Uint8Array, pad: number): void {
  let k = 0;
  for (const r of ranges) {
    for (let i = r.start; i < r.end; i++) {
      out[i] = k < content.length ? content[k]! : pad;
      k += 1;
    }
  }
}

function exifOrientation(data: Uint8Array): number | null {
  if (data.length < 8) return null;
  const tiffStart = 4 + u32be(data, 0);
  if (tiffStart >= data.length) return null;
  try {
    return summarizeExif(data.subarray(tiffStart)).orientation;
  } catch {
    return null;
  }
}

/** The Exif item the cleaner writes: header offset 0, then a one-tag rotation block. */
function cleanExifItem(orientation: number): Uint8Array {
  const tiff = buildOrientationTiff(orientation);
  const out = new Uint8Array(4 + tiff.length);
  put32be(out, 0, 0);
  out.set(tiff, 4);
  return out;
}

/** True when an Exif item holds only what `cleanExifItem` writes (or nothing at all). */
function exifItemIsClean(data: Uint8Array): boolean {
  if (isZero(data, 0, data.length)) return true;
  const orientation = exifOrientation(data);
  if (orientation === null || orientation < 1 || orientation > 8 || u32be(data, 0) !== 0) return false;
  const want = cleanExifItem(orientation);
  if (data.length < want.length) return false;
  for (let i = 0; i < want.length; i++) if (data[i] !== want[i]) return false;
  return isZero(data, want.length, data.length);
}

type ItemClass = 'image' | 'exif' | 'xmp' | 'other';

function classOf(item: Item): ItemClass {
  if (IMAGE_ITEM_TYPES.has(item.type)) return 'image';
  if (item.type === 'Exif') return 'exif';
  if (item.type === 'mime' && item.contentType.includes('rdf+xml')) return 'xmp';
  return 'other';
}

function isC2paBox(b: Uint8Array, box: Box): boolean {
  return box.type === 'uuid' && inRange(b, box.payload, 16) && toHex(b.subarray(box.payload, box.payload + 16), 16) === C2PA_UUID;
}

const hasIccProfile = (b: Uint8Array, p: Box): boolean => p.type === 'colr' && inRange(b, p.payload, 4) && /^(?:prof|rICC)$/.test(ascii(b, p.payload, 4));

/** Parts of the data boxes that no item uses, as [start, end) ranges. */
function unusedData(layout: Layout): Range[] {
  const used: Range[] = [];
  for (const item of layout.items) used.push(...item.ranges);
  used.sort((a, b) => a.start - b.start);
  const gaps: Range[] = [];
  for (const area of layout.dataAreas) {
    let at = area.start;
    for (const r of used) {
      if (r.end <= at || r.start >= area.end) continue;
      if (r.start > at) gaps.push({ start: at, end: r.start });
      at = Math.max(at, r.end);
      if (at >= area.end) break;
    }
    if (at < area.end) gaps.push({ start: at, end: area.end });
  }
  return gaps;
}

/** Works out everything that has to be overwritten. Throws ParseError when the file cannot be cleaned safely. */
function plan(b: Uint8Array, keepOrientation: boolean): Plan {
  const layout = readLayout(b);
  const edits: Edit[] = [];

  // Every item must lie inside a data box of this file.
  const all: { item: Item; range: Range }[] = [];
  for (const item of layout.items) {
    for (const range of item.ranges) {
      if (!inside(range, layout.dataAreas)) throw new ParseError('a part of the picture lies outside the data boxes', range.start);
      all.push({ item, range });
    }
  }
  const toBlank = layout.items.filter((item) => classOf(item) !== 'image');
  if (toBlank.length > MAX_BLANKED_ITEMS) throw new ParseError('too many metadata parts', 0);
  for (const item of toBlank) {
    if (layout.structural.has(item.id)) {
      throw new ParseError(`the picture uses a part of a kind this tool does not know ("${printable(item.type)}")`, 0);
    }
    for (const r of item.ranges) {
      for (const other of all) {
        if (other.item !== item && other.range.start < r.end && r.start < other.range.end) {
          throw new ParseError('hidden information shares its bytes with another part of the picture', r.start);
        }
      }
    }
  }

  let orientation: number | null = null;
  let orientationKept: number | null = null;
  for (const item of toBlank) {
    const ranges = item.ranges;
    const data = itemBytes(b, ranges);
    const kind = classOf(item);
    if (kind === 'exif') {
      if (exifItemIsClean(data)) {
        const kept = isZero(data, 0, data.length) ? null : exifOrientation(data);
        if (kept !== null && kept !== 1) orientationKept = kept;
        continue;
      }
      const found = exifOrientation(data);
      if (orientation === null) orientation = found;
      // A tiny valid block (rotation note only) is friendlier to photo apps than an empty one. In these formats the
      // rotation that viewers apply is stored with the picture itself, so the note only repeats it.
      const value = keepOrientation && found !== null && found >= 1 && found <= 8 ? found : 1;
      const keep = cleanExifItem(value);
      const fits = keep.length <= data.length;
      if (fits && value !== 1) orientationKept = value;
      edits.push({ kind: 'exif', container: 'HEIF Exif item', bytes: data.length, apply: (out) => overwrite(out, ranges, fits ? keep : new Uint8Array(0), 0) });
    } else if (kind === 'xmp') {
      if (!isBlank(data)) edits.push({ kind: 'xmp', container: 'HEIF XMP item', bytes: data.length, apply: (out) => overwrite(out, ranges, new Uint8Array(0), 0x20) });
    } else if (!isZero(data, 0, data.length)) {
      edits.push({ kind: 'unknown', container: `HEIF "${printable(item.type || '?')}" item`, bytes: data.length, apply: (out) => overwrite(out, ranges, new Uint8Array(0), 0) });
    }
  }

  // Item names ("IMG_1234.jpg", a title ...) and the handler name: free text nobody needs to show the picture.
  let nameBytes = 0;
  const names: Range[] = [];
  for (const item of layout.items) {
    let plain = true;
    for (let i = item.name.start; i < item.name.end; i++) if (b[i] !== UNDERSCORE) plain = false;
    if (!plain) {
      names.push(item.name);
      nameBytes += item.name.end - item.name.start;
    }
  }
  if (names.length > 0) {
    edits.push({
      kind: 'text',
      container: 'HEIF item names',
      bytes: nameBytes,
      apply: (out) => {
        for (const n of names) out.fill(UNDERSCORE, n.start, n.end);
      },
    });
  }
  const hdlr = layout.metaChildren.find((x) => x.type === 'hdlr');
  if (hdlr && hdlr.payload + 24 < hdlr.end && !isZero(b, hdlr.payload + 24, hdlr.end)) {
    const from = hdlr.payload + 24; // version, flags, pre_defined, handler type, three reserved words
    edits.push({ kind: 'text', container: 'HEIF handler name', bytes: hdlr.end - from, apply: (out) => out.fill(0, from, hdlr.end) });
  }
  const dinf = layout.metaChildren.find((x) => x.type === 'dinf');
  if (dinf && !(dinf.end - dinf.payload === DINF_SELF.length && DINF_SELF.every((v, i) => b[dinf.payload + i] === v))) {
    throw new ParseError('the file points to data outside itself', dinf.offset);
  }

  // Boxes. A box that is not needed is renamed to "free" and zero-filled; nothing moves.
  const blankedTop = new Set<Box>();
  const blank = (box: Box, kind: BlockKind, container: string): void => {
    if (isPadding(box) && isZero(b, box.payload, box.end)) return;
    edits.push({
      kind,
      container,
      bytes: box.end - box.offset,
      apply: (out) => {
        out.set(FREE, box.offset + 4);
        out.fill(0, box.payload, box.end);
      },
    });
  };
  layout.top.forEach((box, i) => {
    if ((i === 0 && box.type === 'ftyp') || box.type === 'meta' || box.type === 'mdat') return;
    blankedTop.add(box);
    blank(box, isC2paBox(b, box) ? 'c2pa' : 'unknown', `"${printable(box.type)}" box`);
  });
  for (const box of layout.metaChildren) if (!META_BOXES.has(box.type)) blank(box, 'unknown', `"${printable(box.type)}" box in meta`);
  for (const box of layout.iprpExtra) blank(box, 'unknown', `"${printable(box.type)}" box in the property list`);
  layout.properties.forEach((box, i) => {
    if (PROPERTY_BOXES.has(box.type)) return;
    if (!isPadding(box) && layout.essential.has(i + 1)) {
      throw new ParseError(`the picture cannot be shown without a property this tool does not know ("${printable(box.type)}")`, box.offset);
    }
    blank(box, 'text', `"${printable(box.type)}" property`);
  });

  let unused = 0;
  const gaps = unusedData(layout).filter((g) => !isZero(b, g.start, g.end));
  for (const g of gaps) unused += g.end - g.start;
  if (unused > 0) {
    edits.push({
      kind: 'trailing',
      container: 'data no part of the picture uses',
      bytes: unused,
      apply: (out) => {
        for (const g of gaps) out.fill(0, g.start, g.end);
      },
    });
  }

  // Boxes at the end that are (or are about to become) empty padding are cut off: nothing behind them needs its place.
  let length = layout.boxesEnd;
  for (let i = layout.top.length - 1; i > 0 && blankedTop.has(layout.top[i]!); i--) length = layout.top[i]!.offset;
  return { layout, edits, length, tail: b.length - layout.boxesEnd, unused, orientation, orientationKept, iccKept: layout.properties.some((p) => hasIccProfile(b, p)) };
}

/**
 * Returns a cleaned copy of a HEIC or AVIF photo, the same size as the
 * original minus anything cut off at the end. Throws ParseError when the file
 * is damaged or built in a way the cleaner cannot follow safely.
 */
export function stripHeif(b: Uint8Array, opts: StripOptions = {}): StripResult {
  const format = detectFormat(b);
  if (format !== 'heic' && format !== 'avif') throw new ParseError('not a HEIC or AVIF photo', 0);
  const p = plan(b, opts.keepOrientation !== false);
  const out = new Uint8Array(b.subarray(0, p.layout.boxesEnd));
  const removed: RemovedItem[] = [];
  const notes: string[] = [];
  for (const e of p.edits) {
    e.apply(out);
    removed.push({ kind: e.kind, container: e.container, bytes: e.bytes });
  }
  if (p.orientationKept !== null) notes.push(fmt(stripText.keptOrientation, { value: p.orientationKept }));
  if (p.unused > 0) notes.push(fmt(stripText.removedUnused, { size: formatBytes(p.unused) }));
  if (p.tail > 0) {
    removed.push({ kind: 'trailing', container: 'after end of image', bytes: p.tail });
    notes.push(fmt(stripText.removedTrailing, { size: formatBytes(p.tail), kind: 'unknown data' }));
  }
  if (p.iccKept) notes.push(stripText.keptIccHeif);
  return { format, bytes: out.slice(0, p.length), removed, orientation: p.orientation, orientationKept: p.orientationKept !== null, iccKept: p.iccKept, notes };
}

/**
 * Checks a HEIC or AVIF photo with an allow-list: only boxes, properties and
 * items that a picture needs may hold data; an Exif item may hold the
 * rotation note only. It passes exactly when the cleaner would change
 * nothing. The color profile is always accepted for these formats (it cannot
 * be taken out without changing how the picture looks).
 */
export function verifyHeif(b: Uint8Array): VerifyResult {
  const format = detectFormat(b);
  let p: Plan;
  try {
    p = plan(b, true);
  } catch {
    return { format, ok: false, problems: [{ kind: 'unreadable', container: format.toUpperCase(), message: verifyText.unreadable }], notes: [] };
  }
  const problems: VerifyProblem[] = [];
  for (const e of p.edits) {
    if (e.kind === 'exif') problems.push({ kind: 'exif', container: e.container, message: verifyText.problemExif });
    else if (e.kind === 'trailing') problems.push({ kind: 'trailing', container: e.container, message: fmt(verifyText.problemUnused, { size: formatBytes(e.bytes) }) });
    else problems.push({ kind: e.kind, container: e.container, message: fmt(verifyText.problemBlock, { container: e.container, kind: kindLabels[e.kind] ?? e.kind }) });
  }
  if (p.tail > 0) problems.push({ kind: 'trailing', container: 'after end of image', message: fmt(verifyText.problemTrailing, { size: formatBytes(p.tail) }) });
  const notes: string[] = [];
  if (p.orientationKept !== null) notes.push(verifyText.okWithOrientation);
  if (p.iccKept) notes.push(verifyText.okWithIccHeif);
  return { format, ok: problems.length === 0, problems, notes };
}
