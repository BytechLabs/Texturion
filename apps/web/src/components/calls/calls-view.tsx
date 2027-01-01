"use client";

/**
 * #129 Calls — the call-log surface. Composes the shipped vocabulary only:
 * the for-you Section card (small header, one bordered card,
 * hairline row separators), the shared CallRow (call-row.tsx — #205 also
 * renders it on the contact detail's call history), and EmptyState.
 * Filters are All | Missed | Voicemail, matching both phone apps: the weekly
 * question is "who called and do I need to act?", and the other one is "what
 * did they say?". #133 polish: a muted
 * direction glyph per row and a quiet explainer on unthreaded rows.
 * #134/D42: calling is included on every plan, so the old module-off banner
 * is gone — there is no module state to warn about.
 */
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { PageFrame } from "@/components/ui/page-frame";
import { PageHeader } from "@/components/ui/page-header";
import { SECTION_LABEL_CLASS } from "@/components/ui/section-label";
import { isCallEndReason, isCallRouting } from "@loonext/shared";
import { Grid3x3, PhoneIncoming, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

import { CallRow } from "@/components/calls/call-row";
import { Dialer } from "@/components/calls/dialer";
import { useCanOpenSettings } from "@/components/settings/settings-link-guard";
import {
  isOngoingCall,
  OngoingCalls,
} from "@/components/calls/ongoing-call-card";
import { SoftphoneStatus } from "@/components/calls/softphone-status";
import { TextBackOffer } from "@/components/calls/text-back-offer";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { useT } from '@/i18n/provider';
import type { MessageKey } from '@/i18n/provider';
import { useCalls, useRingMe } from '@/lib/api/calls';
import type { CallOutcomeFilter } from '@/lib/api/calls';
import { callEndReason, callRoutingReason, callsToReturn, foldCalls } from "@/lib/format/call";
import { useCanReachCustomers } from "@/lib/hooks/use-may";
import { useSoftphone } from "@/lib/softphone/provider";
import { replaceSearch, updateSearch } from "@/lib/url/search-state";
import { cn } from "@/lib/utils";
import { uuidOrNull } from "@/lib/uuid";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { ConversationsNavigation } from "@/components/shell/conversations-navigation";
import { usePhoneLine } from "@/components/shell/phone-line";

const FILTERS: { labelKey: MessageKey; value: CallOutcomeFilter | undefined }[] = [
  { labelKey: "shell.filterAll", value: undefined },
  { labelKey: "shell.filterMissed", value: "missed" },
  // Both phone apps have had this pill since the calls screen shipped. Without
  // it, finding the voicemails on web meant scrolling the whole log looking for
  // the ones with a recording on them.
  { labelKey: "shell.filterVoicemail", value: "voicemail" },
];

export function CallsView() {
  const t = useT();
  const searchParams = useSearchParams();
  const selectedOutcome = searchParams.get("outcome");
  const outcome = FILTERS.find(({ value }) => value === selectedOutcome)?.value;
  // #725: a setting's "See them" link narrows the log to one reason.
  const rawReason = searchParams.get("reason");
  const reason =
    rawReason && (isCallRouting(rawReason) || isCallEndReason(rawReason)) ? rawReason : undefined;
  const reasonLabel = reason
    ? (isCallRouting(reason)
      ? callRoutingReason(reason, t)
      : callEndReason(reason, t))
    : null;
  const { selected } = usePhoneLine();
  const canReach = useCanReachCustomers();
  const canOpenSettings = useCanOpenSettings();
  const calls = useCalls(outcome, reason, undefined, selected?.id);
  // #210: the Ongoing card derives from the UNFILTERED query — the same cache
  // entry as the All filter — so a live call stays pinned above the log even
  // while Missed is selected (the missed query can't see outcome-null rows).
  // Live rows are the newest rows, so page 1 always carries them; the
  // call.updated realtime invalidation of the [companyId, "calls"] prefix
  // clears the card the moment a row resolves.
  const allCalls = useCalls(undefined, undefined, undefined, selected?.id);

  // Push-to-wake (#135 pt.2): opened from an incoming-call push at
  // /calls?call=<session>. Once the softphone is registered, ask the server to
  // ring THIS awake browser for the still-live call — it then surfaces in the
  // call bar to answer. Fire once per session (a re-ring on every render would
  // spam Telnyx).
  const softphone = useSoftphone();
  const { mutateAsync: ringMe } = useRingMe();
  const pendingCall = uuidOrNull(searchParams.get("call"));
  const transferId = uuidOrNull(searchParams.get("transfer"));
  const rungRef = useRef<string | null>(null);
  const ready = softphone?.ready ?? false;
  // #170 CALLS-V3 §10.1.3: ring-me only when this device holds no live leg
  // that could belong to the session — the request's `no_local_leg: true` IS
  // that attestation, so it must be true when we fire. A ringing inbound
  // INVITE's customer session is unknowable until answered (the SDK reports
  // the MEMBER leg's session; the customer session resolves via by-leg only
  // after answer), so any un-ended inbound call that is still ringing — or one
  // already resolved to THIS session — blocks the auto-ring: the INVITE path
  // owns presentation. Inbound calls resolved to OTHER sessions (and outbound
  // calls) don't block — ringing this member for a second call is call
  // waiting, not a push-chase.
  const presentingLeg =
    softphone?.calls.some(
      (c) =>
        c.direction === "inbound" &&
        c.phase !== "ended" &&
        (c.phase === "ringing" || c.sessionId === pendingCall),
    ) ?? false;
  useEffect(() => {
    if (!pendingCall || !ready || presentingLeg) return;
    const key = transferId ?? pendingCall;
    if (rungRef.current === key) return;
    rungRef.current = key;
    const request = { sessionId: pendingCall, transferId };
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    function retryRing() {
      void ringMe(request).catch(() => {});
    }
    void ringMe(request)
      .then((ack) => {
        if (!cancelled && transferId && ack.rang === false && ack.reason === "recent_leg") {
          retry = setTimeout(retryRing, 4000);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      clearTimeout(retry);
    };
  }, [pendingCall, ready, presentingLeg, ringMe, transferId]);
  const ongoing = (allCalls.data?.pages[0]?.data ?? []).filter(isOngoingCall);
  // Ongoing rows live in the card above — the log below shows resolved calls
  // only, so a live call never renders twice.
  const rows = (calls.data?.pages.flatMap((page) => page.data) ?? []).filter(
    (call) => !isOngoingCall(call),
  );

  const toReturn = callsToReturn(rows);
  let callRows;
  if (calls.isPending) {
    callRows = <ListSkeleton rows={4} avatar lines={2} className="p-3" />;
  } else if (calls.isError) {
    callRows = (
      <EmptyState
        icon={<PhoneIncoming className="size-7" strokeWidth={1.5} />}
        title={t("shell.callsLoadFailed")}
        description={t("shell.checkConnection")}
        action={
          <Button variant="outline" onClick={() => void calls.refetch()}>
            {t("common.retry")}
          </Button>
        }
      />
    );
  } else if (rows.length === 0) {
    callRows = (
      <EmptyState
        icon={<PhoneIncoming className="size-7" strokeWidth={1.5} />}
        title={
          outcome === "missed"
            ? t("shell.emptyMissed")
            : (outcome === "voicemail"
              ? t("shell.emptyVoicemail")
              : t("shell.emptyCalls"))
        }
        description={
          outcome === undefined
            ? t("shell.emptyCallsDescription")
            : // D43: the browser is the phone — say what happens and
              // where the voicemail/screening knobs live.
              undefined
        }
        action={
          outcome === undefined && canOpenSettings("calling") ? (
            <Button asChild variant="outline">
              <Link href="/settings/missed-calls">
                {t("shell.setUpCalls")}
              </Link>
            </Button>
          ) : undefined
        }
      />
    );
  } else {
    callRows = (
      <div
        aria-busy={calls.isPlaceholderData}
        className={cn(
          "transition-opacity duration-150",
          calls.isPlaceholderData && "opacity-60",
        )}
      >
        {foldCalls(rows).map(({ call, times }) => (
          <CallRow key={call.id} call={call} waits={toReturn.has(call.id)} times={times} />
        ))}
      </div>
    );
  }

  return (
    <>
      <ConversationsNavigation />
      <PageFrame className="space-y-6">
        {/* Wraps on a phone: the title, the phone status, Dial and the three
            filters do not fit on one 390px line, and without this the filter
            group ran off the right edge with "Voicemail" cut in half. */}
        <PageHeader
          title={t("shell.navCalls")}
          status={<SoftphoneStatus />}
          primary={canReach && (
            <Dialer
              trigger={
                <Button size="sm">
                  <Grid3x3 className="size-4" strokeWidth={1.75} aria-hidden />
                  {t("shell.dial")}
                </Button>
              }
            />
          )}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedControl<CallOutcomeFilter | "all">
            ariaLabel={t("shell.filterCalls")}
            value={outcome ?? "all"}
            options={FILTERS.map((filter) => ({ value: filter.value ?? "all", label: t(filter.labelKey) }))}
            onChange={(next) => updateSearch((params) => {
              if (next === "all") params.delete("outcome");
              else params.set("outcome", next);
            })}
          />
          {!reason && <TextBackOffer calls={allCalls.data?.pages.flatMap((page) => page.data) ?? []} />}
        </div>
        {reason && (
          <div className="flex items-center gap-1.5 pb-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-secondary py-0.5 pl-2 pr-1 text-[11px] font-medium text-secondary-foreground">
              {reasonLabel ?? reason}
              <button
                type="button"
                onClick={() => replaceSearch("")}
                aria-label={t("inbox.removeFilterAria", { label: reasonLabel ?? reason })}
                className="tap-target rounded-full p-0.5 text-muted-foreground transition-colors duration-150 ease-out hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-3" strokeWidth={1.75} aria-hidden />
              </button>
            </span>
          </div>
        )}

        {/* #210: who is holding the line, pinned above the log. */}
        <OngoingCalls calls={ongoing} />

        <section aria-label={t("shell.recentCalls")}>
          {/* Alone, the list is what the page is called already. */}
          {ongoing.length > 0 && (
            <h2 className={cn(SECTION_LABEL_CLASS, "px-1 pb-2")}>{t("shell.recentCalls")}</h2>
          )}
          <div className="overflow-hidden rounded-app-card border border-app-line bg-app-paper">
            {callRows}
          </div>
          {calls.hasNextPage && (
            <div className="flex justify-center pt-3">
              <Button
                variant="ghost"
                onClick={() => void calls.fetchNextPage()}
                disabled={calls.isFetchingNextPage}
              >
                {calls.isFetchingNextPage
                  ? t("shell.loading")
                  : t("shell.loadMore")}
              </Button>
            </div>
          )}
        </section>
      </PageFrame>
    </>
  );
}
