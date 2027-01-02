"use client";

import { useQueryClient } from "@tanstack/react-query";
import { MessageCircleWarning, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { isDriving } from "@loonext/shared";

import { useMemberNames } from "@/components/inbox/member-avatar";
import { NextStep } from "@/components/thread/next-step";
import { useOnMyWay } from "@/components/thread/on-my-way";
import type { NextAction } from "@/components/thread/use-money";
import { useT } from "@/i18n/provider";
import { useOfferLateText } from "@/lib/api/scheduled-messages";
import { taskDetailQueryOptions } from "@/lib/api/tasks";
import type { TaskOnMyWay } from "@/lib/api/types";
import { useActiveCompany, useCompanyId } from "@/lib/company/provider";
import { cn } from "@/lib/utils";

import { askToText, useAskedNow } from "./ask-to-text";
import { RunningLateDialog } from "./running-late-dialog";
import type { TaskClock } from "./task-clock";
import { formatTaskClock } from "./task-when";

/**
 * What the customer was told about today. While somebody is being asked about the text with the new time, it says
 * no less but asks nothing: the question is the one place that does. Once they press Send, the old time is forgotten.
 */
export function useTold(taskId: string, said: TaskOnMyWay | null | undefined): TaskOnMyWay | null | undefined {
  const isAsked = useAskedNow().some(({ task_id }) => task_id === taskId);
  if (said && isAsked) return { ...said, tell: false, late: false, choices: [] };
  return said?.sending ? { ...said, expected: null } : said;
}

/** Brings back the text with the time a visit has now, for a customer who still expects the old one (D313). */
export function useTellThem(taskId: string): NextAction {
  const t = useT();
  const offer = useOfferLateText();
  const label = t("tasks.tellThem");
  return {
    label,
    busy: offer.isPending,
    actions: [{ id: "tell", label, onSelect: () => offer.mutate(taskId, {
      onSuccess: ({ offers }) => askToText({ tasks: [taskId], offers, t }),
      onError: () => toast.error(t("common.somethingWentWrong")),
    }) }],
  };
}

/**
 * Tells the customer somebody is driving there, on the day of the visit (D296), or that it will be later (D313).
 * On the road only that is left to say, in the same place. Somebody who still expects an earlier time hears that first.
 */
export function OnMyWayButton({ taskId, offer }: { taskId: string; offer: TaskOnMyWay }) {
  const t = useT();
  const companyId = useCompanyId();
  const { userId } = useActiveCompany();
  const [isLate, setIsLate] = useState(false);
  const queryClient = useQueryClient();
  const { queryKey } = taskDetailQueryOptions(companyId, taskId);
  const { action } = useOnMyWay(offer.conversation_id, offer.choices, () => {
    queryClient.setQueryData(queryKey, (task) => task && { ...task, on_my_way: { ...offer, choices: [] } });
    // The task then says who is coming, to everybody.
    void queryClient.invalidateQueries({ queryKey, exact: true });
  });
  const tellThem = useTellThem(taskId);
  const late = offer.late ? { id: "late", label: t("tasks.planLate"), onSelect: () => setIsLate(true) } : undefined;
  if (offer.tell) return <NextStep {...tellThem} />;
  return (
    <>
      {offer.choices.length > 0 && <NextStep {...action} instead={late} />}
      {offer.choices.length === 0 && late && <NextStep label={late.label} actions={[late]} />}
      {isLate && <RunningLateDialog people={[userId]} onClose={() => setIsLate(false)} />}
    </>
  );
}

/** Whoever told the customer they are coming, while they are on the road. A page left open doesn't keep them there. */
export function whoIsComing(said: TaskOnMyWay | null | undefined, clock: TaskClock) {
  const coming = said?.coming;
  return coming && isDriving(Date.parse(coming.there_at), clock.now.getTime()) ? coming : null;
}

/** Whether there is anything to say under the customer's name. */
export function saysSo(said: TaskOnMyWay | null | undefined, clock: TaskClock): boolean {
  return Boolean(whoIsComing(said, clock) ?? said?.expected ?? said?.failed);
}

/** What the customer was told about today, under their name. Amber once that no longer holds and they don't know. */
export function OnMyWayLine({ said, clock }: { said: TaskOnMyWay; clock: TaskClock }) {
  const t = useT();
  const { userId } = useActiveCompany();
  const names = useMemberNames();
  const coming = whoIsComing(said, clock);
  const told = coming ?? said.expected;
  if (!saysSo(said, clock)) return null;
  function words({ by, there_at: thereAt }: { by: string; there_at: string }) {
    const [you, other] = coming
      ? ["thread.leadYouOnTheWay", "thread.leadOnTheWay"] as const
      : ["tasks.stillExpectsYou", "tasks.stillExpects"] as const;
    return t(by === userId ? you : other, {
      name: names.get(by) ?? (coming ? t("tasks.aTeammate") : t("tasks.aTeammate").toLowerCase()),
      time: formatTaskClock(new Date(thereAt), clock, t).replaceAll(" ", "\u00A0"),
    });
  }
  const Sign = told ? TriangleAlert : MessageCircleWarning;
  return (
    <p className={cn("px-2 text-sm", !coming && "flex gap-1.5 font-medium", !coming && (told ? "text-warning" : "text-app-clay"))}>
      {!coming && <Sign className="mt-0.5 size-4 shrink-0" strokeWidth={2} aria-hidden />}
      {told ? words(told) : t("inbox.forYouTextFailed")}
    </p>
  );
}
