import type { LouPart } from "@/lib/api/lou";

/** Whose words a run of text is. */
export type LouVoice = "lou" | "record" | "server" | "own";

export interface LouPiece {
  voice: LouVoice;
  text: string;
}

/** An answer as the screen lays it out: lines of text, plain rows, and drafts to copy. */
export type LouBlock =
  | { kind: "line"; pieces: LouPiece[] }
  | { kind: "rows"; rows: LouPiece[][] }
  | { kind: "draft"; text: string }
  | { kind: "gap" };

/** A value or one of the server's lines that ends in a full stop closes the sentence itself. */
function closesItself(part: LouPart | undefined): boolean {
  if (!part?.text.endsWith(".")) return false;
  return part.kind === "server" || (part.kind === "record" && part.shape === "value");
}

/**
 * Lay an answer's pieces out in their order, leaving none out. The server
 * starts each row of a list with "- " on a line of its own, and those lines
 * become rows. What Lou put in a draft, the record's values in it included,
 * becomes one block. A record's own words stand in quotation marks everywhere
 * else, so nobody takes a customer's sentence for Lou's.
 */
export function louBlocks(parts: readonly LouPart[], quote: readonly [string, string]): LouBlock[] {
  const blocks: LouBlock[] = [];
  let line: LouPiece[] = [];
  let draft: string | null = null;
  let last: LouPart | undefined;
  /** A draft has just ended, and the line break that ends it is still to come. */
  let isAfterDraft = false;

  const endLine = () => {
    const [first, ...rest] = line;
    line = [];
    const before = blocks.at(-1);
    if (first === undefined) {
      if (before !== undefined && before.kind !== "gap" && !isAfterDraft) blocks.push({ kind: "gap" });
      isAfterDraft = false;
      return;
    }
    isAfterDraft = false;
    if (first.voice !== "server" || !first.text.startsWith("- ")) {
      blocks.push({ kind: "line", pieces: [first, ...rest] });
      return;
    }
    const start = first.text.slice(2);
    const row = start === "" ? rest : [{ voice: first.voice, text: start }, ...rest];
    if (row.length === 0) return;
    if (before?.kind === "rows") before.rows.push(row);
    else blocks.push({ kind: "rows", rows: [row] });
  };
  const endDraft = () => {
    if (draft === null) return;
    const text = draft.trim();
    if (text !== "") blocks.push({ kind: "draft", text });
    draft = null;
    isAfterDraft = text !== "";
  };

  for (const part of parts) {
    // A value that ends in a full stop, such as "2:30 p.m.", at the end of a sentence.
    const isDoubled = (part.kind === "lou" || part.kind === "draft") && part.text.startsWith(".") && closesItself(last);
    const text = isDoubled ? part.text.slice(1) : part.text;
    last = part;
    if (part.kind === "draft" || (part.kind === "record" && part.draft === true)) {
      if (draft === null && line.length > 0) endLine();
      draft = (draft ?? "") + text;
      continue;
    }
    endDraft();
    const shown = part.kind === "record" && part.shape === "words" ? `${quote[0]}${text}${quote[1]}` : text;
    // A count or a sum the server worked out from the records is read as a record's value is.
    const voice = part.kind === "server" && part.shape === "value" ? "record" : part.kind;
    for (const [at, piece] of shown.split("\n").entries()) {
      if (at > 0) endLine();
      if (piece !== "") line.push({ voice, text: piece });
    }
  }
  endDraft();
  if (line.length > 0) endLine();
  while (blocks.at(-1)?.kind === "gap") blocks.pop();
  return blocks;
}
