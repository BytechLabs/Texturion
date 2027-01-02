/**
 * D343: a video doesn't say where it was made, as D128 has it for a photo.
 *
 * Phones write the position next to the recording, in `udta`, `meta` or `uuid` boxes. Action
 * cameras, drones and dashcams write one for every second, between the picture and the
 * sound. So instead of looking for each of these, everything that isn't the recording is
 * blanked where it lies. Nothing is moved or resized, because the recording is found by its
 * place in the file.
 *
 * A file this can't read is left as it is, as with a photo. When only the lists of where the
 * picture and sound lie can't be read, what is between them stays and the rest still goes.
 */

/** What a file needs to play, by the box it lies in. Anything else there is blanked. */
const KEPT: Readonly<Record<string, ReadonlySet<string>>> = {
  file: new Set(["ftyp", "moov", "mdat", "moof", "mfra", "sidx", "ssix", "styp", "prft", "pdin"]),
  moov: new Set(["mvhd", "trak", "mvex", "iods", "cmov"]),
  trak: new Set(["tkhd", "edts", "mdia", "tapt", "load", "clip", "matt", "tref"]),
  mdia: new Set(["mdhd", "hdlr", "minf", "elng"]),
  minf: new Set(["vmhd", "smhd", "gmhd", "nmhd", "hdlr", "dinf", "stbl"]),
  stbl: new Set([
    "stsd", "stts", "ctts", "cslg", "stsc", "stsz", "stz2", "stco", "co64", "stss", "stps",
    "stsh", "sdtp", "padb", "sbgp", "sgpd", "subs", "saiz", "saio",
  ]),
  mvex: new Set(["mehd", "trex", "trep"]),
  moof: new Set(["mfhd", "traf"]),
  traf: new Set(["tfhd", "tfdt", "trun", "sdtp", "sbgp", "sgpd", "subs", "saiz", "saio", "senc"]),
};
const KEPT_TRACKS = new Set(["vide", "soun"]);
const FILLER = new Set(["free", "skip", "wide"]);

/** Far more than any recording of 25 MB has, and an end to a file made to keep us busy. */
const MAX_BOXES = 100_000;
const MAX_STRETCHES = 200_000;

interface Box {
  /** Empty for a rest that holds no box. */
  type: string;
  at: number;
  /** Where what it holds starts and ends. */
  from: number;
  to: number;
}

interface File {
  bytes: Uint8Array;
  view: DataView;
}

/** A stretch of picture or sound. Without an end it runs to the next one. */
type Stretch = [from: number, to: number | null];

export function isRecording(contentType: string): boolean {
  const type = contentType.trim().toLowerCase();
  return type.startsWith("video/") || type === "audio/mp4" || type === "audio/3gpp";
}

/** Apple's and Android's photos come in the same kind of boxes, and say so in their first one. */
const PHOTO_BRANDS = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1", "avif", "avis"]);

/** A video, whatever the file says it is. */
export function holdsRecording(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && name(bytes, 4) === "ftyp" && !PHOTO_BRANDS.has(name(bytes, 8));
}

/** Returns whether anything went. */
export function stripRecordingLocation(bytes: Uint8Array): boolean {
  const file: File = { bytes, view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) };
  const whole = boxesIn(file, 0, bytes.length);
  if (whole[0]?.type !== "ftyp" && !whole.some((box) => box.type === "moov")) return false;

  const between = blankBetween(file, whole);
  const tracks = whole.filter((box) => box.type === "moov").flatMap((movie) => tracksOf(file, movie));
  const isAnyDropped = tracks.some((track) => !isKept(file, track));
  return prune(file, whole, "file", isAnyDropped) || between;
}

function prune(file: File, boxes: readonly Box[], parent: string, isAnyDropped: boolean): boolean {
  let changed = false;
  for (const box of boxes) {
    const isGone =
      !KEPT[parent].has(box.type) ||
      (box.type === "trak" && !isKept(file, box)) ||
      // A reference to another track stays only while every track does.
      (box.type === "tref" && isAnyDropped);
    if (isGone) changed = blank(file, box) || changed;
    else if (box.type in KEPT) changed = prune(file, boxesIn(file, box.from, box.to), box.type, isAnyDropped) || changed;
  }
  return changed;
}

function tracksOf(file: File, movie: Box): Box[] {
  return boxesIn(file, movie.from, movie.to).filter((box) => box.type === "trak");
}

/** The picture and the sound. A track that doesn't say what it is counts as one of them. */
function isKept(file: File, track: Box): boolean {
  const handler = find(file, track, ["mdia", "hdlr"]);
  return !handler || handler.to - handler.from < 12 || KEPT_TRACKS.has(name(file.bytes, handler.from + 8));
}

