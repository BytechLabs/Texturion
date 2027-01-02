"use client";

import { LouAnswerText } from "@/components/lou/lou-answer";
import { LouProposals } from "@/components/lou/lou-proposals";
import type { LouActions } from "@/components/lou/lou-proposals";
import { AiOrb } from "@/components/ui/ai-orb";
import { LoadError } from "@/components/ui/load-error";
import type { MessageKey } from "@/i18n/provider";
import { useT } from "@/i18n/provider";
import { canAskLouAgain } from "@/lib/api/lou";
import type { LouOutcome, LouTurn } from "@/lib/api/lou";

/** What to say when there is no answer to show. An outcome not named here says only that it didn't work. */
const NO_ANSWER: Partial<Record<LouOutcome, MessageKey>> = {
  busy: "shell.louBusy",
  stepped_back: "shell.louBusy",
  out_of_budget: "shell.louTooMuch",
  out_of_time: "shell.louTooMuch",
  out_of_turns: "shell.louTooMuch",
  not_shown: "shell.louUnclear",
  not_allowed: "shell.louNotAllowed",
  not_set_up: "shell.louNotSetUp",
  no_plan: "thread.louPausedForBilling",
  over_day: "shell.louDayLimit",
  over_month: "shell.louLimitReached",
};

/** One question and what Lou said to it. */
export function LouTurnRow({
  turn,
  isDeciding,
  actions,
  onAskAgain,
}: {
  turn: LouTurn;
  isDeciding: boolean;
  actions: LouActions;
  onAskAgain: () => void;
}) {
  const t = useT();
  const { result } = turn;
  const words = result?.parts.length ? result.words : null;
  return (
    <article className="space-y-4">
      <p className="app-bubble-out ml-auto w-fit max-w-[85%] rounded-app-bub px-3.5 py-2.5 text-base break-words whitespace-pre-wrap [border-top-right-radius:5px] md:text-sm">
        {turn.question}
      </p>
      {result === null && (
        <p className="flex items-center gap-2 text-base text-app-muted md:text-sm">
          <AiOrb state="thinking" size={16} />
          {t("shell.louLooking")}
        </p>
      )}
      {result !== null && words !== null && <LouAnswerText parts={result.parts} words={words} />}
      <LouProposals turn={turn} isDeciding={isDeciding} actions={actions} />
      {result !== null && words === null && (
        <LoadError
          variant="inline"
          message={t(NO_ANSWER[result.outcome] ?? "shell.louFailed")}
          onRetry={canAskLouAgain(result.outcome) ? onAskAgain : undefined}
        />
      )}
    </article>
  );
}
