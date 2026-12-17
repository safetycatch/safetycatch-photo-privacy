// The single message catalog for SafetyCatch Photo (library, CLI and PWA).
// English is the source language. Keep sentences short and plain: aim for a
// 12-year-old's reading level, say what happened, why it matters, what to do.
// Placeholders look like {name} and are filled by fmt().
//
// The app shows other languages by copying a translated catalog over these
// objects once (applyCatalog). Code reads the objects when it runs, so library
// messages (verify, strip, findings) follow the chosen language too. The
// command line never calls applyCatalog and stays English.

import type { FindingId, Severity } from './types.ts';

const APP_NAME = 'SafetyCatch Photo';
export const CLI_NAME = 'safetycatch-photo';

/** Fills {placeholders}. Unknown placeholders are left as they are. */
export function fmt(template: string, params: Readonly<Record<string, string | number>> = {}): string {
  let out = '';
  let i = 0;
  while (i < template.length) {
    const open = template.indexOf('{', i);
    if (open < 0) {
      out += template.slice(i);
      break;
    }
    const close = template.indexOf('}', open + 1);
    if (close < 0) {
      out += template.slice(i);
      break;
    }
    const key = template.slice(open + 1, close);
    const value = Object.prototype.hasOwnProperty.call(params, key) ? params[key] : undefined;
    out += template.slice(i, open) + (value === undefined ? template.slice(open, close + 1) : String(value));
    i = close + 1;
  }
  return out;
}

export const severityLabels: Readonly<Record<Severity, string>> = {
  safe: 'Safe',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  critical: 'Critical',
};

/** Shown next to the risk level (the level itself is shown separately). */
export const riskSummaries: Readonly<Record<Severity, string>> = {
  safe: 'We found no hidden information.',
  low: 'Only common details are hidden in this photo.',
  medium: 'This photo hides some personal details.',
  high: 'This photo hides sensitive details, such as where it was taken or who is in it.',
  critical: 'This photo hides very sensitive details.',
};

export const findingText: Readonly<Record<FindingId, { title: string; detail: string }>> = {
  gps: {
    title: 'Shows where the photo was taken',
    detail:
      'This photo has GPS location data. Anyone who gets the file can put this place on a map. It could be your home, school or work.',
  },
  'gps-empty': {
    title: 'Has empty location fields',
    detail: 'The photo has space for location data, but it is empty or zero. It does not show where you were.',
  },
  'place-names': {
    title: 'Names a place',
    detail: 'The hidden information names a place, like a city, area or country.',
  },
  people: {
    title: 'Names people in the photo',
    detail: 'Someone tagged the names of people in this photo. The names are hidden inside the file.',
  },
  datetime: {
    title: 'Shows when the photo was taken',
    detail: 'The exact date and time are saved in the photo. This can show when you were somewhere.',
  },
  camera: {
    title: 'Shows which camera or phone took it',
    detail: 'The make and model of the device are saved. This is common, but it can help someone link photos to you.',
  },
  serial: {
    title: 'Contains serial numbers',
    detail:
      'A camera or lens serial number is saved. It can link this photo to other photos from the same camera, and to you.',
  },
  owner: {
    title: 'Contains a name or contact details',
    detail: 'A name, copyright notice or contact details are saved inside the file.',
  },
  software: {
    title: 'Shows editing apps or history',
    detail: 'The apps used to make or edit the photo are saved, sometimes with dates.',
  },
  'unique-ids': {
    title: 'Contains unique ID numbers',
    detail: 'Unique IDs can link this file to the original photo and to other copies of it.',
  },
  thumbnail: {
    title: 'Contains a hidden preview picture',
    detail:
      'A small copy of the photo is stored inside the file. If you cropped or edited the photo, this preview may still show the original.',
  },
  description: {
    title: 'Contains a caption, title or keywords',
    detail: 'Text that someone wrote about the photo is saved inside it.',
  },
  comment: {
    title: 'Contains hidden comments or text',
    detail: 'Text notes are stored inside the file where you cannot see them.',
  },
  'ai-parameters': {
    title: 'Contains AI image settings',
    detail: 'The file includes the prompt or settings used to make it with an AI image tool.',
  },
  makernote: {
    title: 'Contains private camera data',
    detail:
      'Camera makers store extra data that we cannot read. It can include serial numbers and camera settings.',
  },
  'motion-photo': {
    title: 'Contains a short video clip',
    detail:
      'This looks like a Motion Photo. A few seconds of video, sometimes with sound, are hidden in the file.',
  },
  'depth-or-original': {
    title: 'Contains a depth map or the original picture',
    detail:
      'Portrait and blur effects can store a depth map, and sometimes the original unedited picture, inside the file.',
  },
  'extra-data': {
    title: 'Contains extra data after the picture',
    detail: 'There is extra data after the end of the picture. It may be another image, a video or app data.',
  },
  'color-profile': {
    title: 'Has a color profile',
    detail: 'A color profile tells screens how to show colors. It is usually harmless.',
  },
  'content-credentials': {
    title: 'Has Content Credentials',
    detail:
      'This photo carries Content Credentials (C2PA): a signed record of where it came from and how it was changed.',
  },
  'other-metadata': {
    title: 'Contains other hidden data',
    detail: 'We found other hidden data that we cannot fully explain.',
  },
  damaged: {
    title: 'Could not read the whole file',
    detail: 'The file may be damaged or unusual. We cannot promise what it hides.',
  },
  unsupported: {
    title: "We can't check this type of file",
    detail: 'This file type is not supported yet, so we cannot tell what it hides.',
  },
};

