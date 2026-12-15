// Videos (MOV and MP4, such as phone videos and the video half of a Live Photo).
//
// Phones store where a video was recorded in the movie's metadata: Apple in the QuickTime
// "mdta" key com.apple.quicktime.location.ISO6709 (moov/meta), Android and others in a
// "©xyz" or 3GPP "loci" box in moov/udta, editors in XMP. All of these live in "udta",
// "meta" and XMP "uuid" boxes, which players do not need.
//
// Cleaning never re-encodes or moves anything: each such box is renamed to "free" and its
// contents are overwritten with zeros, so every size and offset in the file stays the same
// and the picture and sound bytes are not touched. A location stored in a data track
// (GoPro "gpmd", "camm", or Apple timed metadata that carries a location) is part of the
// recording itself; it cannot be removed this way, so such files are reported and never
// called clean.
//
// 0.4: an allow-list, as for photos. At the top of the file, inside "moov" and inside each
// track, only the boxes a player needs are kept. Any other box there (cameras write GPS logs
// and maker data into boxes such as "gps0", "gdat", "sefd" or their own "uuid" boxes, and into
// "free" and "skip" padding) is reported and blanked. Before anything is blanked, the chunk
// offset tables are read: if picture or sound data is stored inside a box that would be
// blanked, the file is refused instead of being damaged. Box names are from the ExifTool
// QuickTime tag list (https://exiftool.org/TagNames/QuickTime.html).

import { ParseError, ascii, decodeUtf8, u16be, u32be, u64be } from './bytes.ts';

export type VideoFormat = 'mov' | 'mp4';

const MP4_BRANDS = /^(?:isom|iso[2-9]|mp41|mp42|avc1|hvc1|M4V |M4VH|M4VP|3gp[4-9]|3g2[a-c]|mmp4|MSNV|dash|f4v |XAVC|MP4 )$/;

/** "mov" or "mp4" when the bytes are a QuickTime / ISO base media video, else null. HEIF and AVIF are not videos here. */
export function detectVideo(b: Uint8Array): VideoFormat | null {
  if (b.length < 16 || ascii(b, 4, 4) !== 'ftyp') return null;
  const size = Math.min(u32be(b, 0), b.length, 1024);
  const brands = [ascii(b, 8, 4)];
  for (let o = 16; o + 4 <= size; o += 4) brands.push(ascii(b, o, 4));
  if (brands.some((x) => /^(?:heic|heix|hevc|hevx|heim|heis|hevm|hevs|mif1|msf1|mif2|miaf|avif|avis)$/.test(x)) && !brands.some((x) => x === 'qt  ' || MP4_BRANDS.test(x))) return null;
  if (brands[0] === 'qt  ') return 'mov';
  if (brands.some((x) => MP4_BRANDS.test(x))) return 'mp4';
  if (brands.includes('qt  ')) return 'mov';
  return null;
}

type VideoItemKind = 'location' | 'device' | 'date' | 'xmp' | 'metadata' | 'hidden' | 'location-track' | 'text-track';

export interface VideoItem {
  kind: VideoItemKind;
  /** Box path, e.g. "moov/udta/©xyz" or "moov/meta (com.apple.quicktime.make)". */
  where: string;
  /** Readable value when there is one (never longer than 200 characters). */
  value?: string;
}

export interface VideoLocation {
  latitude: number;
  longitude: number;
  altitude?: number;
}

export interface VideoReport {
  format: VideoFormat;
  /** True when every box of the file could be read. */
  complete: boolean;
  items: VideoItem[];
  location: VideoLocation | null;
  /** A data track that carries location: cannot be removed by cleaning. */
  locationTrack: boolean;
  errors: string[];
}

interface Box {
  type: string;
  start: number;
  /** First byte after the header. */
  payload: number;
  end: number;
  /** Header length: 8, or 16 for a 64-bit size. */
  header: number;
}

const MAX_BOXES = 100_000;
const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf']);
const XMP_UUID = 'be7acfcb97a942e89c71999491e3afac';
const META_BOXES = new Set(['udta', 'meta']);

function readBoxes(b: Uint8Array, from: number, to: number, out: Box[], errors: string[]): Box[] {
  const boxes: Box[] = [];
  let o = from;
  while (o + 8 <= to) {
    if (out.length >= MAX_BOXES) {
      errors.push('too many boxes');
      break;
    }
    let size = u32be(b, o);
    const type = ascii(b, o + 4, 4);
    let header = 8;
    if (size === 1) {
      if (o + 16 > to) {
        errors.push(`truncated box header at ${o}`);
        break;
      }
      size = u64be(b, o + 8);
      header = 16;
    } else if (size === 0) {
      size = to - o;
    }
    if (size < header || o + size > to) {
      errors.push(`box "${type}" at ${o} runs past its container`);
      break;
    }
    const box = { type, start: o, payload: o + header, end: o + size, header };
    boxes.push(box);
    out.push(box);
    o += size;
  }
  if (o !== to && errors.length === 0 && to - o >= 8) errors.push(`unreadable bytes at ${o}`);
  return boxes;
}

