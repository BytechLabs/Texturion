"use client";

import { useMemo } from "react";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { LoadError } from "@/components/ui/load-error";
import { Button } from "@/components/ui/button";
import { Timestamp } from "@/components/ui/timestamp";
import { useMemberNames } from "@/components/inbox/member-avatar";
import { useTaskDrawer } from "@/components/tasks/use-task-drawer";
import { useLocale } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { useConversationEvents } from "@/lib/api/conversations";
import { useMessages } from "@/lib/api/messages";
import { useConversationTasks } from "@/lib/api/tasks";
import { flattenPages } from "@/lib/api/pagination";
import type { ConversationEvent } from "@/lib/api/types";

import { eventsAmongTexts } from "./clusters";
import { eventTarget } from "./event-target";
import { foldEvents } from "./fold-events";
import { eventSentence } from "./system-line";

/** What the conversation already shows, or what says nothing on its own. */
function isToldElsewhere(event: ConversationEvent, shown: ReadonlySet<ConversationEvent>): boolean {
  return shown.has(event) || event.type === "call_completed" || event.type === "missed_call" || event.type === "note_attachment_added";
}

/**
 * What happened in a conversation that nobody said (D245): who took it, closed
 * it, quoted it or got paid, newest first. It used to sit between the texts.
 */
export function History({ conversationId, onJump }: { conversationId: string; onJump: (messageId: string) => void }) {
  const { t, locale } = useLocale();
  const names = useMemberNames();
  const { openTask } = useTaskDrawer();
  const timeZone = useCompany().data?.timezone;
  const query = useConversationEvents(conversationId);
  const messages = useMessages(conversationId);
  const bodies = useMemo(() => new Map(flattenPages(messages.data).map((m) => [m.id, m.body])), [messages.data]);
  const tasks = useConversationTasks(conversationId).data?.data;
  const rows = useMemo(() => {
    const events = flattenPages(query.data);
    const shown = new Set(eventsAmongTexts(events));
    const memberName = (userId: string | null) => (userId ? names.get(userId) ?? t("thread.aTeammate") : null);
    return foldEvents(events.filter((event) => !isToldElsewhere(event, shown)))
      .toSorted((a, b) => b.created_at.localeCompare(a.created_at))
      .map((event) => ({ event, sentence: eventSentence(event, memberName, (id) => bodies.get(id), t, locale, timeZone) }))
      .filter(({ sentence }) => sentence);
  }, [query.data, names, bodies, t, locale, timeZone]);

  if (query.isPending) return <ListSkeleton rows={4} lines={2} label={t("activity.loading")} className="p-4" />;
  if (query.isLoadingError) {
    return <LoadError className="p-6" message={t("activity.loadFailed")} onRetry={() => void query.refetch()} />;
  }
  if (rows.length === 0) return <p className="px-4 py-3 text-[14px] text-app-muted">{t("thread.nothingHappened")}</p>;

  return (
    <div className="py-2">
      <ul>
        {rows.map(({ event, sentence }) => {
          const target = eventTarget(event);
          // A line about a task doesn't say which one, so the task's name leads it.
          const about = target?.kind === "task" && tasks?.find((task) => task.id === target.id)?.title;
          const words = (
            <>
              <span className="block break-words text-[14px]">{about || sentence}</span>
              <span className="block break-words text-[13px] text-app-muted">
                {about && `${sentence}, `}
                <Timestamp at={event.created_at} style="long" />
              </span>
            </>
          );
          return (
            <li key={event.id}>
              {target ? (
                <button
                  type="button"
                  onClick={() => (target.kind === "task" ? openTask(target.id) : onJump(target.id))}
                  className="block w-full px-4 py-2 text-left transition-colors hover:bg-app-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  {words}
                </button>
              ) : (
                <div className="px-4 py-2">{words}</div>
              )}
            </li>
          );
        })}
      </ul>
      {query.hasNextPage && (
        <Button type="button" variant="ghost" size="sm" className="ml-1" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
          {t(query.isFetchingNextPage ? "activity.loadingMore" : "activity.showEarlier")}
        </Button>
      )}
    </div>
  );
}