export const valueLabels = {
  location: 'Location',
  altitude: 'Height above sea level',
  gpsTime: 'GPS time (UTC)',
  direction: 'Camera was facing',
  speed: 'Moving at',
  locationSources: 'Found in',
  taken: 'Taken',
  digitized: 'Digitized',
  modified: 'Changed',
  timeZone: 'Time zone',
  camera: 'Camera',
  lens: 'Lens',
  serial: 'Serial number',
  lensSerial: 'Lens serial number',
  name: 'Name',
  copyright: 'Copyright',
  contact: 'Contact',
  software: 'Software',
  editHistory: 'Edit steps recorded',
  id: 'ID',
  previews: 'Hidden pictures',
  title: 'Title',
  caption: 'Caption',
  keywords: 'Keywords',
  comment: 'Comment',
  text: 'Text',
  people: 'People',
  place: 'Place',
  size: 'Size',
  kind: 'Looks like',
  profile: 'Profile',
  device: 'Device',
  created: 'Created',
  signedBy: 'Signed by',
  issuedBy: 'Certificate issued by',
  madeWith: 'Made with',
  aiGenerated: 'Says it was made with AI',
  cameraCapture: 'Says it was taken with a camera',
  contains: 'Also contains',
  parts: 'Parts',
  format: 'File type',
  problem: 'Problem',
} as const;

export const words = {
  yes: 'Yes',
  no: 'No',
  degrees: '{value}°',
  meters: '{value} m',
  kmh: '{value} km/h',
  bytes: '{value} bytes',
  kilobytes: '{value} KB',
  megabytes: '{value} MB',
  embeddedExif: 'EXIF preview',
  embeddedPhotoshop: 'Photoshop preview',
  embeddedJfif: 'JFIF preview',
  embeddedXmp: 'XMP preview',
  embeddedMpf: 'extra image (MPF)',
  embeddedC2pa: 'Content Credentials thumbnail',
  embeddedTrailing: 'extra image after the picture',
  trailingJpeg: 'another image',
  trailingVideo: 'a video',
  trailingSamsung: 'phone app data (Samsung)',
  trailingZeros: 'empty padding',
  trailingUnknown: 'unknown data',
  c2paThumbnail: 'a thumbnail',
  c2paLocation: 'location data',
  c2paIdentity: 'creator identity details',
  c2paIngredients: '{count} earlier version(s) or ingredient(s)',
  notReadable: 'not readable',
  extendedXmp: 'extended XMP',
  exifPartial: 'EXIF data that could not be fully read',
  xmpPartial: 'XMP data that could not be fully read',
  partUnreadable: 'Part of the file could not be read.',
} as const;

