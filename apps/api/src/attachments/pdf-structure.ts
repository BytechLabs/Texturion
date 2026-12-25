import { Buffer } from "node:buffer";
import { inflateSync } from "node:zlib";

import { openWithoutPassword } from "./pdf-encryption";
import type { StreamDecrypter } from "./pdf-encryption";

/**
 * Reads as much of a PDF as the attachment scan needs: the names it uses, the files it
 * carries, and whether a script runs without anybody touching a field. Object streams
 * are unpacked first, since most PDFs keep their objects in them.
 */
export interface PdfStructure {
  /** Which of the names we look for are in the file, however they are spelled. */
  names: Set<string>;
  /** The file names in its file specifications. */
  fileNames: string[];
  /** Part of the file could not be read. */
  isPartial: boolean;
  runsScriptByItself: () => boolean;
}

type PdfValue = PdfDict | PdfRef | PdfName | PdfValue[] | string | number | boolean | null;

interface PdfDict {
  kind: "dict";
  entries: Map<string, PdfValue>;
}

interface PdfRef {
  kind: "ref";
  id: number;
}

interface PdfName {
  kind: "name";
  name: string;
}

interface ObjectStream {
  text: string;
  /** Where the objects start, after the list of their numbers and offsets. */
  first: number;
}

interface ObjectLocation {
  text: string;
  start: number;
  end: number;
}

/** Unpacked bytes per file. A 25 MB PDF of ordinary pages needs a small part of this. */
const MAX_UNPACKED_BYTES = 32 * 1024 * 1024;
const MAX_NESTING = 64;
/** How far to look for what locks a file: a file says it once, or once per edit. */
const MAX_LOCK_MENTIONS = 64;
const MAX_LOCK_CHARS = 16 * 1024;
const MAX_ACTION_CHAIN = 16;
const MAX_FILE_NAME_CHARS = 4096;
/** Characters read as file names, and as objects a script might start from. */
const MAX_FILE_NAMES_TOTAL = 4 * 1024 * 1024;
const MAX_OBJECTS_TOTAL = 64 * 1024 * 1024;

const SPACE = "\0\t\n\f\r ";
const NAME = /\/([^\0\t\n\f\r ()<>[\]{}/%]*)/g;
const NAME_AT = new RegExp(NAME.source, "y");
const REF_AT = /(\d{1,10})[\0\t\n\f\r ]+\d{1,10}[\0\t\n\f\r ]+R(?![^\0\t\n\f\r ()<>[\]{}/%])/y;
const WORD_AT = /[^\0\t\n\f\r ()<>[\]{}/%]+/y;
const OBJECT_START = /(\d{1,10})[\0\t\n\f\r ]+(\d{1,10})[\0\t\n\f\r ]+obj/g;
const STREAM_KEYWORD = /endstream|stream[ \t]*(?:\r\n|\n|\r)/g;
const OBJECT_STREAM_HEADER = /^[\d\0\t\n\f\r ]*$/;

const SCAN_NAMES = new Set([
  "Launch",
  "JavaScript",
  "JS",
  "OpenAction",
  "AA",
  "EmbeddedFile",
  "EmbeddedFiles",
  "Encrypt",
]);
const ENCRYPTION_NAMES = new Set(["Encrypt"]);
const OBJECT_STREAM_NAMES = new Set(["ObjStm"]);
const SCRIPT_TRIGGERS = new Set(["OpenAction", "AA"]);
const FILE_NAME_KEYS = new Set(["F", "UF", "DOS", "Mac", "Unix"]);
/** What a form field runs while somebody fills it in: keystroke, format, validate, calculate. */
const FIELD_TRIGGERS = new Set(["K", "F", "V", "C"]);
const STRING_ESCAPES: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };

function unescapeName(name: string): string {
  return name.replaceAll(/#([0-9a-f]{2})/gi, (_, hex: string) =>
    String.fromCodePoint(Number.parseInt(hex, 16)));
}

