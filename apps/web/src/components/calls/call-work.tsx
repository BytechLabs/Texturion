"use client";

import { conversationLead } from "@loonext/shared";
import { usePathname, useRouter } from "next/navigation";

import { useMemberNames } from "@/components/inbox/member-avatar";
import { useTaskClock } from "@/components/tasks/task-clock";
import { groupTasks, taskGroup, taskLine, taskWhen, upperFirst } from "@/components/tasks/task-when";
import { useTaskDrawer } from "@/components/tasks/use-task-drawer";
import { crewLine, offerLine } from "@/components/thread/use-work";
import { useT } from "@/i18n/provider";
import { useConversationTasks } from "@/lib/api/tasks";
import type { ChecklistTask } from "@/lib/api/types";
import { useVisitOffers } from "@/lib/api/visit-offers";
import { useActiveCompany } from "@/lib/company/provider";
import { THREAD_PANEL_PARAM } from "@/lib/inbox/thread-href";
import { useNow } from "@/lib/use-now";

/** What the line says: the visit first, since that is what they call about, or the work when it has no day. */
export interface CallWork {
  words: string;
  detail: string;
  /** ", and 2 more", which is never cut off. */
  more: string;
  /** Somebody is going there. */
  isVisit: boolean;
  isLate: boolean;
  handleOpen: () => void;
}

/**
 * The work that is open for whoever is on the line (D366), as the line under their name in the
 * conversation would say it. Null until it is known, when nothing is open, and where it
 * would stand twice: in that conversation, and while that task is open.
 */
export function useCallWork(conversationId: string | null): CallWork | null {
  const t = useT();
  const router = useRouter();
  const isThere = usePathname() === `/inbox/${conversationId}`;
  const { openTask, openTaskId } = useTaskDrawer();
  const { userId } = useActiveCompany();
  const names = useMemberNames();
  const clock = useTaskClock(new Date(useNow()));
  const checklist = useConversationTasks(conversationId ?? "", { enabled: conversationId !== null });
  const offers = useVisitOffers({ conversationId: conversationId ?? "" }, conversationId !== null);

  const open = groupTasks((checklist.data?.data ?? []).filter((task) => !task.done), clock)
    .flatMap(({ rows }) => rows.map(({ task }) => task as ChecklistTask));
  const lead = conversationLead({
    now: clock.now.toISOString(),
    seen_until: null,
    payments: [],
    quotes: [],
    note: null,
    offers: offers.map((offer) => ({ task_id: offer.task_id, picked: offer.picked !== null })),
    tasks: open.map((task) => {
      const when = taskWhen(task, clock);
      const group = taskGroup(task, when, clock);
      return { id: task.id, today: group === "today", today_at: null, overdue: group === "overdue" };
    }),
  });
  const task = open.find((row) => row.id === lead?.id);
  const others = open.length - 1;
  if (!task || isThere || (others === 0 && openTaskId === task.id)) return null;

  const offer = offers.find((row) => row.task_id === task.id);
  const crew = crewLine(task, names, userId, t);
  const when = taskWhen(task, clock);
  const more = (what: string) => others > 0 ? t("thread.leadAndMore", { what, count: others }) : what;
  return {
    ...(offer || when
      ? { words: offer ? offerLine(offer, clock, t) : taskLine(task, crew, clock, t), detail: task.title, more: more("") }
      : { words: more(task.title), detail: upperFirst(crew), more: "" }),
    isVisit: !offer && when?.booked === true,
    isLate: taskGroup(task, when, clock) === "overdue",
    // It opens what it names: this one, or the list of them all.
    handleOpen: () => { if (others > 0) router.push(`/inbox/${conversationId}?${THREAD_PANEL_PARAM}=work`); else openTask(task.id); },
  };
}