/** What Content Credentials do and do not prove. Shown with every credential result. */
export const c2paText = {
  proves:
    'Content Credentials say who signed this file and what they claim happened to it (for example "taken with a camera" or "made with AI").',
  doesNotProve:
    'They do not prove that the picture shows the truth. A photo without credentials is not fake: most photos have none.',
  validIntact: 'The credentials are intact: the picture has not changed since it was signed.',
  validNoTrustList:
    'We did not check the signer against an official trust list, so we cannot confirm who they really are.',
  changed: 'The picture was changed after it was signed. The credentials no longer match this picture.',
  invalid: 'The credentials are broken. Do not rely on them.',
  couldNotCheck: 'We could not check the signature on these credentials.',
  notChecked: 'The signature was not checked.',
  removedOnClean:
    'Cleaning removes the credentials too, because they would no longer match the changed file and can contain personal details.',
  signedBy: 'This photo has Content Credentials, signed by {signer}.',
  signedByUnknown: 'This photo has Content Credentials, but we could not read who signed them.',
  aiNote: 'The credentials say this picture was made or changed with AI.',
  captureNote: 'The credentials say this picture was taken with a camera.',
} as const;

/** Plain names for kinds of hidden data, used in verify messages. */
export const kindLabels: Readonly<Record<string, string>> = {
  exif: 'EXIF data (camera, date, location)',
  xmp: 'XMP data',
  'xmp-extended': 'extended XMP data',
  iptc: 'IPTC data',
  photoshop: 'Photoshop data',
  icc: 'a color profile',
  c2pa: 'Content Credentials',
  comment: 'a comment',
  text: 'text',
  time: 'a date',
  jfif: 'a JFIF header',
  'jfif-thumbnail': 'a preview picture',
  jfxx: 'a preview picture',
  mpf: 'extra pictures (MPF)',
  adobe: 'an Adobe color header',
  ducky: 'Photoshop "Save for Web" data',
  flashpix: 'FlashPix data',
  app: 'app data',
  trailing: 'extra data',
  unknown: 'unknown data',
  flags: 'header flags',
  unreadable: 'unreadable data',
  unsupported: 'an unsupported format',
};

/** Short names for removed parts ("Removed: EXIF in APP1 (2 KB), ..."). */
export const kindShortLabels: Readonly<Record<string, string>> = {
  exif: 'EXIF',
  xmp: 'XMP',
  'xmp-extended': 'extended XMP',
  iptc: 'IPTC',
  photoshop: 'Photoshop/IPTC',
  icc: 'color profile',
  c2pa: 'Content Credentials',
  comment: 'comment',
  text: 'text',
  time: 'date',
  jfif: 'JFIF header',
  'jfif-thumbnail': 'JFIF preview',
  jfxx: 'JFIF preview',
  mpf: 'extra pictures (MPF)',
  adobe: 'Adobe header',
  ducky: 'Save for Web data',
  flashpix: 'FlashPix data',
  app: 'app data',
  trailing: 'extra data after the picture',
  unknown: 'unknown data',
};

export const verifyText = {
  ok: 'Checked: no hidden information we know about is left in this file.',
  okWithOrientation: 'Only a tiny rotation note is kept so the photo shows the right way up.',
  okWithIcc: 'The color profile was kept, as you asked.',
  okWithIccHeif: 'The color profile is kept: this kind of photo needs it to show the right colors. It names a color space, not you or your camera.',
  failed: 'Not clean: some hidden information is still in this file.',
  unsupported: 'This file type cannot be checked.',
  unreadable: 'This file could not be read completely, so we cannot say it is clean.',
  problemBlock: '{container} still contains {kind}.',
  problemTrailing: 'There is {size} of extra data after the end of the picture.',
  problemExif: 'The EXIF block contains more than the rotation note.',
  problemUnused: 'There is {size} of data inside the file that no part of the picture uses.',
  problemFlags: 'The file header still says it has hidden data.',
} as const;