function latin1(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
}

function matchAt(pattern: RegExp, text: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at;
  return pattern.exec(text);
}

/** The position after any white space and comments at `start`. */
function skipSpace(text: string, start: number): number {
  let at = start;
  while (at < text.length) {
    if (text[at] === "%") {
      while (at < text.length && text[at] !== "\r" && text[at] !== "\n") at += 1;
    } else if (SPACE.includes(text[at])) {
      at += 1;
    } else {
      break;
    }
  }
  return at;
}

/** Reads the `(literal)` or `<hex>` string at `at`, or null when there is none. */
function readString(text: string, at: number): { value: string; end: number } | null {
  if (text[at] === "<" && text[at + 1] !== "<") {
    const end = text.indexOf(">", at);
    if (end === -1) return null;
    const digits = text.slice(at + 1, end).replaceAll(/[^0-9a-f]/gi, "");
    const bytes = Buffer.from(digits.length % 2 === 0 ? digits : `${digits}0`, "hex");
    return { value: bytes.toString("latin1"), end: end + 1 };
  }
  if (text[at] !== "(") return null;

  const parts: string[] = [];
  let depth = 1;
  for (let i = at + 1; i < text.length; i++) {
    const char = text[i];
    if (char === "\\") {
      const octal = /^[0-7]{1,3}/.exec(text.slice(i + 1, i + 4))?.[0];
      if (octal) {
        parts.push(String.fromCodePoint(Number.parseInt(octal, 8) & 0xFF));
        i += octal.length;
        continue;
      }
      i += 1;
      // A backslash at the end of a line continues the string on the next one.
      if (text[i] === "\r" && text[i + 1] === "\n") i += 1;
      else if (text[i] !== "\r" && text[i] !== "\n") parts.push(STRING_ESCAPES[text[i]] ?? text[i] ?? "");
      continue;
    }
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (depth === 0) return { value: parts.join(""), end: i + 1 };
    parts.push(char);
  }
  return null;
}

/** Parses the value at `start`. Throws when the text is not one. */
function readValue(text: string, start: number, nesting = 0): { value: PdfValue; end: number } {
  if (nesting > MAX_NESTING) throw new Error("PDF value is nested too deeply");
  const at = skipSpace(text, start);

  if (text.startsWith("<<", at)) {
    const entries = new Map<string, PdfValue>();
    let next = skipSpace(text, at + 2);
    while (!text.startsWith(">>", next)) {
      const key = matchAt(NAME_AT, text, next);
      if (!key) throw new Error("PDF dictionary has no key");
      const { value, end } = readValue(text, next + key[0].length, nesting + 1);
      entries.set(unescapeName(key[1]), value);
      next = skipSpace(text, end);
    }
    return { value: { kind: "dict", entries }, end: next + 2 };
  }
  if (text[at] === "[") {
    const items: PdfValue[] = [];
    let next = skipSpace(text, at + 1);
    while (text[next] !== "]") {
      const { value, end } = readValue(text, next, nesting + 1);
      items.push(value);
      next = skipSpace(text, end);
    }
    return { value: items, end: next + 1 };
  }

  const string = readString(text, at);
  if (string) return string;
  const name = matchAt(NAME_AT, text, at);
  if (name) return { value: { kind: "name", name: unescapeName(name[1]) }, end: at + name[0].length };
  const ref = matchAt(REF_AT, text, at);
  if (ref) return { value: { kind: "ref", id: Number(ref[1]) }, end: at + ref[0].length };
  const word = matchAt(WORD_AT, text, at);
  if (!word) throw new Error("PDF value could not be read");
  if (word[0] === "true" || word[0] === "false") {
    return { value: word[0] === "true", end: at + word[0].length };
  }
  const number = Number(word[0]);
  return { value: Number.isNaN(number) ? null : number, end: at + word[0].length };
}

