"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ON_CALL_COPY, ON_CALL_PRESETS, onCallLine, onCallWindow } from "@loonext/shared";
import type { OnCallPreset } from "@loonext/shared";

import { SettingsCard } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import { ChoiceCards } from "@/components/ui/choice-cards";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ItemRow } from "@/components/ui/item-row";
import { LoadError } from "@/components/ui/load-error";
import { SearchablePicker } from "@/components/ui/searchable-picker";
import { Skeleton } from "@/components/ui/skeleton";
import { sayWith, useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import { ApiError } from "@/lib/api/error";
import { useCreateOnCallShift, useEndOnCallShift, useOnCallShifts } from '@/lib/api/on-call';
import type { OnCallShift } from '@/lib/api/on-call';
import { useMembers } from "@/lib/api/team";
import type { Member } from "@/lib/api/types";
import { formatTimestamp } from "@/lib/format/time";

/**
 * #244 — who is holding the phone tonight.
 *
 * Design notes, and the principles behind them:
 *
 * - **The empty state is the default, and it states the CONSEQUENCE.** Every
 *   existing workspace has no rota, so a blank card would read as a gap
 *   somebody forgot to fill. What an owner needs to know is what "nobody on
 *   call" actually costs them — everyone gets woken — because that, not the
 *   absence of a row, is the thing they might want to change.
 *   *Applying: Loss Aversion — frame the choice around what the crew is
 *   currently losing (their nights), not around a feature they could enable.*
 *
 * - **Three presets, not a datetime builder.** The real decision is "Dana has
 *   tonight". Start and end pickers turn a five-second choice into a form, and
 *   a form does not get filled in from a van. Same argument #237 made about
 *   reminder offsets. *Applying: Chunking, and Smart Defaults — the person
 *   defaults to whoever is looking, which is right for the solo owner who is
 *   most of this product's users.*
 *
 * - **The escalation promise is where somebody is chosen.** Putting one
 *   person on call is only a good decision if the owner knows what happens
 *   when that person sleeps through it.
 *
 * - **A shift is a row, and pressing it ends it.** The question only says which
 *   shift: ending one FAILS SAFE, because with nobody on call the alert goes
 *   to everyone.
 */

/** The workspace's current offset from UTC, in minutes. */
function offsetMinutesNow(): number {
  // The browser's own offset. A crew setting their rota is nearly always in
  // the workspace's timezone — and where they are not, "tonight" still means
  // tonight where the person tapping is, which is the more useful reading of
  // an owner covering their own evening from a hotel.
  return -new Date().getTimezoneOffset();
}

function formatUntil(iso: string, t: Translate): string {
  return formatTimestamp(iso, { style: "long", t });
}

export function OnCallCard({ canEdit }: { canEdit: boolean }) {
  const t = useT();
  // #228: the shared on-call copy names catalogue keys, so this says them in
  // the reader's language.
  const say = sayWith(t);
  const shifts = useOnCallShifts();
  const members = useMembers();
  const endShift = useEndOnCallShift();
  const [isAdding, setIsAdding] = useState(false);
  const [ending, setEnding] = useState<OnCallShift | null>(null);

  const everyone = members.data?.data ?? [];
  const roster = everyone.filter((member) => !member.deactivated_at);
  const alone = roster.length === 1;
  const nameOf = (id: string) =>
    everyone.find((member) => member.user_id === id)?.display_name ??
    t("settingsMore.someone");

  const now = Date.now();
  const isLive = (shift: OnCallShift) =>
    new Date(shift.starts_at).getTime() <= now && new Date(shift.ends_at).getTime() > now;
  const rows = shifts.data ?? [];

  function lineOf(shift: OnCallShift): string {
    const name = nameOf(shift.user_id);
    const end = formatUntil(shift.ends_at, t);
    return isLive(shift)
      ? onCallLine(name, end, say)
      : t("settingsMore.onCallUpcoming", {
          name,
          start: formatUntil(shift.starts_at, t),
          end,
        });
  }

  function finish(shift: OnCallShift) {
    endShift.mutate(shift.id, {
      onSuccess: () => setEnding(null),
      onError: (error) =>
        toast.error(
          error instanceof ApiError ? error.message : t("settingsMore.saveFailedGenericRetry"),
        ),
    });
  }

  let body;
  if (shifts.isPending) {
    body = <Skeleton className="h-5 w-64" />;
  } else if (shifts.isLoadingError) {
    body = <LoadError variant="inline" onRetry={() => void shifts.refetch()} />;
  } else {
    body = (
      <div className="space-y-4">
        {!rows.some(isLive) && (
          // Not "no shifts". The sentence says what the current state costs.
          <p className="text-sm text-muted-foreground">
            {alone ? t("settingsMore.onCallAlone") : say(ON_CALL_COPY.nobody)}
          </p>
        )}
        {rows.length > 0 && (
          <div className="-mt-3 divide-y divide-border-subtle">
            {rows.map((shift) => (
              <ItemRow
                key={shift.id}
                title={lineOf(shift)}
                onOpen={canEdit ? () => setEnding(shift) : undefined}
              />
            ))}
          </div>
        )}
        {canEdit && !alone && roster.length > 0 && (
          <Button variant="outline" onClick={() => setIsAdding(true)}>
            {t("settingsMore.onCallPut")}
          </Button>
        )}
        {!canEdit && (
          <p className="text-xs text-muted-foreground">{say(ON_CALL_COPY.read_only)}</p>
        )}
      </div>
    );
  }

  return (
    <SettingsCard id="on-call" title={say(ON_CALL_COPY.heading)}>
      {body}
      {isAdding && <PutOnCallDialog roster={roster} onClose={() => setIsAdding(false)} />}
      <ConfirmDialog
        open={ending !== null}
        onOpenChange={(open) => !open && setEnding(null)}
        tone="default"
        title={t("settingsMore.onCallEndShift")}
        description={ending ? lineOf(ending) : undefined}
        confirmLabel={t("settingsMore.onCallEndShift")}
        pending={endShift.isPending}
        onConfirm={() => ending && finish(ending)}
      />
    </SettingsCard>
  );
}

/** Who, and for how long. */
function PutOnCallDialog({ roster, onClose }: { roster: Member[]; onClose: () => void }) {
  const t = useT();
  const say = sayWith(t);
  const create = useCreateOnCallShift();
  const [userId, setUserId] = useState(roster[0]?.user_id ?? "");
  const [preset, setPreset] = useState<OnCallPreset>("tonight");

  async function put() {
    const person = roster.find((member) => member.user_id === userId);
    if (!person) return;
    try {
      await create.mutateAsync({
        user_id: userId,
        ...onCallWindow(preset, new Date(), offsetMinutesNow()),
      });
      toast.success(t("settingsMore.onCallPersonOnCall", { name: person.display_name }));
      onClose();
    } catch (error) {
      toast.error(
        error instanceof ApiError ? error.message : t("settingsMore.onCallSetFailed"),
      );
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("settingsMore.onCallPut")}</DialogTitle>
          <DialogDescription>{say(ON_CALL_COPY.escalation)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <SearchablePicker
            id="on-call-member"
            value={userId}
            onValueChange={setUserId}
            options={roster.map((member) => ({
              value: member.user_id,
              label: member.display_name,
            }))}
            ariaLabel={t("settingsMore.onCallWho")}
            className="w-full"
          />
          <ChoiceCards
            ariaLabel={t("settingsMore.onCallWhen")}
            value={preset}
            onChange={setPreset}
            options={ON_CALL_PRESETS.map((option) => ({
              value: option.key,
              label: say(option.label),
              description: say(option.detail),
            }))}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button disabled={create.isPending} onClick={() => void put()}>
            {t("settingsMore.onCallPutConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