export const stripText = {
  heifNotCleanable:
    'This photo is built in a way that cannot be cleaned without converting it ({reason}). Use the app to convert it to JPEG, or on iPhone choose Settings > Camera > Formats > Most Compatible.',
  unsupportedFormat: 'This file type is not supported. Supported: JPEG, PNG, WebP, HEIC and AVIF.',
  damaged: 'This file looks damaged, so we did not change it: {reason}',
  keptOrientation: 'Kept a tiny rotation note (EXIF Orientation = {value}) so the photo is not shown sideways.',
  droppedOrientation:
    'Removed the rotation note as asked. Some apps may now show this photo sideways or upside down.',
  keptIcc: 'Kept the color profile as asked.',
  keptIccHeif: 'Kept the color profile: this kind of photo needs it to show the right colors. It names a color space, not you or your camera.',
  removedUnused: 'Blanked {size} of data inside the file that no part of the picture uses.',
  heifSameSize: 'The hidden information was overwritten in place, so the file keeps its size and the picture was not re-compressed.',
  keptUnknownCritical: 'Kept the "{chunk}" chunk because the picture needs it to display.',
  removedTrailing: 'Removed {size} of extra data after the picture ({kind}).',
} as const;

export let nothingFoundNote =
  'Remember: the picture itself can still show private things, like faces, house numbers, street signs, screens or documents.';

/** Shown after every cleaned copy (app and command line). Evidence: arXiv 2504.19373 (2025). */
export let visibleContentNote =
  'The picture itself still shows what it shows. Computer programs can now often guess where a photo was taken from buildings, streets, plants or the view from a window, with no hidden data at all. If the place must stay private, crop to the subject or cover those parts.';

export const cliText = {
  usage: `Usage:
  ${CLI_NAME} inspect <files or folders...> [--json] [-r] [--no-c2pa-check]
  ${CLI_NAME} strip <files or folders...> [-o <dir>] [--keep-icc] [--keep-orientation | --drop-orientation]
                    [--rename] [--force] [--json] [-r]
  ${CLI_NAME} verify <files or folders...> [--allow-icc] [--json] [-r]

Commands:
  inspect   Show what each photo or video reveals (location, dates, camera, serial numbers, hidden previews...).
  strip     Write a cleaned copy of each photo. The pictures are not re-compressed.
            Originals are never changed. Each copy is checked again after cleaning.
  verify    Check that a photo has no hidden information left (exit code 1 if it does).

Options:
  -o, --out <dir>       Folder for cleaned copies (default: next to the original, named NAME.clean.EXT).
  --keep-icc            Keep the color profile (ICC). Removed by default.
  --keep-orientation    Keep a one-tag rotation note so photos are not shown sideways (default).
  --drop-orientation    Remove the rotation note too. Some apps may then show the photo sideways.
  --rename              Name copies photo-001.jpg, photo-002.jpg... (file names can reveal dates).
  --force               Replace existing output files.
  --allow-icc           (verify) Accept a color profile as clean.
  --no-c2pa-check       (inspect) Do not check Content Credentials signatures.
  -r, --recursive       Look inside sub-folders too.
  --json                Machine-readable output.
  -h, --help            Show this help.
  -v, --version         Show the version.

Supported: JPEG, PNG, WebP, HEIC/AVIF and MOV/MP4 videos (clean and check).
Network use: none. Files never leave your computer.`,
  noFiles: 'No image files found.',
  unknownCommand: 'Unknown command "{command}". Try "{cli} --help".',
  unknownOption: 'Unknown option "{option}". Try "{cli} --help".',
  missingValue: 'Option "{option}" needs a value.',
  notFound: 'Not found: {path}',
  notSupported: 'Not checked: {path}. This kind of file can hold your location, but this tool cannot read it yet. Check it with another tool or convert it to JPEG first.',
  readFailed: 'Could not read {path}: {reason}',
  writeFailed: 'Could not write {path}: {reason}',
  exists: 'Skipped {path}: the output file already exists (use --force to replace it).',
  sameAsInput: 'Skipped {path}: the output would replace the original.',
  saved: 'Saved cleaned copy: {path}',
  removedList: 'Removed: {items}',
  nothingRemoved: 'Nothing needed removing.',
  verifyPassed: 'PASS  {path}',
  verifyFailed: 'FAIL  {path}',
  riskLine: 'Risk: {label} - {summary}',
  fileHeader: '{path}  ({format}, {size})',
  credentialsHeader: 'Content Credentials:',
  previewsHint: 'Tip: run "{cli} strip" to remove this.',
  summaryInspect: '{count} file(s) checked.',
  summaryStrip: '{ok} cleaned, {failed} failed.',
  summaryVerify: '{ok} passed, {failed} failed.',
} as const;