function isKind<K extends "dict" | "ref" | "name">(
  value: PdfValue | undefined,
  kind: K,
): value is Extract<PdfValue, { kind: K }> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && value.kind === kind;
}

function nameOf(value: PdfValue | undefined): string | null {
  return isKind(value, "name") ? value.name : null;
}

function mentions(text: string, wanted: ReadonlySet<string>): number {
  let count = 0;
  for (const [, name] of text.matchAll(NAME)) {
    if (wanted.has(unescapeName(name))) count += 1;
  }
  return count;
}

interface StreamObject {
  id: number;
  generation: number;
  dict: Map<string, PdfValue>;
}

/** The object whose dictionary ends `region`, or null when it cannot be read. */
function streamObject(region: string): StreamObject | null {
  let header: RegExpExecArray | null = null;
  for (const match of region.matchAll(OBJECT_START)) header = match;
  if (header === null) return null;
  try {
    const { value } = readValue(region, header.index + header[0].length);
    return isKind(value, "dict")
      ? { id: Number(header[1]), generation: Number(header[2]), dict: value.entries }
      : null;
  } catch {
    return null;
  }
}

/** The last value named `wanted` that `accepts` takes. A name can turn up in packed bytes by chance. */
function lastValue<T extends PdfValue>(
  text: string,
  wanted: string,
  accepts: (value: PdfValue) => value is T,
): T | null {
  const ends: number[] = [];
  for (const match of text.matchAll(NAME)) {
    if (unescapeName(match[1]) === wanted) ends.push(match.index + match[0].length);
  }
  for (const end of ends.slice(-MAX_LOCK_MENTIONS).toReversed()) {
    try {
      const { value } = readValue(text.slice(end, end + MAX_LOCK_CHARS), 0);
      if (accepts(value)) return value;
    } catch {
      // Not a value, so not the one the file means.
    }
  }
  return null;
}

function isLock(value: PdfValue): value is PdfDict | PdfRef {
  return isKind(value, "dict") || isKind(value, "ref");
}

function isFileId(value: PdfValue): value is string[] {
  return Array.isArray(value) && typeof value[0] === "string";
}

/** How to read the streams of a locked file, or null when it is not locked or cannot be opened. */
function streamDecrypter(text: string): StreamDecrypter | null {
  try {
    const lock = lastValue(text, "Encrypt", isLock);
    const object = isKind(lock, "ref") ? locateObjects(text, []).get(lock.id)?.at(-1) : undefined;
    const encrypt = object ? readValue(text, object.start).value : lock;
    if (encrypt === null || !isKind(encrypt, "dict") || nameOf(encrypt.entries.get("Filter")) !== "Standard") return null;
    const { entries } = encrypt;
    const bytes = (value: PdfValue | undefined) => Buffer.from(typeof value === "string" ? value : "", "latin1");
    const number = (key: string) => Number(entries.get(key) ?? 0);

    const version = number("V");
    let method: "RC4" | "AES" | "none" = "RC4";
    if (version >= 4) {
      const filterName = nameOf(entries.get("StmF")) ?? "Identity";
      const filters = entries.get("CF");
      const filter = isKind(filters, "dict") ? filters.entries.get(filterName) : undefined;
      const algorithm = isKind(filter, "dict") ? nameOf(filter.entries.get("CFM")) : null;
      if (filterName === "Identity") method = "none";
      else if (algorithm === "AESV2" || algorithm === "AESV3") method = "AES";
      else if (algorithm !== "V2") return null;
    }
    const fileId = lastValue(text, "ID", isFileId);
    return openWithoutPassword({
      version,
      revision: number("R"),
      keyBits: number("Length") || 40,
      method,
      ownerKey: bytes(entries.get("O")),
      userKey: bytes(entries.get("U")),
      sealedFileKey: bytes(entries.get("UE")),
      permissions: number("P"),
      isMetadataEncrypted: entries.get("EncryptMetadata") !== false,
      fileId: bytes(fileId?.[0]),
    });
  } catch {
    return null;
  }
}