/** Where the child boxes of a "meta" box start: QuickTime meta has none of the ISO version/flags field. */
function metaChildren(b: Uint8Array, box: Box): number {
  if (box.payload + 12 <= box.end && u32be(b, box.payload) === 0 && ascii(b, box.payload + 8, 4) === 'hdlr') return box.payload + 4;
  return box.payload;
}

const clip = (s: string): string => s.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 200);

/** "+37.3349-122.0090+010.000/" (ISO 6709, decimal degrees) to a position. */
export function parseIso6709(s: string): VideoLocation | null {
  const m = /^([+-]\d{1,2}(?:\.\d+)?)([+-]\d{1,3}(?:\.\d+)?)([+-]\d+(?:\.\d+)?)?/.exec(s.trim());
  if (m === null) return null;
  const latitude = Number(m[1]);
  const longitude = Number(m[2]);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  const loc: VideoLocation = { latitude, longitude };
  if (m[3] !== undefined) loc.altitude = Number(m[3]);
  return loc;
}

function kindOfKey(key: string): VideoItemKind {
  const k = key.toLowerCase();
  if (/location|xyz|gps/.test(k)) return 'location';
  if (/make|model|software|manufacturer|android\.version|lens|camera|device|encoder|©swr|©mak|©mod/.test(k)) return 'device';
  if (/date|time|©day/.test(k)) return 'date';
  return 'metadata';
}

/** Value of an ilst item: the payload of its first "data" box, as text. */
function ilstValue(b: Uint8Array, item: Box): string | undefined {
  const all: Box[] = [];
  const errs: string[] = [];
  for (const d of readBoxes(b, item.payload, item.end, all, errs)) {
    if (d.type !== 'data' || d.payload + 8 > d.end) continue;
    const type = u32be(b, d.payload) & 0xffffff;
    if (type === 1 || type === 0) return clip(decodeUtf8(b.subarray(d.payload + 8, Math.min(d.end, d.payload + 8 + 400))));
  }
  return undefined;
}

/** Look inside one udta or meta box and describe what it holds. */
function describeMeta(b: Uint8Array, box: Box, path: string, report: VideoReport, all: Box[]): void {
  const errors = report.errors;
  const children = readBoxes(b, box.type === 'meta' ? metaChildren(b, box) : box.payload, box.end, all, errors);
  const keys: string[] = [];
  for (const c of children) {
    const where = `${path}/${c.type}`;
    if (c.type === 'keys' && c.payload + 8 <= c.end) {
      const count = u32be(b, c.payload + 4);
      let o = c.payload + 8;
      for (let i = 0; i < count && i < 10_000 && o + 8 <= c.end; i++) {
        const size = u32be(b, o);
        if (size < 8 || o + size > c.end) break;
        keys.push(clip(ascii(b, o + 8, Math.min(size - 8, 200))));
        o += size;
      }
    } else if (c.type === 'ilst') {
      for (const item of readBoxes(b, c.payload, c.end, all, errors)) {
        const index = u32be(b, item.start + 4);
        const key = index >= 1 && index <= keys.length ? (keys[index - 1] ?? '') : item.type;
        const value = ilstValue(b, item);
        const kind = kindOfKey(key);
        const entry: VideoItem = { kind, where: `${path} (${key})` };
        if (value !== undefined && value !== '') entry.value = value;
        report.items.push(entry);
        if (kind === 'location' && value !== undefined) report.location ??= parseIso6709(value);
      }
    } else if (c.type === '©xyz' && c.payload + 4 <= c.end) {
      // QuickTime user data text: 16-bit length, 16-bit language, text
      const len = u16be(b, c.payload);
      const value = clip(decodeUtf8(b.subarray(c.payload + 4, Math.min(c.end, c.payload + 4 + len))));
      report.items.push({ kind: 'location', where, value });
      report.location ??= parseIso6709(value);
    } else if (c.type === 'loci' && c.payload + 6 <= c.end) {
      // 3GPP location: version/flags, language, name (zero-terminated), role, then 16.16 fixed longitude, latitude, altitude
      let o = c.payload + 6;
      while (o < c.end && b[o] !== 0) o++;
      o += 2;
      if (o + 12 <= c.end) {
        const fixed = (p: number): number => (u32be(b, p) | 0) / 65536;
        const loc: VideoLocation = { longitude: fixed(o), latitude: fixed(o + 4), altitude: fixed(o + 8) };
        report.items.push({ kind: 'location', where, value: `${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)}` });
        report.location ??= loc;
      } else {
        report.items.push({ kind: 'location', where });
      }
    } else if (c.type === 'XMP_') {
      report.items.push({ kind: 'xmp', where });
    } else if (c.type === 'meta') {
      describeMeta(b, c, where, report, all);
    } else if (c.type === 'hdlr' || c.type === 'free' || c.type === 'skip') {
      // structure only
    } else if (c.type.startsWith('©')) {
      const len = c.payload + 4 <= c.end ? u16be(b, c.payload) : 0;
      const value = clip(decodeUtf8(b.subarray(c.payload + 4, Math.min(c.end, c.payload + 4 + len))));
      const kind = kindOfKey(c.type);
      report.items.push(value === '' ? { kind, where } : { kind, where, value });
    } else {
      report.items.push({ kind: 'metadata', where });
    }
  }
}