/** Videos (MOV, MP4): shared by the command line and the app. */
export const videoText = {
  kinds: {
    location: 'Where it was recorded',
    device: 'Phone or camera',
    date: 'Date and time',
    xmp: 'Editing details (XMP), can include the place',
    metadata: 'Other details (title, comments, app data)',
    hidden: 'Data in a place players do not read (cameras keep GPS logs and maker data there)',
    'location-track': 'A location track recorded with the video',
    'text-track': 'A text or subtitle track (drones and dash cams write the place into it)',
  },
  heading: 'Video {index}',
  revealsHeading: 'What this video reveals',
  removeNote: 'Location, phone details, dates and other details stored beside the video will be overwritten. The picture and sound are not changed.',
  riskHigh: 'This video shows where it was recorded.',
  riskMedium: 'This video holds hidden details about you or your phone.',
  riskNone: 'No hidden details found in this video.',
  incomplete: 'Part of this video could not be read, so it may hold more than is shown.',
  locationTrackNote:
    'The location is recorded as a track inside the video itself (action cameras, dash cams, some phones). Cleaning cannot remove it without changing the video. Share a screen recording or an exported copy without location instead.',
  textTrackNote:
    'This video has a text or subtitle track. Drones and dash cams write the position into such a track, and this tool cannot tell. Cleaning does not remove it, so the check does not pass. If it is only subtitles you added, the video is as clean as this tool can make it.',
  cleaned: 'The video itself was not changed or re-compressed; the details were overwritten in place.',
  datesNote: 'The file still holds the recording time in its basic movie header, which players need.',
} as const;

