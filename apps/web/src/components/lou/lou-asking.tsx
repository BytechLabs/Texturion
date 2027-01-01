"use client";

import { SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef } from "react";

import { AskField } from "@/components/lou/ask-field";
import { LouTurnRow } from "@/components/lou/lou-turn";
import { Button } from "@/components/ui/button";
import { ItemRow } from "@/components/ui/item-row";
import { PageFrame } from "@/components/ui/page-frame";
import { PageHeader } from "@/components/ui/page-header";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { MessageKey } from "@/i18n/provider";
import { useT } from "@/i18n/provider";
import { useLou } from "@/lib/api/lou";
import { cn } from "@/lib/utils";

const STARTERS: MessageKey[] = ["shell.louStartToday", "shell.louStartWaiting", "shell.louStartUnpaid"];
/** Where Lou may propose changes, one of the three asks for one, so the first screen shows that it can. */
const STARTERS_ACTING: MessageKey[] = ["shell.louStartToday", "shell.louStartWaiting", "shell.louStartAssign"];

/** Ask Lou about the workspace's own records. Nothing asked here is kept once the page is reloaded. */
export function LouAsking({ canAct = false }: { canAct?: boolean }) {
  const t = useT();
  const { turns, isAsking, ask, askAgain, clear, confirm, dismiss, undo } = useLou();
  const actions = useMemo(() => ({ confirm, dismiss, undo }), [confirm, dismiss, undo]);
  const latest = useRef<HTMLDivElement>(null);

  const last = turns.at(-1);
  const isEmpty = turns.length === 0;

  // The question stays at the top, so its answer is read from the first word.
  useEffect(() => {
    latest.current?.scrollIntoView({ block: "start" });
  }, [last?.id, last?.result]);

  // The page's one filled button goes to the newest answer that still has something to decide.
  const deciding = turns.findLast((turn) => turn.result?.waiting.some((one) => turn.decided[one.id] === undefined) === true);
  return (
    <PageFrame className="flex shrink-0 grow flex-col pb-0 md:pb-0">
      <PageHeader
        title={t("shell.navLou")}
        secondary={
          <>
            {!isEmpty && (
              // Clearing while a press is on its way would hide how it ended.
              <Button variant="ghost" disabled={turns.some((turn) => turn.pressing.length > 0)} onClick={clear}>
                {t("shell.louClear")}
              </Button>
            )}
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button asChild variant="ghost" size="icon">
                    <Link href="/settings/ai" aria-label={t("shell.louSettings")}>
                      <SlidersHorizontal className="size-4" strokeWidth={1.75} aria-hidden />
                    </Link>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("shell.louSettings")}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </>
        }
      />
      <div
        className={cn(
          "mx-auto flex w-full max-w-2xl grow flex-col pt-6",
          isEmpty && "justify-end md:justify-center md:pb-24",
        )}
      >
        {isEmpty ? (
          <div className="divide-y divide-app-line overflow-hidden rounded-app-card border border-app-line bg-app-paper md:order-last">
            {(canAct ? STARTERS_ACTING : STARTERS).map((key) => (
              <ItemRow key={key} className="px-4" title={t(key)} onOpen={() => ask(t(key))} />
            ))}
          </div>
        ) : (
          <div className="flex grow flex-col gap-8 pb-4" aria-live="polite">
            {turns.map((turn) => (
              <div key={turn.id} ref={turn === last ? latest : undefined} className="scroll-mt-4">
                <LouTurnRow turn={turn} isDeciding={turn === deciding} actions={actions} onAskAgain={() => askAgain(turn)} />
              </div>
            ))}
          </div>
        )}
        <AskField
          isWaiting={isAsking}
          onAsk={ask}
          placeholder={t(canAct ? "shell.louAskFieldActs" : "shell.louAskField")}
          className="sticky bottom-0"
        />
      </div>
    </PageFrame>
  );
}
