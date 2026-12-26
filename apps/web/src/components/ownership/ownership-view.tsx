"use client";

import { handoverPromptCancelLabel, handoverPromptHeadline, viewerHandoverPrompt } from '@loonext/shared';
import type { HandoverPromptKind } from '@loonext/shared';
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";

import { LoadError } from "@/components/ui/load-error";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import { ApiError } from "@/lib/api/error";
import { isGatedOwnershipAction, useOwnership, useOwnershipAction } from '@/lib/api/ownership';
import { useMembers } from "@/lib/api/team";
import type { Ownership } from '@/lib/api/ownership';

import { HandoverConfirmDialog } from "@/components/ownership/handover-confirm-dialog";
import { formatAbsoluteDateTime } from "@/lib/format/time";
import { useActionConfirmation } from "@/lib/hooks/use-action-confirmation";
import { PageHeader } from "@/components/ui/page-header";

/**
 * /ownership (#515): a handover in progress, for whoever is reading it. Every
 * ownership email links here. The rest of the time ownership lives on the Team
 * page, so this goes there.
 *
 * The nominee is routinely a plain member, so nothing here needs more than
 * `workspace.access`: the server says who may press what.
 */
export function OwnershipView() {
  const t = useT();
  const ownership = useOwnership();
  const act = useOwnershipAction();
  const router = useRouter();
  /**
   * #537/#581/#7: the proof the server wants before the business moves.
   *
   * This page used to carry its own copy of the gate — its own held action, its own
   * rejected flag, its own retry. Two copies of one rule is how the rule drifted:
   * this one posted the digits to our API for EVERY kind, and the kind that does not
   * want them there (`mfa_reprove_required`, where the digits are proved against
   * Supabase in the browser) came back refused every single time. An owner reading
   * their own correct code called wrong, forever, on the one page that can accept a
   * workspace. The shared hook exists so there is one copy of it.
   */
  const gate = useActionConfirmation();
  const isSettled = ownership.data?.pending === null;
  useEffect(() => {
    if (isSettled) router.replace("/settings/team#ownership");
  }, [isSettled, router]);

  /**
   * One toast grammar for all five actions, as on the Team card.
   *
   * Except when the refusal is "prove it is you". That is not an error to report — it
   * is the next step — so it goes to the gate, which collects the digits, sends them
   * wherever that kind's digits belong, and re-runs the call held here.
   *
   * Only refusals that name a proof divert. A handover refused because one is already
   * in flight, or because the caller is not the owner, still toasts: a code prompt in
   * front of a reason no code can fix hides the real reason behind it.
   */
  function run(
    input: Parameters<typeof act.mutate>[0],
    done: string,
  ) {
    act.mutate(input, {
      onSuccess: () => {
        // The gate cannot see a mutation succeed, so it is told. Without this an
        // accepted workspace is left sitting behind its own code prompt.
        gate.handleDismiss();
        toast.success(done);
      },
      onError: (error) => {
        /**
         * The actions the server can ask about, held as the whole INPUT.
         *
         * `cancel` is deliberately ungated — vetoing a handover is the safe
         * direction, and somebody who has lost their authenticator has to be able to
         * withdraw their own request. `useOwnershipAction` strips a code off it, so
         * asking for one would collect digits it then throws away. That strip is the
         * other half of this rule; the two have to say the same thing.
         *
         * Kept whole rather than as the action name because an offer carries the
         * member it is going to; a rebuilt input would be a chance to retry the
         * handover at somebody else.
         */
        const gated = isGatedOwnershipAction(input) ? input : null;
        if (
          gated !== null &&
          gate.demanded(error, gated.action, (code) =>
            run({ ...gated, code }, done),
          )
        ) {
          return;
        }
        gate.handleDismiss();
        toast.error(
          error instanceof ApiError
            ? error.message
            : t("misc.ownershipActionFailed"),
        );
      },
    });
  }

  return (
    // Narrower than the working surfaces (max-w-2xl, not PageFrame): one decision
    // per page, and a sentence somebody has to read before they press anything.
    <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-6 md:px-6 md:py-8">
      <div>
        <Link
          href="/settings/team"
          className="mb-2 inline-flex min-h-[44px] items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-4" strokeWidth={1.75} aria-hidden />
          {t("appShell.teamTitle")}
        </Link>
        <PageHeader title={t("misc.ownershipTitle")} />
      </div>

      {(ownership.isPending || isSettled) && <Skeleton className="h-32 w-full rounded-lg" />}
      {ownership.isError && (
        <LoadError onRetry={() => void ownership.refetch()} />
      )}
      {ownership.data?.pending && (
        <Handover
          state={ownership.data}
          pending={ownership.data.pending}
          busy={act.isPending}
          onAccept={() =>
            run({ action: "accept" }, t("misc.ownershipAccepted"))
          }
          onCancel={() =>
            run({ action: "cancel" }, t("misc.ownershipStopped"))
          }
        />
      )}

      {/* #537: the proof the server asks for before the business moves. Mounted
          here rather than inside a branch, because every action that can demand
          it is above and the dialog shows nothing until one does.

          `gate.requesting` is part of `pending` and not decoration: it covers the
          seconds a factor is being proved against Supabase, which is what stops a
          second press burning the same six digits against a second challenge and
          being told they were wrong. */}
      <HandoverConfirmDialog
        kind={gate.kind}
        pending={act.isPending || gate.requesting}
        rejected={gate.rejected}
        onConfirm={gate.handleConfirm}
        onResend={gate.handleResend}
        onCancel={gate.handleDismiss}
      />

    </div>
  );
}