/** Zeroes what lies in `mdat` and is neither picture nor sound. */
function blankBetween(file: File, whole: readonly Box[]): boolean {
  const kept = stretchesOf(file, whole);
  if (!kept) return false;
  let changed = false;
  for (const box of whole) {
    if (box.type !== "mdat") continue;
    let at = box.from;
    for (const [from, to] of kept) {
      if (from >= box.to) break;
      if (to <= at) continue;
      if (from > at) changed = zero(file.bytes, at, from) || changed;
      at = to;
    }
    changed = zero(file.bytes, at, box.to) || changed;
  }
  return changed;
}

/** Where the picture and the sound lie, in order. Null when that can't be told for sure. */
function stretchesOf(file: File, whole: readonly Box[]): [number, number][] | null {
  const kept: Stretch[] = [];
  const starts: number[] = [];
  const keptIds = new Set<number>();
  const usualSizes = new Map<number, number>();
  for (const movie of whole.filter((box) => box.type === "moov")) {
    for (const track of tracksOf(file, movie)) {
      const stretches = chunksOf(file, track);
      const isPlayed = isKept(file, track);
      if (!stretches) {
        if (isPlayed) return null;
        continue;
      }
      for (const stretch of stretches) {
        starts.push(stretch[0]);
        if (isPlayed) kept.push(stretch);
      }
      if (starts.length > MAX_STRETCHES) return null;
      const head = find(file, track, ["tkhd"]);
      const id = head && number(file, head, file.bytes[head.from] === 1 ? 20 : 12);
      if (isPlayed && id) keptIds.add(id);
    }
    for (const usual of boxesIn(file, movie.from, movie.to).filter((box) => box.type === "mvex")) {
      for (const box of boxesIn(file, usual.from, usual.to)) {
        if (box.type === "trex") usualSizes.set(number(file, box, 4) ?? 0, number(file, box, 16) ?? 0);
      }
    }
  }
  for (const fragment of whole.filter((box) => box.type === "moof")) {
    const stretches = runsOf(file, fragment, keptIds, usualSizes);
    if (!stretches) return null;
    for (const stretch of stretches) kept.push(stretch);
  }
  if (kept.length === 0 && starts.length === 0) return null;

  starts.sort((a, b) => a - b);
  let next = 0;
  return kept
    .toSorted((a, b) => a[0] - b[0])
    .map(([from, to]) => {
      while (next < starts.length && starts[next] <= from) next += 1;
      return [from, to ?? starts[next] ?? file.bytes.length];
    });
}

/** Where a track's chunks lie, by its own tables. */
function chunksOf(file: File, track: Box): Stretch[] | null {
  const { view } = file;
  const table = find(file, track, ["mdia", "minf", "stbl"]);
  if (!table) return null;
  const boxes = new Map(boxesIn(file, table.from, table.to).map((box) => [box.type, box]));
  const wide = boxes.get("co64");
  const offsets = wide ?? boxes.get("stco");
  const groups = boxes.get("stsc");
  const sizes = sampleSizes(file, boxes.get("stsz"), boxes.get("stz2"));
  if (!offsets || !groups || !sizes) return null;

  const chunks = entries(view, offsets, 4, wide ? 8 : 4);
  const runs = entries(view, groups, 4, 12);
  if (chunks > MAX_STRETCHES || (chunks > 0 && runs === 0)) return null;
  // Older QuickTime files say "1" for a sample of plain sound, whatever it really takes.
  const isOpenEnded = sizes.same !== 0 && trackKind(file, track) !== "vide";

  const found: Stretch[] = [];
  let sample = 0;
  let run = 0;
  for (let chunk = 0; chunk < chunks; chunk += 1) {
    while (run + 1 < runs && view.getUint32(groups.from + 8 + (run + 1) * 12) <= chunk + 1) run += 1;
    const inChunk = Math.min(view.getUint32(groups.from + 12 + run * 12), sizes.count - sample);
    let length = sizes.same * inChunk;
    if (sizes.same === 0) {
      for (let i = 0; i < inChunk; i += 1) length += sizes.of(sample + i);
    }
    sample += inChunk;
    const at = wide
      ? Number(view.getBigUint64(offsets.from + 8 + chunk * 8))
      : view.getUint32(offsets.from + 8 + chunk * 4);
    found.push([at, isOpenEnded ? null : at + length]);
  }
  return found;
}

function trackKind(file: File, track: Box): string | null {
  const handler = find(file, track, ["mdia", "hdlr"]);
  return handler && handler.to - handler.from >= 12 ? name(file.bytes, handler.from + 8) : null;
}

/** `same` is the size of every sample, or 0 when each has its own. */
function sampleSizes(file: File, plain?: Box, small?: Box) {
  const { view, bytes } = file;
  if (plain) {
    const same = number(file, plain, 4);
    const count = number(file, plain, 8);
    if (same === null || count === null) return null;
    return {
      same,
      count: same === 0 ? entries(view, plain, 8, 4) : count,
      of: (sample: number) => view.getUint32(plain.from + 12 + sample * 4),
    };
  }
  const bits = small && number(file, small, 4);
  if (!small || (bits !== 4 && bits !== 8 && bits !== 16)) return null;
  const first = small.from + 12;
  return {
    same: 0,
    count: entries(view, small, 8, bits / 8),
    of: (sample: number) => {
      if (bits === 16) return view.getUint16(first + sample * 2);
      if (bits === 8) return bytes[first + sample];
      return sample % 2 === 0 ? bytes[first + sample / 2] >> 4 : bytes[first + (sample - 1) / 2] & 15;
    },
  };
}