export const appText = {
  title: APP_NAME,
  shortName: 'Photo privacy',
  tagline: 'See what your photos reveal. Clean them before you share.',
  skipLink: 'Skip to content',
  photosLabel: 'Your photos',
  framed: 'SafetyCatch Photo does not run inside another page. Open it in its own tab.',
  noscript: 'This app needs JavaScript to read photos on your device. Nothing is uploaded.',
  privacyNote: 'Your photos stay on this device. Nothing is uploaded.',
  pickTitle: 'Pick photos',
  pickButton: 'Choose photos',
  dropHint: 'or drop photos here',
  dropLabel: 'Drop zone: choose or drop photos to check',
  readingFile: 'Reading {name}…',
  photoHeading: 'Photo {index}',
  revealsHeading: 'What this photo reveals',
  nothingFound: 'We found no hidden information in this photo.',
  hiddenPreviewsHeading: 'Hidden pictures inside this file',
  hiddenPreviewsNote: 'These are stored inside the file. They may show parts you cropped out.',
  credentialsHeading: 'Content Credentials',
  credentialsChecking: 'Checking the credentials…',
  credentialsCheckingDownload: 'Checking the credentials… First, the checker (about {size} MB) is downloaded. This happens only once.',
  actionsHeading: 'Choose what to do',
  actionRemove: 'Remove hidden information (recommended)',
  actionRemoveNote: 'Location, dates, camera details, hidden previews and other hidden data will be removed.',
  actionKeepIcc: 'Keep the color profile (colors may look slightly different without it)',
  convertedOnPick:
    'Your phone gave this app a converted copy of this photo (JPEG, not the HEIC original). The original in Photos is unchanged and can still hold the location. When you share from Photos, tap Options and turn Location off, or share the cleaned copy made here.',
  actionHide: 'Hide faces or other parts of the picture',
  actionNeutralName: 'Give the saved file a plain name (file names can reveal dates)',
  editorHeading: 'Hide parts of the picture',
  editorHelp:
    'Drag on the picture to draw a box. Drag a box to move it, or drag its corner to resize it. With a keyboard: press "Add box", then use the arrow keys to move it, Shift + arrow keys to resize it, and Delete to remove it.',
  editorCanvasLabel: 'Photo editor. Boxes drawn here will be covered.',
  findFaces: 'Find faces automatically',
  findingFaces: 'Looking for faces on this device…',
  findingFacesDownload: 'Looking for faces… First, the face finder (about {size} MB) is downloaded. This happens only once.',
  facesFound: 'Found {count} face(s). Check the picture: some faces may be missed.',
  noFacesFound: 'No faces found. Faces that are small, turned away or covered may be missed. Add boxes by hand if needed.',
  facesUnavailable: 'Automatic face finding is not available on this device. You can still draw boxes by hand.',
  facesDownloadFailed: 'The face finder could not be downloaded. Connect to the internet and try again. You can still draw boxes by hand.',
  facesWarning: 'Automatic face finding can miss faces. Always check before you share.',
  addBox: 'Add box',
  removeBox: 'Remove selected box',
  clearBoxes: 'Remove all boxes',
  boxListLabel: 'Boxes',
  boxItem: 'Box {index}',
  boxItemAuto: 'Box {index} (found automatically)',
  boxSelected: 'Box {index} selected.',
  boxAdded: 'Box {index} added.',
  boxRemoved: 'Box removed.',
  styleLabel: 'How to cover',
  styleFill: 'Solid black box (safest)',
  stylePixelate: 'Large pixels with random noise (not for faces)',
  whyNotBlur:
    'Why not blur? A light blur can sometimes be undone or recognized by computers. We use solid boxes, or very large pixels mixed with random noise, so the hidden part cannot be recovered. Large pixels still show rough colors and outline, and someone who knows a person may recognize them from that: faces found automatically are always covered with a solid box, and a solid box is the right choice for any face.',
  prepare: 'Make cleaned copy',
  preparing: 'Cleaning…',
  resultHeading: 'Cleaned copy',
  resultLossless: 'The picture was not re-compressed: only hidden information was removed.',
  resultReencoded: 'The picture was redrawn to cover the parts you chose. This also removes all hidden information.',
  resultDownscaled: 'The picture was made smaller ({width} × {height}) to fit this device’s limits.',
  save: 'Save',
  share: 'Share',
  shareFailed: 'Sharing did not work. Use Save instead.',
  keepAnyway: 'This copy still holds what is listed above. Tick this box to save or share it anyway.',
  saved: 'Saved {name}.',
  convert: 'Convert to JPEG and clean',
  convertFailed: 'This browser cannot open this photo type. On iPhone, choose Settings > Camera > Formats > Most Compatible, or share it as JPEG from Photos.',
  readFailed: 'Could not open this file.',
  unsupportedFile: 'This file type is not supported. Supported: JPEG, PNG, WebP, HEIC/AVIF, and MOV/MP4 videos.',
  removePhoto: 'Remove from list',
  severityPrefix: '{label} risk',
  aboutHeading: 'What can photos reveal?',
  aboutIntro:
    'Photos can hide information you cannot see: where they were taken, when, with which phone, its serial number, your name, and even a small preview of the original picture before you cropped it.',
  aboutLimitsHeading: 'What this app cannot do',
  aboutLimits1:
    'It cannot remove what is visible in the picture itself, like a street sign, a house number, a school uniform or a screen. Cover those with boxes.',
  aboutLimits2: 'It cannot protect photos you already posted or sent.',
  aboutLimits4:
    'It cannot stop someone, or a computer program, from guessing the place from what the picture shows: buildings, streets, plants, the view from a window.',
  aboutLimits5:
    'On iPhone and iPad the browser may hand this app a converted copy of a photo. The original in Photos is unchanged: when you share from Photos, tap Options and turn Location off.',
  aboutLimits3: 'Automatic face finding can miss faces. Always check the result before sharing.',
  networkNote: 'Network use: none. This app works offline and never uploads your photos.',
  offlineReady: 'Ready to work offline. Face finding and credential checks download once, the first time you use them.',
  footerLicense: 'Open source (Apache-2.0).',
  languageLabel: 'Language',
  languageMachine: 'This translation was made by a computer and has not yet been checked by a native speaker.',
  versionLabel: 'Version {version}',
  tooLarge: 'This file is larger than {size}, the most this app can open. For a long video, trim it first or use the command-line tool on a computer.',
  saveFailed: 'Could not make the cleaned copy. The device may be short of memory: close other apps or tabs and try again.',
  technicalDetails: 'Technical details',
  updateReady: 'A new version of this app is ready.',
  updateNow: 'Reload now',
  boxAdjustLabel: 'Move or resize the chosen box',
  boxMoveLeft: 'Move box left',
  boxMoveRight: 'Move box right',
  boxMoveUp: 'Move box up',
  boxMoveDown: 'Move box down',
  boxGrow: 'Make box bigger',
  boxShrink: 'Make box smaller',
} as const;

