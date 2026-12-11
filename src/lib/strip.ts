// strip(): removes hidden information without re-encoding the picture.
//
// Orientation decision (see docs/ARCHITECTURE.md): many phone photos are stored
// sideways with an EXIF "Orientation" tag telling viewers to rotate them.
// Rotating JPEG pixels losslessly is not possible in general, so by default we
// keep a minimal EXIF block that contains ONLY that one tag. It reveals nothing
// about the person, and the photo keeps displaying the right way up. The PWA's
// redaction path re-encodes with the rotation applied, so it writes no EXIF.

import { ParseError } from './bytes.ts';
import { fmt, stripText } from './messages.ts';
import { detectFormat } from './format.ts';
import { stripHeif } from './heif-clean.ts';
import { stripJpeg } from './jpeg.ts';
import { stripPng } from './png.ts';
import type { ImageFormat, StripOptions, StripResult } from './types.ts';
import { stripWebp } from './webp.ts';

export class UnsupportedFormatError extends Error {
  readonly format: ImageFormat;
  constructor(format: ImageFormat, reason?: string) {
    super(reason === undefined ? stripText.unsupportedFormat : fmt(stripText.heifNotCleanable, { reason }));
    this.name = 'UnsupportedFormatError';
    this.format = format;
  }
}

/**
 * Returns a cleaned copy of the photo. Throws UnsupportedFormatError for
 * formats that need conversion (and for a HEIC or AVIF file built in a way
 * that cannot be cleaned in place), and ParseError for damaged files (a
 * damaged file is never "half cleaned").
 */
export function strip(bytes: Uint8Array, options: StripOptions = {}): StripResult {
  const format = detectFormat(bytes);
  switch (format) {
    case 'jpeg':
      return stripJpeg(bytes, options);
    case 'png':
      return stripPng(bytes, options);
    case 'webp':
      return stripWebp(bytes, options);
    case 'heic':
    case 'avif':
      try {
        return stripHeif(bytes, options);
      } catch (e) {
        if (e instanceof ParseError) throw new UnsupportedFormatError(format, e.message);
        throw e;
      }
    default:
      throw new UnsupportedFormatError(format);
  }
}