/** Where the picture and sound of one fragment lie. */
function runsOf(
  file: File,
  fragment: Box,
  keptIds: ReadonlySet<number>,
  usualSizes: ReadonlyMap<number, number>,
): Stretch[] | null {
  const found: Stretch[] = [];
  const parts = boxesIn(file, fragment.from, fragment.to).filter((box) => box.type === "traf");
  for (const [index, part] of parts.entries()) {
    const boxes = boxesIn(file, part.from, part.to);
    const head = boxes.find((box) => box.type === "tfhd");
    const flags = head && number(file, head, 0);
    const id = head && number(file, head, 4);
    if (!head || flags === null || flags === undefined || !id) return null;
    if (!keptIds.has(id)) continue;

    const hasBase = (flags & 1) !== 0;
    // Otherwise it starts where the part before it ended, which nobody writes any more.
    if (!hasBase && (flags & 0x2_00_00) === 0 && index > 0) return null;
    if (hasBase && head.to - head.from < 16) return null;
    const base = hasBase ? Number(file.view.getBigUint64(head.from + 8)) : fragment.at;
    const sizeAt = 8 + (hasBase ? 8 : 0) + ((flags & 2) === 0 ? 0 : 4) + ((flags & 8) === 0 ? 0 : 4);
    const usual = (flags & 0x10) === 0 ? usualSizes.get(id) ?? 0 : number(file, head, sizeAt);
    if (usual === null) return null;

    let at = base;
    for (const run of boxes.filter((box) => box.type === "trun")) {
      const has = number(file, run, 0);
      const count = number(file, run, 4);
      if (has === null || count === null) return null;
      let cursor = run.from + 8;
      if ((has & 1) !== 0) {
        if (number(file, run, 8) === null) return null;
        at = base + file.view.getInt32(cursor);
        cursor += 4;
      }
      if ((has & 4) !== 0) cursor += 4;
      const before = (has & 0x1_00) === 0 ? 0 : 4;
      const each = [0x1_00, 0x2_00, 0x4_00, 0x8_00].filter((flag) => (has & flag) !== 0).length * 4;
      let length = usual * count;
      if ((has & 0x2_00) !== 0) {
        if (cursor + each * count > run.to) return null;
        length = 0;
        for (let i = 0; i < count; i += 1) length += file.view.getUint32(cursor + i * each + before);
      }
      found.push([at, at + length]);
      at += length;
    }
  }
  return found;
}

/** The number at a place in a box. Null when the box ends before it. */
function number(file: File, box: Box, at: number): number | null {
  return box.from + at + 4 <= box.to ? file.view.getUint32(box.from + at) : null;
}

/** How many entries a table really has room for. `countAt` is where it says how many. */
function entries(view: DataView, table: Box, countAt: number, size: number): number {
  const first = table.from + countAt + 4;
  if (first > table.to) return 0;
  return Math.min(view.getUint32(table.from + countAt), Math.floor((table.to - first) / size));
}

function find(file: File, parent: Box, path: readonly string[]): Box | null {
  let at: Box | undefined = parent;
  for (const type of path) {
    if (!at) return null;
    at = boxesIn(file, at.from, at.to).find((box) => box.type === type);
  }
  return at ?? null;
}

/** The boxes that lie side by side in a range. One that claims more than there is ends with it. */
function boxesIn({ bytes, view }: File, from: number, to: number): Box[] {
  const found: Box[] = [];
  let at = from;
  while (at + 8 <= to && found.length < MAX_BOXES) {
    let size = view.getUint32(at);
    let header = 8;
    if (size === 1 && at + 16 <= to) {
      size = Number(view.getBigUint64(at + 8));
      header = 16;
    } else if (size === 0 && from === 0) {
      size = to - at;
    }
    if (size < header) break;
    const end = Math.min(at + size, to);
    found.push({ type: name(bytes, at + 4), at, from: at + header, to: end });
    at = end;
  }
  if (at < to) found.push({ type: "", at, from: at, to });
  return found;
}

/** A box of no meaning, as long as the one that was there. */
function blank(file: File, box: Box): boolean {
  const changed = zero(file.bytes, box.from, box.to);
  if (box.type === "" || FILLER.has(box.type)) return changed;
  file.bytes.set([0x66, 0x72, 0x65, 0x65], box.at + 4); // "free"
  return true;
}

/** Returns whether there was anything. */
function zero(bytes: Uint8Array, from: number, to: number): boolean {
  const part = bytes.subarray(from, to);
  if (!part.some((byte) => byte !== 0)) return false;
  part.fill(0);
  return true;
}

function name(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
}
