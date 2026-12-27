"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { isDriving } from "@loonext/shared";

import { useMemberNames } from "@/components/inbox/member-avatar";
import { NextStep } from "@/components/thread/next-step";
import { useOnMyWay } from "@/components/thread/on-my-way";
import { useT } from "@/i18n/provider";
import { taskDetailQueryOptions } from "@/lib/api/tasks";
import type { TaskOnMyWay } from "@/lib/api/types";
import { useActiveCompany, useCompanyId } from "@/lib/company/provider";
import { cn } from "@/lib/utils";

import { RunningLateDialog } from "./running-late-dialog";
import type { TaskClock } from "./task-clock";
import { formatTaskClock } from "./task-when";

/** Tells the customer somebody is driving there, on the day of the visit (D296), or that it will be later (D309). */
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
  const instead = offer.late ? { id: "late", label: t("tasks.planLate"), onSelect: () => setIsLate(true) } : undefined;
  return (
    <>
      {offer.choices.length > 0 && <NextStep {...action} instead={instead} />}
      {isLate && <RunningLateDialog people={[userId]} onClose={() => setIsLate(false)} />}
    </>
  );
}

/** Whoever told the customer they are coming, while they are on the road. A page left open doesn't keep them there. */
export function whoIsComing(said: TaskOnMyWay | null | undefined, clock: TaskClock) {
  const coming = said?.coming;
  return coming && isDriving(Date.parse(coming.there_at), clock.now.getTime()) ? coming : null;
}

/** What the customer was told about today, under their name. */
export function OnMyWayLine({ said, clock }: { said: TaskOnMyWay; clock: TaskClock }) {
  const t = useT();
  const { userId } = useActiveCompany();
  const names = useMemberNames();
  const coming = whoIsComing(said, clock);
  if (!coming && !said.failed) return null;
  return (
    <p className={cn("pb-2 pl-10 text-sm", !coming && "font-medium text-app-clay")}>
      {coming
        ? t(coming.by === userId ? "thread.leadYouOnTheWay" : "thread.leadOnTheWay", {
            name: names.get(coming.by) ?? t("tasks.aTeammate"),
            time: formatTaskClock(new Date(coming.there_at), clock, t).replaceAll(" ", "\u00A0"),
          })
        : t("inbox.forYouTextFailed")}
    </p>
  );
}
