"use client";

import { SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";

import { AskField } from "@/components/lou/ask-field";
import { LouTurnRow } from "@/components/lou/lou-turn";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ItemRow } from "@/components/ui/item-row";
import { LoadError } from "@/components/ui/load-error";
import { LouIcon } from "@/components/ui/lou-icon";
import { PageFrame } from "@/components/ui/page-frame";
import { PageHeader } from "@/components/ui/page-header";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { MessageKey } from "@/i18n/provider";
import { useT } from "@/i18n/provider";
import { useAiSettings, useUpdateAiSettings } from "@/lib/api/ai-settings";
import { useAskLou } from "@/lib/api/ask-lou";
import { useActiveCompany } from "@/lib/company/provider";
import { cn } from "@/lib/utils";

const STARTERS: MessageKey[] = ["shell.louAskOwed", "shell.louAskTomorrow", "shell.louAskQuotes"];

/** Ask Lou about the workspace's own records. Nothing asked here is kept. */
export function LouPage() {
  const t = useT();
  const settings = useAiSettings();
  const { turns, isAsking, ask, askAgain, clear } = useAskLou();
  const latest = useRef<HTMLDivElement>(null);
  const last = turns.at(-1);
  const isEmpty = turns.length === 0;

  // The question stays at the top, so its answer is read from the first word.
  useEffect(() => {
    latest.current?.scrollIntoView({ block: "start" });
  }, [last?.id, last?.result]);

  return (
    <PageFrame className="flex shrink-0 grow flex-col pb-0 md:pb-0">
      <PageHeader
        title={t("shell.navLou")}
        secondary={
          <>
            {!isEmpty && (
              <Button variant="ghost" onClick={clear}>
                {t("shell.louAskClear")}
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
      {settings.isError && <LoadError variant="fill" onRetry={() => void settings.refetch()} />}
      {settings.data?.ask_lou === false && <AskingIsOff />}
      {settings.data?.ask_lou && (
        <div
          className={cn(
            "mx-auto flex w-full max-w-2xl grow flex-col pt-6",
            isEmpty && "justify-end md:justify-center md:pb-24",
          )}
        >
          {isEmpty ? (
            <div className="divide-y divide-app-line overflow-hidden rounded-app-card border border-app-line bg-app-paper md:order-last">
              {STARTERS.map((key) => (
                <ItemRow key={key} className="px-4" title={t(key)} onOpen={() => ask(t(key))} />
              ))}
            </div>
          ) : (
            <div className="flex grow flex-col gap-8 pb-4" aria-live="polite">
              {turns.map((turn) => (
                <div key={turn.id} ref={turn === last ? latest : undefined} className="scroll-mt-4">
                  <LouTurnRow turn={turn} onAskAgain={() => askAgain(turn)} />
                </div>
              ))}
            </div>
          )}
          <AskField isWaiting={isAsking} onAsk={ask} className="sticky bottom-0" />
        </div>
      )}
    </PageFrame>
  );
}

function AskingIsOff() {
  const t = useT();
  const { role } = useActiveCompany();
  const update = useUpdateAiSettings();
  const canTurnOn = role === "owner" || role === "admin";
  return (
    <EmptyState
      className="grow"
      icon={<LouIcon strokeWidth={1.75} />}
      title={t("shell.louAskOff")}
      description={canTurnOn ? undefined : t("shell.louAskOffHow")}
      action={
        canTurnOn && (
          <Button variant="outline" disabled={update.isPending} onClick={() => update.mutate({ ask_lou: true })}>
            {t("shell.louAskTurnOn")}
          </Button>
        )
      }
    />
  );
}
