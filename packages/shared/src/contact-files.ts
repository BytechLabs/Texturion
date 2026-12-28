/**
 * How the bytes of a contacts file become text and lines.
 *
 * The server refuses an import whose declared columns or properties are not the ones it
 * reads itself, so the apps have to read a file exactly as it does. Kotlin and Swift
 * have copies (`ContactFile.kt`, `ContactFile.swift`), and `vectors/contact-files.json`
 * holds the cases every one of them runs.
 */

/** Bytes 80 to 9F in Windows-1252. The other bytes are the same as in Unicode. */
const WINDOWS_1252 =
  "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ";

/**
 * The file as text, without a byte-order mark.
 *
 * Excel on Windows saves a plain CSV in Windows-1252, where "René" is not UTF-8 and used
 * to be stored as "Ren�". Accented letters that did arrive as UTF-8 mean the file is
 * UTF-8 with a damaged spot, so it stays UTF-8.
 */
export function contactFileText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    const text = new TextDecoder().decode(bytes);
    if (/[^\0-\u007F\uFFFD]/.test(text)) return text;
  }
  const codes = Uint16Array.from(bytes, (byte) =>
    byte >= 0x80 && byte <= 0x9F ? WINDOWS_1252.charCodeAt(byte - 0x80) : byte,
  );
  let text = "";
  for (let at = 0; at < codes.length; at += 8192) {
    text += String.fromCharCode(...codes.subarray(at, at + 8192));
  }
  return text;
}

/** The first of these wins a tie: a heading may hold a comma, but not a tab. */
const DELIMITERS = ["\t", ",", ";"] as const;

/**
 * What separates the columns: whichever of the three the header row uses most, outside
 * quotes. Excel writes semicolons where the comma is the decimal sign, as in French.
 */
export function contactFileDelimiter(text: string): "," | ";" | "\t" {
  const counts = { ",": 0, ";": 0, "\t": 0 };
  let quoted = false;
  let started = false;
  for (const char of text) {
    if (char === '"') {
      quoted = !quoted;
      started = true;
    } else if (!quoted) {
      if (char === "," || char === ";" || char === "\t") counts[char] += 1;
      else if (char !== "\n" && char !== "\r") started ||= char.trim() !== "";
      else if (started) break;
    }
  }
  const most = Math.max(...Object.values(counts));
  return (most > 0 && DELIMITERS.find((delimiter) => counts[delimiter] === most)) || ",";
}

/** One line of a vCard after joining, and where it starts in the file. */
export interface VCardLine {
  text: string;
  /** 1-based. */
  line: number;
  /** The line where a BEGIN or END was joined into this one, which merges two people. */
  swallowed: number | null;
}

const DELIMITER = /^(BEGIN|END):VCARD$/i;

/** Whether a line says its value is quoted-printable: `FN;ENCODING=QUOTED-PRINTABLE:Zo=C3=AB`. */
function isQuotedPrintable(line: string): boolean {
  return line
    .slice(0, Math.max(line.indexOf(":"), 0))
    .split(";")
    .slice(1)
    .some((parameter) => /^(ENCODING=)?QUOTED-PRINTABLE$/i.test(parameter.trim()));
}

/**
 * The lines of a vCard, with the ones that were cut in two joined again.
 *
 * A line starting with a space or tab continues the one before it. In a quoted-printable
 * value, which is how Android and Outlook write accented letters in a vCard 2.1, a line
 * ending in `=` continues on the next.
 */
export function vcardLines(text: string): VCardLine[] {
  const lines: VCardLine[] = [];
  let encoded = false;
  let open = false;
  for (const [index, raw] of text.replaceAll(/\r\n?/g, "\n").split("\n").entries()) {
    const delimiter = DELIMITER.test(raw.trim());
    const folded = raw.startsWith(" ") || raw.startsWith("\t");
    const before: VCardLine | undefined = folded || (open && !delimiter) ? lines.at(-1) : undefined;
    if (!before) encoded = isQuotedPrintable(raw);
    // After an `=` the space belongs to the value.
    const piece: string = before && !open ? raw.slice(1) : raw;
    open = encoded && piece.endsWith("=");
    const kept = open ? piece.slice(0, -1) : piece;
    if (before) {
      before.text += kept;
      if (delimiter) before.swallowed ??= index + 1;
    } else {
      lines.push({ text: kept, line: index + 1, swallowed: null });
    }
  }
  return lines;
}

/**
 * A line's value in ordinary letters. What was encoded comes back in the escaped form
 * the rest of a vCard uses, so an encoded `;` is not taken for the end of a part.
 */
export function vcardValue(line: string, value: string): string {
  if (!isQuotedPrintable(line)) return value;
  return value.replaceAll(/(?:=[0-9A-F]{2})+/gi, (codes) =>
    contactFileText(
      Uint8Array.from(codes.slice(1).split("="), (code) => Number.parseInt(code, 16)),
    )
      // The database can't hold a zero character.
      .replaceAll("\0", "")
      .replaceAll(/\r\n?|\n/g, String.raw`\n`)
      .replaceAll(/\\.|;/g, (found) => (found === ";" ? String.raw`\;` : found)),
  );
}
