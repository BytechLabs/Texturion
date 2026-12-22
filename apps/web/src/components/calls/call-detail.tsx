"use client";

import { ArrowLeft, MessageSquare, User } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { ActivityTimeline } from "@/components/activity/activity-timeline";
import { CallActions } from "@/components/calls/call-actions";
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
import { outcomeLine, transcriptState } from "./call-detail-copy";
import { callEndReason, callRoutingReason } from "@/lib/format/call";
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

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-sm tabular-nums">{children}</span>
    </div>
  );
}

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

export function CallDetail({ sessionId }: { sessionId: string }) {
  const t = useT();
  const call = useCall(sessionId);
  const router = useRouter();
  const row = call.data;
  const linked = useSourceTasks(row?.conversation_id ?? "", undefined, row?.conversation_id ? row.id : undefined);
  const who = row
    ? (row.contact_name?.trim() ||
      row.caller_name?.trim() ||
      (row.caller_e164 ? formatPhone(row.caller_e164) : t("shell.unknownCaller")))
    : null;
  useDocumentTitle(call.isLoadingError ? null : who);

  if (call.isPending) return <CallDetailSkeleton />;
  if (call.isLoadingError || !row || who === null) {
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
  const fromList = call.isPlaceholderData;
  const transcript = transcriptState(row, t);
  const routingReason = callRoutingReason(row.routing ?? null, t);
  const endReason = callEndReason(row.ended_reason, t);

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5 px-4 py-6 sm:px-6">
      <AllCallsLink />

      <RecordHeader
        title={<h1 className="text-xl font-semibold">{who}</h1>}
        meta={
          <p className="text-sm text-muted-foreground">
            {outcomeLine(row, t)} ·{" "}
            <Timestamp at={row.started_at} style="long" />
          </p>
        }
        trailing={
          <CallActions
            callId={row.id}
            callerName={who}
            hasVoicemail={row.has_voicemail}
            conversationId={row.conversation_id}
            contactId={row.contact_id}
            callerE164={row.caller_e164}
            allowedActions={row.allowed_actions}
            onDeleted={() => router.replace("/calls")}
          />
        }
        // The ways onward: a call is rarely the end of the thought, and the
        // reader wants the thread it belongs to, or the person.
        actions={
          (row.conversation_id || row.contact_id) && (
            <>
              {row.conversation_id && (
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/inbox/${row.conversation_id}`}>
                    <MessageSquare strokeWidth={1.75} aria-hidden />
                    {t("shell.openConversation")}
                  </Link>
                </Button>
              )}
              {row.contact_id && (
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/contacts/${row.contact_id}`}>
                    <User strokeWidth={1.75} aria-hidden />
                    {t("shell.viewContact")}
                  </Link>
                </Button>
              )}
            </>
          )
        }
      />

      {/* The words first. Somebody following a link from a search result or a
          colleague is here to read them, and making them scroll past metadata
          to reach the one thing they came for is the wrong order.
          *Applying: Prioritize Intent.* */}
      <section className="rounded-lg border bg-card p-4">
        <h2 className="mb-2 text-[13px] font-bold">{t("shell.voicemail")}</h2>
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
          <MakeCallTask voicemailDraft={row.voicemail_task} conversationId={row.conversation_id} callerName={who} />
        )}
      </section>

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

      <section className="rounded-lg border bg-card px-4 py-2">
        <Row label={t("shell.directionLabel")}>
          {row.direction === "outbound"
            ? t("shell.directionOutgoing")
            : t("shell.directionIncoming")}
        </Row>
        {row.caller_e164 && (
          <Row label={t("shell.numberLabel")}>
            <CopyablePhoneNumber number={row.caller_e164} label={formatPhone(row.caller_e164)} />
          </Row>
        )}
        {row.answered_by_name && (
          <Row
            label={
              row.direction === "outbound"
                ? t("shell.placedBy")
                : t("shell.answeredBy")
            }
          >
            {row.answered_by_name}
          </Row>
        )}
        <Row label={t("shell.startedLabel")}>
          <Timestamp at={row.started_at} style="clock" />
        </Row>
        {row.ended_at && (
          <Row label={t("shell.endedLabel")}>
            <Timestamp at={row.ended_at} style="clock" />
          </Row>
        )}
        {row.stir_attestation && (
          /* Carrier attestation of who the caller says they are. Shown because
             a spoofed number is the one thing a person cannot judge from the
             digits, and this is the only place with room to say it. */
          <Row label={t("shell.callerVerified")}>
            {row.stir_attestation === "A"
              ? t("shell.callerVerifiedYes")
              : t("shell.callerVerifiedPartly", {
                  attestation: row.stir_attestation,
                })}
          </Row>
        )}
        {routingReason && (
          <Row label={t("shell.whyNoPhoneRang")}>{routingReason}</Row>
        )}
        {endReason && <Row label={t("shell.howItEnded")}>{endReason}</Row>}
      </section>

      {/* #714: the same activity timeline a customer, a job and a thread show. */}
      <ActivityTimeline recordType="call" recordId={row.id} />

    </div>
  );
}