function unpack(read: () => Uint8Array, dict: Map<string, PdfValue>, budget: number): string | null {
  if (budget <= 0) return null;
  try {
    const stored = dict.get("Filter");
    if (stored === undefined) {
      const data = read();
      return data.length > budget ? null : latin1(data);
    }
    const filters = Array.isArray(stored) ? stored : [stored];
    if (filters.length !== 1 || nameOf(filters[0]) !== "FlateDecode") return null;
    // A predictor rearranges the bytes. Nothing uses one on an object stream.
    if (dict.has("DecodeParms")) return null;
    return latin1(inflateSync(read(), { maxOutputLength: budget }));
  } catch {
    return null;
  }
}

/** Every object stream, with null in place of one that could not be unpacked. */
function objectStreams(
  bytes: Uint8Array,
  text: string,
  decrypt: StreamDecrypter | null,
): (ObjectStream | null)[] {
  const streams: (ObjectStream | null)[] = [];
  let budget = MAX_UNPACKED_BYTES;
  let regionStart = 0;
  for (const keyword of text.matchAll(STREAM_KEYWORD)) {
    const start = keyword.index + keyword[0].length;
    if (keyword[0] === "endstream") {
      regionStart = start;
      continue;
    }
    let dictEnd = keyword.index;
    while (dictEnd > regionStart && SPACE.includes(text[dictEnd - 1])) dictEnd -= 1;
    if (!text.startsWith(">>", dictEnd - 2)) continue;

    const region = text.slice(regionStart, dictEnd);
    regionStart = start;
    const object = streamObject(region);
    if (object === null) {
      if (mentions(region, OBJECT_STREAM_NAMES) > 0) streams.push(null);
      continue;
    }
    const { dict } = object;
    if (nameOf(dict.get("Type")) !== "ObjStm" && !(dict.has("First") && dict.has("N"))) continue;

    const end = text.indexOf("endstream", start);
    const stored = bytes.subarray(start, end === -1 ? bytes.length : end);
    const unpacked = unpack(() => decrypt?.(stored, object.id, object.generation) ?? stored, dict, budget);
    const first = dict.get("First");
    if (unpacked === null || typeof first !== "number" || !OBJECT_STREAM_HEADER.test(unpacked.slice(0, first))) {
      streams.push(null);
      continue;
    }
    budget -= unpacked.length;
    streams.push({ text: unpacked, first });
  }
  return streams;
}

export function readPdf(bytes: Uint8Array): PdfStructure {
  const text = latin1(bytes);
  const decrypt = mentions(text, ENCRYPTION_NAMES) > 0 ? streamDecrypter(text) : null;
  const streams = objectStreams(bytes, text, decrypt);
  const unpacked = streams.filter((stream) => stream !== null);

  const names = new Set<string>();
  const fileNames: string[] = [];
  let fileNameBudget = MAX_FILE_NAMES_TOTAL;
  for (const segment of [text, ...unpacked.map((stream) => stream.text)]) {
    for (const match of segment.matchAll(NAME)) {
      const name = unescapeName(match[1]);
      if (SCAN_NAMES.has(name)) names.add(name);
      if (!FILE_NAME_KEYS.has(name) || fileNameBudget <= 0) continue;
      const at = skipSpace(segment, match.index + match[0].length);
      const string = readString(segment.slice(at, at + MAX_FILE_NAME_CHARS), 0);
      const isUnended = string === null && (segment[at] === "(" || /^<[^<]/.test(segment.slice(at, at + 2)));
      fileNameBudget -= string?.end ?? (isUnended ? MAX_FILE_NAME_CHARS : 1);
      // UTF-16 names carry a byte-order mark and a zero beside every plain letter.
      if (string) fileNames.push(string.value.replaceAll(/^þÿ|^ÿþ|\0/g, ""));
    }
  }

  return {
    names,
    fileNames,
    isPartial:
      unpacked.length < streams.length ||
      mentions(text, OBJECT_STREAM_NAMES) > streams.length ||
      fileNameBudget <= 0,
    runsScriptByItself: () => runsScriptByItself(text, unpacked),
  };
}