/** Sample entry formats of data tracks that carry a position (GoPro, Google camera motion, Sony, DJI, dash cams). */
const GPS_TRACK_FORMATS = new Set(['gpmd', 'camm', 'rtmd', 'djmd', 'dbgi', 'fdsc', 'marl', 'ssmd']);
/** Text and subtitle tracks: drones and dash cams write the position into them as text. */
const TEXT_TRACK_FORMATS = new Set(['text', 'tx3g', 'sbtl', 'stpp', 'wvtt', 'c608', 'c708']);

/** Boxes a player needs, per level. Everything else at these levels is treated as hidden data. */
const KEEP = {
  top: new Set(['ftyp', 'styp', 'moov', 'mdat', 'moof', 'mfra', 'sidx', 'ssix', 'prft', 'wide']),
  moov: new Set(['mvhd', 'trak', 'mvex', 'iods', 'clip', 'ctab']),
  trak: new Set(['tkhd', 'mdia', 'edts', 'tref', 'tapt', 'load', 'imap', 'clip', 'matt', 'kmat', 'txas', 'trgr']),
} as const;
type Level = keyof typeof KEEP | 'deep';
/** Top-level boxes known to hold a position log. */
const GPS_BOXES = new Set(['gps0', 'gdat', 'gps ', 'GPS ']);
/** Google spherical-video box: tells a player how to show a 360-degree picture. Kept. */
const SPHERICAL_UUID = 'ffcc8263f8554a938814587a02521fdd';
const MAX_OFFSETS = 20_000_000;

function isEmptyFree(b: Uint8Array, box: Box): boolean {
  for (let i = box.payload; i < box.end; i++) if (b[i] !== 0) return false;
  return true;
}

interface Walk {
  report: VideoReport;
  /** Boxes to blank when cleaning: udta and meta, XMP and other uuid boxes, unknown boxes, used padding. */
  removable: Box[];
  /** True when a chunk offset table points into a box that would be blanked: cleaning must refuse. */
  blocked: boolean;
}

