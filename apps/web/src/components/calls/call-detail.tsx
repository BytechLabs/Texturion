"use client";

import { ArrowLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { ActivityTimeline } from "@/components/activity/activity-timeline";
import { BlockedBadge, OptedOutBadge } from "@/components/blocked/blocked-badge";
import { CallActionsMenu, useCallActions } from "@/components/calls/call-actions";
import { MakeCallTask } from "@/components/calls/make-call-task";
import { VoicemailIntakeSummary } from "@/components/calls/voicemail-intake-summary";
import { VoicemailPlayer } from "@/components/calls/voicemail-player";
import { VoicemailTranscript } from "@/components/calls/voicemail-transcript";
import { LoadError } from "@/components/ui/load-error";
import { Button } from "@/components/ui/button";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { RecordHeader } from "@/components/ui/record-header";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { useCall } from "@/lib/api/calls";
import { useSourceTasks } from "@/lib/api/tasks";
import type { CallDetail as CallDetailRow } from "@/lib/api/types";
import type { RecordAction } from "@/lib/record-actions/types";
import { cn } from "@/lib/utils";
import { transcriptState } from "./call-detail-copy";
import { callerName, callOutcomeLabel, isStillMissed } from "@/lib/format/call";
import { Timestamp } from "@/components/ui/timestamp";
import { formatPhone } from "@/lib/format/phone";
import { useDocumentTitle } from "@/lib/push/document-title";

/**
 * #336 — a call finally has an address.
 *
 * Conversations, contacts and tasks each had a permalink; a call was a row in
 * a list. That absence propagated: a voicemail search hit had nowhere to land,
 * "listen to this one" was a sentence with no link in it, and a missed-call
 * notification could only drop somebody on the list to hunt.
 *
 * THE SHAPE IS A DOCUMENT, NOT A DASHBOARD. Somebody arrives here from a
 * notification or a link a colleague sent, usually to answer one question:
 * what did this person say, or who dealt with it. So the page reads top to
 * bottom — who called, what happened, the words, then the ways onward — and
 * puts the transcript above the fold rather than behind a player.
 * *Applying: Prioritize Intent — build around the core action before adding
 * anything decorative.*
 */

/** Also the route's loading.tsx, so the click and the read show one frame. */
export function CallDetailSkeleton() {
  const t = useT();
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:px-6">
      <div className="space-y-3" aria-label={t("shell.loadingCall")}>
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full rounded-lg" />
      </div>
    </div>
  );
}

function AllCallsLink() {
  const t = useT();
  return (
    <Button variant="ghost" size="sm" asChild className="-ml-2">
      <Link href="/calls">
        <ArrowLeft strokeWidth={1.75} aria-hidden />
        {t("shell.allCalls")}
      </Link>
    </Button>
  );
}

/** Calling back is what this page leads to, then a text. The name opens the contact, and the rest is the menu. */
const ON_PAGE = new Set(["call-back", "text"]);

function OnPageActions({ actions, blocked }: { actions: readonly RecordAction[]; blocked: boolean }) {
  return actions.filter((action) => action.allowed && ON_PAGE.has(action.id)).map(({ id, label, icon: Icon, disabled, onSelect }) => (
    <Button
      key={id}
      type="button"
      variant={id === "call-back" && !blocked ? "default" : "outline"}
      size="sm"
      disabled={disabled}
      onClick={() => void onSelect?.()}
    >
      {Icon && <Icon strokeWidth={1.75} aria-hidden />}
      {label}
    </Button>
  ));
}

/** Who it was. A saved customer's name opens their page. */
function CallerTitle({ row, blocked }: { row: CallDetailRow; blocked: boolean }) {
  const who = callerName(row, useT());
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <h1 className="min-w-0 text-xl font-semibold [overflow-wrap:anywhere]">
        {row.contact_id ? (
          <Link href={`/contacts/${row.contact_id}`} className="inline-flex items-center gap-0.5 hover:underline">
            {who}
            <ChevronRight className="size-5 shrink-0 text-app-muted-2" strokeWidth={1.75} aria-hidden />
          </Link>
        ) : who}
      </h1>
      {row.caller_e164 && who === formatPhone(row.caller_e164) && <CopyablePhoneNumber number={row.caller_e164} iconOnly />}
      {blocked && <BlockedBadge />}
      {row.opted_out && <OptedOutBadge />}
    </div>
  );
}

