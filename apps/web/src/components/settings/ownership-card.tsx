"use client";

import { SimpleSelect } from "@/components/ui/simple-select";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ShieldAlert } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";

import { HandoverConfirmDialog } from "@/components/ownership/handover-confirm-dialog";
import { SettingsCard } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ItemRow } from "@/components/ui/item-row";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import {
  isGatedOwnershipAction,
  useOwnership,
  useOwnershipAction,
} from "@/lib/api/ownership";
import type { Member } from "@/lib/api/types";
import { formatAbsoluteDateTime } from "@/lib/format/time";
import { useActionConfirmation } from "@/lib/hooks/use-action-confirmation";

/** The backup owner picker's "no one", which a select cannot hold as null. */
const NOBODY = "none";

/**
 * #332 — Ownership, on the Team page because that is where somebody already
 * is when they think about who runs this place.
 *
 * The card has three jobs and shows them in falling order of urgency:
 *
 *   1. A HANDOVER IN FLIGHT, if there is one. Unmissable, for everybody —
 *      including a plain member who is neither side of it — because the people
 *      best placed to notice a handover that should not be happening are the
 *      colleagues who know the owner is only on holiday.
 *   2. For an owner with a team: who takes over if they lose access, and
 *      handing the workspace over.
 *   3. For the backup owner: asking to take over.
 *
 * With none of the three it draws nothing. Who owns the place is already in the
 * members list above.
 *
 * Everything about who-may-do-what comes from the server as a boolean. The
 * client never works out for itself whether somebody may claim a business.
 */