function walk(b: Uint8Array, format: VideoFormat): Walk {
  const report: VideoReport = { format, complete: true, items: [], location: null, locationTrack: false, errors: [] };
  const removable: Box[] = [];
  const all: Box[] = [];
  const offsets: number[] = [];
  const visit = (from: number, to: number, path: string, level: Level): void => {
    for (const box of readBoxes(b, from, to, all, report.errors)) {
      const where = path === '' ? box.type : `${path}/${box.type}`;
      const shown = clip(where).replace(/[^\x20-\x7e\u00a9]/g, '?');
      if (META_BOXES.has(box.type)) {
        if (!isEmptyFree(b, box)) {
          removable.push(box);
          describeMeta(b, box, where, report, all);
        }
      } else if (box.type === 'uuid') {
        const id = box.payload + 16 <= box.end ? Array.from(b.subarray(box.payload, box.payload + 16), (x) => x.toString(16).padStart(2, '0')).join('') : '';
        if (id === XMP_UUID) {
          removable.push(box);
          report.items.push({ kind: 'xmp', where: `${where} (XMP)` });
        } else if (id !== SPHERICAL_UUID && level !== 'deep' && !isEmptyFree(b, box)) {
          // a maker's own box (Sony profile, Content Credentials, anything else): never needed to play the video
          removable.push(box);
          report.items.push({ kind: 'hidden', where: `${shown} (${id === '' ? 'short' : id.slice(0, 8)})` });
        }
      } else if (box.type === 'free' || box.type === 'skip') {
        // padding is empty by definition; cameras (Kodak, DJI, Canon, dash cams) store data in it
        if (level !== 'deep' && !isEmptyFree(b, box)) {
          removable.push(box);
          report.items.push({ kind: 'hidden', where: `${shown} (padding that holds data)` });
        }
      } else if (box.type === 'cmov' && level === 'moov') {
        report.errors.push('the movie header is compressed, which this tool cannot read');
      } else if (level !== 'deep' && !KEEP[level].has(box.type)) {
        removable.push(box);
        report.items.push({ kind: GPS_BOXES.has(box.type) ? 'location' : 'hidden', where: shown });
      } else if ((box.type === 'stco' || box.type === 'co64') && box.payload + 8 <= box.end) {
        const wide = box.type === 'co64';
        const step = wide ? 8 : 4;
        const count = Math.min(u32be(b, box.payload + 4), Math.floor((box.end - box.payload - 8) / step));
        for (let i = 0, o = box.payload + 8; i < count && offsets.length < MAX_OFFSETS; i++, o += step) offsets.push(wide ? u64be(b, o) : u32be(b, o));
      } else if (box.type === 'stsd' && box.payload + 8 <= box.end) {
        // sample descriptions: look for data tracks that carry a position
        let o = box.payload + 8;
        const count = u32be(b, box.payload + 4);
        for (let i = 0; i < count && i < 64 && o + 8 <= box.end; i++) {
          const size = u32be(b, o);
          if (size < 8 || o + size > box.end) break;
          const fmt = ascii(b, o + 4, 4);
          const entry = b.subarray(o, o + size);
          const entryText = fmt === 'mebx' || fmt === 'mett' ? ascii(entry, 0, entry.length) : '';
          const timedLocation = fmt === 'mebx' && /location/i.test(entryText);
          // "mett" is timed text metadata of any kind; the Motion Photo tracks of Android phones are known and hold no place
          const otherTimed = fmt === 'mett' && !/motionphoto/i.test(entryText);
          if (GPS_TRACK_FORMATS.has(fmt) || timedLocation || otherTimed) {
            report.locationTrack = true;
            report.items.push({ kind: 'location-track', where: `${where} (${fmt})` });
          } else if (TEXT_TRACK_FORMATS.has(fmt)) {
            report.items.push({ kind: 'text-track', where: `${where} (${fmt})` });
          }
          o += size;
        }
      } else if (CONTAINERS.has(box.type)) {
        visit(box.payload, box.end, where, box.type === 'moov' && level === 'top' ? 'moov' : box.type === 'trak' && level === 'moov' ? 'trak' : 'deep');
      }
    }
  };
  let blocked = false;
  try {
    visit(0, b.length, '', 'top');
    for (const at of offsets) {
      if (removable.some((box) => at >= box.start && at < box.end)) {
        blocked = true;
        break;
      }
    }
  } catch (e) {
    report.errors.push(e instanceof ParseError || e instanceof RangeError ? e.message : String(e));
  }
  if (report.errors.length > 0) report.complete = false;
  return { report, removable, blocked };
}

/** What a video reveals. Never throws. */
export function inspectVideo(b: Uint8Array): VideoReport | null {
  const format = detectVideo(b);
  return format === null ? null : walk(b, format).report;
}

/** Why a readable video is not cleaned. */
export const VIDEO_REFUSED = 'This video keeps picture or sound data inside a box that would be blanked, so it was not changed. Share an exported copy instead.';

export interface VideoStripResult {
  format: VideoFormat;
  bytes: Uint8Array;
  /** What was found and blanked. */
  removed: VideoItem[];
  /** Location kept in a data track (cannot be removed here). */
  locationTrack: boolean;
}

/**
 * A copy with every udta, meta, XMP, maker and unknown box renamed to "free" and zero-filled, and used padding
 * zero-filled. Sizes and offsets do not change. Throws ParseError for a damaged file, and for a file whose picture
 * or sound data lies inside a box that would be blanked (never "half cleaned", never a broken video).
 */
export function stripVideo(b: Uint8Array): VideoStripResult {
  const format = detectVideo(b);
  if (format === null) throw new ParseError('not a MOV or MP4 video', 0);
  const { report, removable, blocked } = walk(b, format);
  if (!report.complete) throw new ParseError(report.errors[0] ?? 'damaged video', 0);
  if (blocked) throw new Error(VIDEO_REFUSED);
  const out = new Uint8Array(b);
  for (const box of removable) {
    out.set([0x66, 0x72, 0x65, 0x65], box.start + 4); // "free"
    out.fill(0, box.payload, box.end);
  }
  return { format, bytes: out, removed: report.items.filter((i) => i.kind !== 'location-track' && i.kind !== 'text-track'), locationTrack: report.locationTrack };
}

export interface VideoVerifyResult {
  ok: boolean;
  /** What is still there. */
  remaining: VideoItem[];
  complete: boolean;
}

/** True only when the whole file was read and no metadata box, XMP, unknown box, used padding, location track or text track is left. */
export function verifyVideo(b: Uint8Array): VideoVerifyResult {
  const report = inspectVideo(b);
  if (report === null) return { ok: false, remaining: [], complete: false };
  return { ok: report.complete && report.items.length === 0, remaining: report.items, complete: report.complete };
}
