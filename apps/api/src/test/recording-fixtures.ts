/** A small MP4, built box by box, for the suites that care what lies beside the recording. */

/** Nothing else in the file reads like this, so finding it or not is clear. */
export const PLACE = "+43.6532-079.3832/";

const ascii = (text: string): number[] => Array.from(text, (char) => char.charCodeAt(0));
const u32 = (value: number): number[] => [value >>> 24, (value >> 16) & 255, (value >> 8) & 255, value & 255];

export function box(type: string, ...content: number[][]): number[] {
  const inside = content.flat();
  return [...u32(8 + inside.length), ...ascii(type), ...inside];
}

interface TrackOptions {
  /** "vide", "soun", or what else a camera writes beside them. */
  kind: string;
  /** Where its two chunks are, and how long each of their samples is. */
  chunks: [number, number];
  sampleSizes: [number, number];
  sameSize?: boolean;
  /** The sizes in the short kind of list. */
  short?: boolean;
  wide?: boolean;
  more?: number[][];
}

function track({ kind, chunks, sampleSizes, sameSize, short, wide, more = [] }: TrackOptions): number[] {
  const offset = (at: number) => (wide ? [...u32(0), ...u32(at)] : u32(at));
  const sizes = () => {
    if (sameSize) return box("stsz", u32(0), u32(sampleSizes[0]), u32(2));
    if (short) return box("stz2", u32(0), u32(8), u32(2), sampleSizes);
    return box("stsz", u32(0), u32(0), u32(2), u32(sampleSizes[0]), u32(sampleSizes[1]));
  };
  return box(
    "trak",
    box("tkhd", ascii("size of it")),
    box("tref", box("cdsc", u32(1))),
    box(
      "mdia",
      box("hdlr", u32(0), u32(0), ascii(kind), u32(0)),
      box("minf", box(
        "stbl",
        box("stsc", u32(0), u32(1), u32(1), u32(1), u32(1)),
        sizes(),
        box(wide ? "co64" : "stco", u32(0), u32(2), offset(chunks[0]), offset(chunks[1])),
      )),
      box("udta", ascii(PLACE)),
    ),
    ...more,
  );
}

/**
 * Picture, place, picture, place: what a drone writes, with the place a phone writes as well,
 * and one a dashcam leaves in a stretch that no list names.
 * `samples` says where the four lie, so a test can look at each.
 */
export function videoWithPlace(options: { sameSize?: boolean; short?: boolean; wide?: boolean } = {}): {
  bytes: Uint8Array;
  picture: [number, number];
  pictureBytes: number[];
} {
  const ftyp = box("ftyp", ascii("isom"), u32(0));
  const pictureBytes = ascii("PICTURE!");
  const place = ascii(PLACE);
  const first = ftyp.length + 8;
  const second = first + pictureBytes.length + place.length;
  const mdat = box("mdat", pictureBytes, place, pictureBytes, place, ascii(`freeGPS ${PLACE}`));
  const movie = box(
    "moov",
    box("mvhd", ascii("length")),
    track({
      ...options,
      kind: "vide",
      chunks: [first, second],
      sampleSizes: [pictureBytes.length, pictureBytes.length],
      more: [box("udta", ascii(PLACE)), box("meta", ascii(PLACE)), box("uuid", ascii(PLACE))],
    }),
    track({
      ...options,
      kind: "meta",
      chunks: [first + pictureBytes.length, second + pictureBytes.length],
      sampleSizes: [place.length, place.length],
    }),
    box("udta", box("\u00A9xyz", ascii(PLACE))),
    box("meta", box("ilst", ascii(PLACE))),
  );
  const bytes = new Uint8Array([...ftyp, ...mdat, ...movie, ...box("uuid", ascii(PLACE)), ...box("free", ascii(PLACE)), ...ascii(`end ${PLACE}`)]);
  return { bytes, picture: [first, second], pictureBytes };
}

/** How often the place still stands in a file. */
export function timesPlaced(bytes: Uint8Array): number {
  return new TextDecoder("latin1").decode(bytes).split(PLACE).length - 1;
}

/** A recording written piece by piece: each piece says itself where its picture and place lie. */
export function videoInPieces(): { bytes: Uint8Array; picture: number; pictureBytes: number[] } {
  const pictureBytes = ascii("PICTURE!");
  const place = ascii(PLACE);
  const empty = (kind: string, id: number) => box(
    "trak",
    box("tkhd", u32(0), u32(0), u32(0), u32(id)),
    box("mdia", box("hdlr", u32(0), u32(0), ascii(kind), u32(0)), box("minf", box(
      "stbl", box("stsc", u32(0), u32(0)), box("stsz", u32(0), u32(0), u32(0)), box("stco", u32(0), u32(0)),
    ))),
  );
  const usual = (id: number, size: number) => box("trex", u32(0), u32(id), u32(1), u32(0), u32(size), u32(0));
  const start = [
    ...box("ftyp", ascii("isom"), u32(0)),
    ...box("moov", box("mvhd", u32(0)), empty("vide", 1), empty("meta", 2), box("mvex", usual(1, 8), usual(2, 0))),
  ];
  const piece = (from: number) => box(
    "moof",
    box("mfhd", u32(0), u32(1)),
    box("traf", box("tfhd", u32(0x2_00_00), u32(1)), box("trun", u32(1), u32(1), u32(from)), box("udta", place)),
    box("traf", box("tfhd", u32(0x2_00_00), u32(2)), box("trun", u32(0x2_01), u32(1), u32(from + 8), u32(place.length))),
    box("meta", place),
  );
  const length = piece(0).length;
  const bytes = new Uint8Array([...start, ...piece(length + 8), ...box("mdat", pictureBytes, place)]);
  return { bytes, picture: start.length + length + 8, pictureBytes };
}