type Strings<T> = { readonly [K in keyof T]: T[K] extends string ? string : Strings<T[K]> };

/** Everything the app shows, in one language. Translations live in src/lib/i18n/. */
export interface PhotoCatalog {
  severityLabels: Strings<typeof severityLabels>;
  riskSummaries: Strings<typeof riskSummaries>;
  findingText: Strings<typeof findingText>;
  valueLabels: Strings<typeof valueLabels>;
  words: Strings<typeof words>;
  c2paText: Strings<typeof c2paText>;
  kindLabels: Readonly<Record<string, string>>;
  kindShortLabels: Readonly<Record<string, string>>;
  verifyText: Strings<typeof verifyText>;
  stripText: Strings<typeof stripText>;
  videoText: Strings<typeof videoText>;
  notes: { readonly nothingFound: string; readonly visibleContent: string };
  /** The product name (title) is never translated. */
  appText: Strings<Omit<typeof appText, 'title'>>;
}

const GROUPS = {
  severityLabels,
  riskSummaries,
  findingText,
  valueLabels,
  words,
  c2paText,
  kindLabels,
  kindShortLabels,
  verifyText,
  stripText,
  videoText,
  appText,
} as const;

const ENGLISH: PhotoCatalog = structuredClone({
  ...GROUPS,
  notes: { nothingFound: nothingFoundNote, visibleContent: visibleContentNote },
});
delete (ENGLISH.appText as { title?: string }).title;

/** The English source catalog (a copy, unaffected by applyCatalog). */
export function englishCatalog(): PhotoCatalog {
  return ENGLISH;
}

/** Make every message come from `catalog`. Pass englishCatalog() to go back. */
export function applyCatalog(catalog: PhotoCatalog): void {
  for (const name of Object.keys(GROUPS) as (keyof typeof GROUPS)[]) {
    Object.assign(GROUPS[name] as object, structuredClone(catalog[name]));
  }
  nothingFoundNote = catalog.notes.nothingFound;
  visibleContentNote = catalog.notes.visibleContent;
}
