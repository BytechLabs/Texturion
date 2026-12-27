"use client";

import { X } from "lucide-react";
import type { KeyboardEvent, MouseEvent } from "react";

import { AiOrb } from "@/components/ui/ai-orb";
import { useT } from "@/i18n/provider";

/** A click that Enter or Space produced, rather than a pointer. */
const fromKeyboard = (event: MouseEvent) => event.detail === 0;

/**
 * #716: Lou offering a catch-up, as one line above the composer's Lou orb.
 *
 * It asks for nothing by itself: pressing it is what spends a call, and
 * putting it away is never a dead end, because the header menu keeps the same
 * words. A hairline and paper, no shadow and no motion of its own: it is a
 * remark beside the input, not a layer over it.
 */
export function CatchUpHint({
  onRecap,
  onNotNow,
  returnFocus,
}: {
  onRecap: () => void;
  onNotNow: () => void;
  /**
   * Where focus goes after a keyboard answer, since the control that held it is
   * gone. Not called for a tap: focusing the input on a phone opens the keyboard.
   */
  returnFocus: () => void;
}) {
  const t = useT();
  const answer = (act: () => void, keyboard: boolean) => {
    act();
    if (keyboard) returnFocus();
  };
  function handleEscape(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    answer(onNotNow, true);
  }
  return (
    <div className="mx-auto max-w-[42rem] px-1 pb-2">
      <div
        role="status"
        className="inline-flex max-w-full items-center rounded-full border border-app-line bg-app-paper"
      >
        <button
          type="button"
          // Says what pressing it does, because pressing it is what costs.
          title={t("thread.louReadsRecent")}
          onClick={(event) => answer(onRecap, fromKeyboard(event))}
          onKeyDown={handleEscape}
          className="tap-target flex min-h-9 items-center gap-2 rounded-l-full py-1 pl-3 pr-1 text-[13px] font-medium text-app-ink transition-colors duration-150 ease-out hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <AiOrb size={14} />
          {t("thread.catchMeUp")}
        </button>
        <button
          type="button"
          aria-label={t("thread.notNow")}
          onClick={(event) => answer(onNotNow, fromKeyboard(event))}
          onKeyDown={handleEscape}
          className="tap-target flex size-9 shrink-0 items-center justify-center rounded-full text-app-muted transition-colors duration-150 ease-out hover:bg-app-hover hover:text-app-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" strokeWidth={1.75} aria-hidden />
        </button>
      </div>
    </div>
  );
}