interface HandoverProps {
  state: Ownership;
  pending: NonNullable<Ownership["pending"]>;
  busy: boolean;
  onAccept: () => void;
  onCancel: () => void;
}

function Handover(props: HandoverProps) {
  const t = useT();
  const kind = viewerHandoverPrompt(props.state);
  if (!kind) return <TeammateHandover {...props} />;
  return (
    <HandoverDecision
      {...props}
      kind={kind}
      headline={handoverPromptHeadline(kind, t)}
      cancelLabel={handoverPromptCancelLabel(kind, t)}
    />
  );
}

/** For everybody it isn't happening to. The owner calls it off from here. */
function TeammateHandover(props: HandoverProps) {
  const t = useT();
  const members = useMembers();
  if (members.isPending) return <Skeleton className="h-32 w-full rounded-lg" />;
  const isOffer = props.pending.kind === "offer";
  const name =
    members.data?.data.find((m) => m.id === props.pending.to_member_id)?.display_name?.trim() ||
    t("settingsMore.ownershipTeammateFallback");
  return (
    <HandoverDecision
      {...props}
      kind={null}
      headline={t(isOffer ? "settingsMore.ownershipOffered" : "settingsMore.ownershipAskedToTakeOver", { name })}
      cancelLabel={t(isOffer ? "settingsMore.ownershipWithdrawOffer" : "settingsMore.ownershipDecline")}
    />
  );
}

function HandoverDecision({
  state,
  pending,
  busy,
  onAccept,
  onCancel,
  kind,
  headline,
  cancelLabel,
}: HandoverProps & {
  kind: HandoverPromptKind | null;
  headline: string;
  cancelLabel: string | null;
}) {
  const t = useT();
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <p className="font-medium">{headline}</p>
        <p className="text-muted-foreground">{detailFor(pending, t, kind)}</p>
      </div>
      <div className="flex flex-wrap gap-2 empty:hidden">
        {(kind === "accept_offer" || kind === "complete_claim") && (
          <Button type="button" disabled={busy} onClick={onAccept}>
            {t(kind === "accept_offer" ? "misc.ownershipAcceptAction" : "misc.ownershipCompleteAction")}
          </Button>
        )}
        {cancelLabel && state.can_cancel && (
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </Button>
        )}
      </div>
    </div>
  );
}

/** What happens next, and by when. First-person when it is theirs. */
function detailFor(
  pending: NonNullable<Ownership["pending"]>,
  t: Translate,
  kind: HandoverPromptKind | null,
): string {
  const at = (iso: string) => formatAbsoluteDateTime(iso, undefined, t.locale);
  if (kind === "accept_offer") {
    return t("misc.ownershipDetailAcceptOffer", { when: at(pending.expires_at) });
  }
  if (kind === "complete_claim") return t("misc.ownershipDetailCompleteClaim");
  if (kind === "claim_waiting") {
    return t("misc.ownershipDetailClaimWaiting", { when: at(pending.ripens_at) });
  }
  if (pending.kind === "offer") {
    return t("misc.ownershipDetailOfferPending", { when: at(pending.expires_at) });
  }
  return pending.ready
    ? t("misc.ownershipDetailClaimReady")
    : t("misc.ownershipDetailClaimPending", { when: at(pending.ripens_at) });
}