export function OwnershipCard({ members }: { members: Member[] }) {
  const t = useT();
  const newOwnerId = useId();
  const ownership = useOwnership();
  const act = useOwnershipAction();
  // #581/#7: handing a business over is refused until the server knows who is
  // asking. Before this, the refusal arrived here as a toast about a code with
  // nowhere on the screen to type one — the action was simply impossible from the
  // Team page, which is the only place an owner can start one.
  const gate = useActionConfirmation();
  const [isChoosingBackup, setIsChoosingBackup] = useState(false);
  const [offerTo, setOfferTo] = useState<string>("");
  const [confirming, setConfirming] = useState<"offer" | "claim" | null>(null);

  const nameOf = (memberId: string | null) =>
    members.find((m) => m.id === memberId)?.display_name?.trim() ||
    t("settingsMore.ownershipTeammateFallback");

  const state = ownership.data;
  if (!state) return null;

  const others = members.filter(
    (m) => m.deactivated_at === null && m.id !== state.owner_member_id,
  );
  const teammateOptions = others.map((member) => ({
    value: member.id,
    label: member.display_name?.trim() || t("settingsMore.ownershipTeammateOption"),
  }));
  const isManaging = state.i_am_owner && others.length > 0;
  if (!state.pending && !isManaging && !state.can_claim) return null;

  function run(input: Parameters<typeof act.mutate>[0], done: string) {
    act.mutate(input, {
      onSuccess: () => {
        setConfirming(null);
        setIsChoosingBackup(false);
        // The gate cannot see a mutation succeed, so it is told. Without this a
        // confirmed handover is left sitting behind its own code prompt.
        gate.handleDismiss();
        toast.success(done);
      },
      onError: (error) => {
        /**
         * The three the server can ask about — and only those three.
         *
         * `backup` and `cancel` are never gated: `useOwnershipAction` strips a code
         * off both, so collecting digits for them would collect digits it throws
         * away. Cancel especially, because vetoing a handover is the safe direction
         * and an owner who has lost their authenticator still has to be able to
         * stop one.
         *
         * Held as the whole INPUT rather than the action name, so the retry goes to
         * the person who was named when this started — rebuilding it from `offerTo`
         * would be a chance to hand the business to whoever the dropdown says by
         * then.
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
            : t("settingsMore.ownershipActionFailed"),
        );
      },
    });
  }

  return (
    <SettingsCard id="ownership" title={t("settingsMore.ownershipTitle")}>
      <div className="space-y-5">
        {state.pending && (
          <div className="flex gap-3 rounded-lg border border-amber-500/40 bg-amber-500/5 p-4">
            <ShieldAlert
              className="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-500"
              strokeWidth={1.75}
              aria-hidden
            />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-sm font-medium">
                {state.pending.kind === "offer"
                  ? t("settingsMore.ownershipOffered", {
                      name: nameOf(state.pending.to_member_id),
                    })
                  : t("settingsMore.ownershipAskedToTakeOver", {
                      name: nameOf(state.pending.to_member_id),
                    })}
              </p>
              <p className="text-sm text-muted-foreground">
                {state.pending.kind === "offer" ? (
                  <>
                    {t("settingsMore.ownershipOfferExpires", {
                      when: formatAbsoluteDateTime(state.pending.expires_at, undefined, t.locale),
                    })}
                  </>
                ) : (state.pending.ready ? (
                  <>{t("settingsMore.ownershipWaitOver")}</>
                ) : (
                  <>
                    {t("settingsMore.ownershipCompletesAt", {
                      when: formatAbsoluteDateTime(state.pending.ripens_at, undefined, t.locale),
                    })}
                  </>
                ))}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {state.pending.mine && state.pending.ready && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={act.isPending}
                    onClick={() =>
                      run(
                        { action: "accept" },
                        t("settingsMore.ownershipNowYours"),
                      )
                    }
                  >
                    {state.pending.kind === "offer"
                      ? t("settingsMore.ownershipAccept")
                      : t("settingsMore.ownershipCompleteTakeover")}
                  </Button>
                )}
                {state.can_cancel && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={act.isPending}
                    onClick={() =>
                      run(
                        { action: "cancel" },
                        t("settingsMore.ownershipStopped"),
                      )
                    }
                  >
                    {/* The owner's veto and the recipient's decline are the
                        same button, because they are the same act: this is
                        not going ahead. */}
                    {state.i_am_owner && !state.pending?.mine
                      ? t("settingsMore.ownershipStopThis")
                      : t("settingsMore.ownershipDecline")}
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}

        {isManaging && (
          <div className="-my-3 divide-y divide-border-subtle">
            <ItemRow
              title={t("settingsMore.ownershipBackupOwner")}
              detail={state.backup_member_id ? nameOf(state.backup_member_id) : t("settingsMore.ownershipNobody")}
              onOpen={() => setIsChoosingBackup(true)}
            />
            {state.can_offer && (
              <ItemRow
                title={t("settingsMore.ownershipHandOverTitle")}
                onOpen={() => {
                  setOfferTo(others.length === 1 ? others[0].id : "");
                  setConfirming("offer");
                }}
              />
            )}
          </div>
        )}

        {state.can_claim && (
          <div className="space-y-3">
            <p className="text-sm">{t("settingsMore.ownershipClaimBody")}</p>
            <Button
              type="button"
              variant="outline"
              disabled={act.isPending}
              onClick={() => setConfirming("claim")}
            >
              {t("settingsMore.ownershipAskToTakeOver")}
            </Button>
          </div>
        )}
      </div>

      <Dialog open={isChoosingBackup} onOpenChange={setIsChoosingBackup}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="px-6 sm:pl-0">
            <DialogTitle>{t("settingsMore.ownershipBackupOwner")}</DialogTitle>
            <DialogDescription>{t("settingsMore.ownershipBackupBody")}</DialogDescription>
          </DialogHeader>
          <SimpleSelect
            ariaLabel={t("settingsMore.ownershipBackupOwner")}
            className="w-full"
            value={state.backup_member_id ?? NOBODY}
            disabled={act.isPending}
            onValueChange={(value) =>
              run(
                { action: "backup", memberId: value === NOBODY ? null : value },
                value === NOBODY
                  ? t("settingsMore.ownershipBackupCleared")
                  : t("settingsMore.ownershipBackupSet", { name: nameOf(value) }),
              )
            }
            options={[{ value: NOBODY, label: t("settingsMore.ownershipNobody") }, ...teammateOptions]}
          />
        </DialogContent>
      </Dialog>

      {/* Both of these hand a business to somebody. Neither gets a one-tap
          path — the pause is the point, and the copy is what somebody needs
          to have read before they press it. */}
      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => !open && setConfirming(null)}
        tone="default"
        title={t(
          confirming === "claim"
            ? "settingsMore.ownershipClaimDialogTitle"
            : "settingsMore.ownershipHandOverTitle",
        )}
        description={t(
          confirming === "claim"
            ? "settingsMore.ownershipClaimDialogBody"
            : "settingsMore.ownershipOfferDialogBody",
        )}
        confirmLabel={t(
          confirming === "claim"
            ? "settingsMore.ownershipAskToTakeOver"
            : "settingsMore.ownershipOfferIt",
        )}
        confirmDisabled={confirming === "offer" && offerTo === ""}
        pending={act.isPending}
        onConfirm={() =>
          confirming === "offer"
            ? run(
                { action: "offer", memberId: offerTo },
                t("settingsMore.ownershipOfferSent", {
                  name: nameOf(offerTo),
                }),
              )
            : run({ action: "claim" }, t("settingsMore.ownershipClaimSent"))
        }
      >
        {confirming === "offer" && (
          <div className="space-y-2">
            <Label htmlFor={newOwnerId}>{t("settingsMore.ownershipNewOwner")}</Label>
            <SimpleSelect
              id={newOwnerId}
              className="w-full"
              value={offerTo}
              disabled={act.isPending}
              onValueChange={setOfferTo}
              placeholder={t("settingsMore.ownershipChooseTeammate")}
              options={teammateOptions}
            />
          </div>
        )}
      </ConfirmDialog>

      {/* #581/#7: the proof the server asks for before the business moves. A
          sibling of the dialog above so it stacks over it — the consequences the
          person just read stay where they were, and cancelling here puts them back
          in front of them rather than throwing the whole decision away. */}
      <HandoverConfirmDialog
        kind={gate.kind}
        pending={act.isPending || gate.requesting}
        rejected={gate.rejected}
        onConfirm={gate.handleConfirm}
        onResend={gate.handleResend}
        onCancel={gate.handleDismiss}
      />
    </SettingsCard>
  );
}