export function CallDetail({ sessionId }: { sessionId: string }) {
  const t = useT();
  const call = useCall(sessionId);
  const row = call.data;
  const who = row ? callerName(row, t) : null;
  useDocumentTitle(call.isLoadingError ? null : who);

  if (call.isPending) return <CallDetailSkeleton />;
  if (call.isLoadingError || !row) {
    // A 404 here is also what a member without access to this call's number
    // gets — deliberately indistinguishable, so a permalink cannot be used to
    // prove a call exists.
    return (
      <div className="mx-auto w-full max-w-2xl space-y-5 px-4 py-6 sm:px-6">
        <AllCallsLink />
        <LoadError onRetry={() => void call.refetch()} />
      </div>
    );
  }

  // A list row cannot say whether its words were attempted, so that sentence waits for the detail.
  return <CallPage row={row} fromList={call.isPlaceholderData} />;
}

function CallPage({ row, fromList }: { row: CallDetailRow; fromList: boolean }) {
  const t = useT();
  const router = useRouter();
  const linked = useSourceTasks(row.conversation_id ?? "", undefined, row.conversation_id ? row.id : undefined);
  const { actions, dialogs, blocked } = useCallActions(row, { isOwnPage: true, onDeleted: () => router.replace("/calls") });
  const who = callerName(row, t);
  const transcript = transcriptState(row, t);

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5 px-4 py-6 sm:px-6">
      <AllCallsLink />

      <RecordHeader
        title={<CallerTitle row={row} blocked={blocked} />}
        meta={
          <div className="text-sm text-muted-foreground">
            <p className={cn(isStillMissed(row) && !blocked && "font-medium text-app-clay")}>{row.outcome === null ? t("shell.outcomeInProgress") : callOutcomeLabel(row, t)}</p>
            <p className="flex flex-wrap gap-x-2">
              <Timestamp at={row.started_at} style="long" />
              {row.caller_e164 && who !== formatPhone(row.caller_e164) && (
                <CopyablePhoneNumber number={row.caller_e164} label={formatPhone(row.caller_e164)} />
              )}
            </p>
            {/* A spoofed number is the one thing nobody can judge from the digits. */}
            {row.stir_attestation && row.stir_attestation !== "A" && (
              <p>{t("shell.callerVerified")}: {t("shell.callerVerifiedPartly", { attestation: row.stir_attestation })}</p>
            )}
          </div>
        }
        trailing={<CallActionsMenu actions={actions.filter(({ id }) => !ON_PAGE.has(id) && id !== "contact")} callerName={who} />}
        actions={<OnPageActions actions={actions} blocked={blocked} />}
      />

      {/* The words first. Somebody following a link from a search result or a
          colleague is here to read them, and making them scroll past metadata
          to reach the one thing they came for is the wrong order.
          *Applying: Prioritize Intent.* */}
      {transcript && <section aria-label={t("shell.voicemail")} className="rounded-lg border bg-card p-4">
        <VoicemailIntakeSummary intake={row.voicemail_intake} className="mb-2" />
        {/* #566: only REAL words get a copy control. `muted` means this is one
            of the four honest not-transcribed sentences (call-detail-copy.ts) —
            the page talking, not the caller — and offering to copy one would be
            offering to copy our own apology. */}
        {transcript.muted && fromList ? (
          <Skeleton className="h-5 w-56" />
        ) : (transcript.muted ? (
          <p className="text-sm text-muted-foreground">{transcript.text}</p>
        ) : (
          <VoicemailTranscript text={transcript.text} prominent />
        ))}
        {row.has_voicemail && (
          <div className="mt-3">
            <VoicemailPlayer
              callSessionId={row.call_session_id}
              seconds={row.voicemail_seconds}
            />
          </div>
        )}
        {row.voicemail_task && row.conversation_id && (
          <MakeCallTask className="mt-3" withWords voicemailDraft={row.voicemail_task} conversationId={row.conversation_id} callerName={who} />
        )}
      </section>}

      {linked.data && linked.data.data.length > 0 && (
        <section className="rounded-lg border bg-card p-4">
          <h2 className="mb-2 text-[13px] font-bold">{t("thread.tasksFromSource")}</h2>
          <ul className="space-y-1">
            {linked.data.data.map((task) => <li key={task.id} className="flex items-baseline gap-2 text-sm">
              <Link href={`/tasks?task=${task.id}`} className="text-primary hover:underline">{task.title}</Link>
              <span className="text-xs text-muted-foreground">{t(task.done ? "tasks.statusDone" : "tasks.statusOpen")}</span>
            </li>)}
          </ul>
        </section>
      )}

      {/* #714: the same activity timeline a customer, a job and a thread show. */}
      <ActivityTimeline recordType="call" recordId={row.id} />
      {dialogs}
    </div>
  );
}