function locateObjects(text: string, streams: ObjectStream[]): Map<number, ObjectLocation[]> {
  const objects = new Map<number, ObjectLocation[]>();
  const add = (id: number, location: ObjectLocation) => {
    const known = objects.get(id);
    if (known) known.push(location);
    else objects.set(id, [location]);
  };

  let previous: { id: number; start: number } | null = null;
  for (const match of text.matchAll(OBJECT_START)) {
    if (previous) add(previous.id, { text, start: previous.start, end: match.index });
    previous = { id: Number(match[1]), start: match.index + match[0].length };
  }
  if (previous) add(previous.id, { text, start: previous.start, end: text.length });

  for (const stream of streams) {
    const numbers = (stream.text.slice(0, stream.first).match(/\d+/g) ?? []).map(Number);
    const starts = numbers.filter((_, index) => index % 2 === 1).map((offset) => stream.first + offset);
    for (const [index, start] of starts.entries()) {
      add(numbers[index * 2], { text: stream.text, start, end: starts[index + 1] ?? stream.text.length });
    }
  }
  return objects;
}

/** Throws when an object cannot be read, so the caller can judge by names alone. */
function runsScriptByItself(text: string, streams: ObjectStream[]): boolean {
  const objects = locateObjects(text, streams);
  let budget = MAX_OBJECTS_TOTAL;
  const read = (location: ObjectLocation): PdfValue => {
    const { value, end } = readValue(location.text, location.start);
    budget -= end - location.start;
    if (budget < 0) throw new Error("PDF has too much to read");
    return value;
  };
  /** An edited file can define an object twice, and viewers differ on which one counts. */
  const resolve = (value: PdfValue | undefined): PdfValue[] => {
    if (isKind(value, "ref")) return (objects.get(value.id) ?? []).map(read);
    return value === undefined ? [] : [value];
  };

  const isScript = (action: PdfValue | undefined, chain = 0): boolean => {
    if (chain > MAX_ACTION_CHAIN) return true;
    return resolve(action).some((value) => {
      if (!isKind(value, "dict")) return false;
      const { entries } = value;
      const next = resolve(entries.get("Next")).flat();
      return (
        entries.has("JS") ||
        resolve(entries.get("S")).some((type) => nameOf(type) === "JavaScript") ||
        next.some((following) => isScript(following, chain + 1))
      );
    });
  };

  let triggersRead = 0;
  const startsScript = (value: PdfValue): boolean => {
    if (Array.isArray(value)) return value.some(startsScript);
    if (!isKind(value, "dict")) return false;
    const { entries } = value;
    for (const name of SCRIPT_TRIGGERS) if (entries.has(name)) triggersRead += 1;
    const isField = entries.has("FT") || entries.has("T") || nameOf(entries.get("Subtype")) === "Widget";
    const actions = resolve(entries.get("AA")).flatMap((triggers) =>
      isKind(triggers, "dict") ? [...triggers.entries] : [],
    );
    return (
      isScript(entries.get("OpenAction")) ||
      actions.some(([trigger, action]) => !(isField && FIELD_TRIGGERS.has(trigger)) && isScript(action)) ||
      [...entries.values()].some(startsScript)
    );
  };

  for (const location of [...objects.values()].flat()) {
    if (mentions(location.text.slice(location.start, location.end), SCRIPT_TRIGGERS) === 0) continue;
    if (startsScript(read(location))) return true;
  }
  const triggersNamed = [text, ...streams.map((stream) => stream.text)]
    .reduce((total, segment) => total + mentions(segment, SCRIPT_TRIGGERS), 0);
  if (triggersRead < triggersNamed) throw new Error("PDF has a trigger outside its objects");
  return false;
}
