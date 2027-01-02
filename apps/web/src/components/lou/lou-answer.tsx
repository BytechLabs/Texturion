"use client";

import { toast } from "sonner";

import { louBlocks } from "@/components/lou/lou-blocks";
import type { LouPiece } from "@/components/lou/lou-blocks";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/provider";
import type { LouPart, LouWords } from "@/lib/api/lou";
import { cn } from "@/lib/utils";

/** How each voice is drawn: a record's value stands out, and Loonext's own words stand back. */
const VOICES: Record<LouPiece["voice"], string> = {
  lou: "",
  own: "",
  record: "font-medium",
  server: "text-app-muted",
};

function Pieces({ pieces, own }: { pieces: readonly LouPiece[]; own: string }) {
  return pieces.map((piece, at) => (
    // The pieces of an answer never move, so their place is their key.
    // eslint-disable-next-line react/no-array-index-key
    <span key={at} className={VOICES[piece.voice]}>
      {piece.text}
      {piece.voice === "own" && <span className="text-app-muted"> {own}</span>}
    </span>
  ));
}

/**
 * What Lou answered, each piece drawn as whose words it is: Lou's own in
 * ordinary ink, a value read from a record stronger and a record's words in
 * quotation marks, and what Loonext itself says about the lookups in grey.
 */
export function LouAnswerText({ parts, words }: { parts: readonly LouPart[]; words: LouWords }) {
  const blocks = louBlocks(parts, words.quote);

  return (
    <div className="flex flex-col gap-1.5 text-base leading-relaxed text-app-ink">
      {blocks.map((block, at) => {
        // An answer is laid out once and never reordered.
        const key = `${block.kind}-${at}`;
        if (block.kind === "gap") return <div key={key} className="h-1.5" aria-hidden />;
        if (block.kind === "draft") return <LouDraft key={key} heading={words.draft} text={block.text} />;
        if (block.kind === "rows") {
          return (
            // Plain lines, since none of them can be pressed.
            <ul key={key} className="space-y-1.5">
              {block.rows.map((row, line) => (
                // eslint-disable-next-line react/no-array-index-key
                <li key={line} className="text-base break-words whitespace-pre-wrap md:text-sm">
                  <Pieces pieces={row} own={words.own} />
                </li>
              ))}
            </ul>
          );
        }
        // A line Loonext wrote, such as what was looked for over a list, stands back from Lou's sentences.
        const isOurs = block.pieces[0]?.voice === "server" && block.pieces.every((piece) => piece.voice === "server" || piece.voice === "record");
        return (
          <p key={key} className={cn("break-words whitespace-pre-wrap", isOurs && "text-[13px]")}>
            <Pieces pieces={block.pieces} own={words.own} />
          </p>
        );
      })}
    </div>
  );
}

/** A text Lou wrote for the person to send themselves. Nothing here sends it. */
function LouDraft({ heading, text }: { heading: string; text: string }) {
  const t = useT();

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("shell.louDraftCopied"));
    } catch {
      toast.error(t("thread.copyFailed"));
    }
  }

  return (
    <figure className="mt-1.5 space-y-2">
      <figcaption className="text-[13px] text-app-muted">{heading}</figcaption>
      <div className="space-y-3 rounded-app-card border border-app-line bg-app-paper px-4 py-3">
        <blockquote className="text-base break-words whitespace-pre-wrap md:text-sm">{text}</blockquote>
        <Button variant="outline" size="sm" onClick={() => void copy()}>
          {t("shell.louDraftCopy")}
        </Button>
      </div>
    </figure>
  );
}
