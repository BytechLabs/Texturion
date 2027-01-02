"use client";

import { useState } from "react";
import { toast } from "sonner";

import {
  hasBusinessHours,
  nobodyOnCallKey,
  ON_CALL_COPY,
  ON_CALL_PRESETS,
  onCallLine,
  onCallRingsKey,
  onCallWindow,
  onCallWindowLine,
} from "@loonext/shared";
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
import { SimpleSelect } from "@/components/ui/simple-select";
import { Skeleton } from "@/components/ui/skeleton";
import { sayWith, useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import { ApiError } from "@/lib/api/error";
import { useCreateOnCallShift, useEndOnCallShift, useOnCallShifts } from '@/lib/api/on-call';
import type { OnCallShift } from '@/lib/api/on-call';
import { useMembers, useWorkers } from "@/lib/api/team";
import type { CompanyView, Member } from "@/lib/api/types";
import { formatTimestamp } from "@/lib/format/time";

/**
 * #244: who is holding the phone tonight.
 *
 * - With nobody on call, the card says what that means under the workspace's own
 *   after-hours setting.
 * - Three presets instead of start and end times. "Dana has tonight" is the
 *   decision, and a form does not get filled in from a van.
 * - What being on call does is said where the person is chosen.
 * - A shift is a row, and pressing it ends it. The question only says which one:
 *   ending one fails safe. Shifts that have not started are under "Coming up".
 */

/** The workspace's current offset from UTC, in minutes. */
function offsetMinutesNow(): number {
  // The browser's own offset. A crew setting their rota is nearly always in
  // the workspace's timezone — and where they are not, "tonight" still means
  // tonight where the person tapping is, which is the more useful reading of
  // an owner covering their own evening from a hotel.
  return -new Date().getTimezoneOffset();
}

function shiftTime(iso: string, t: Translate): string {
  return formatTimestamp(iso, { style: "schedule", t });
}

export function OnCallCard({ company, canEdit }: { company: CompanyView; canEdit: boolean }) {
  const t = useT();
  // #228: the shared on-call copy names catalogue keys, so this says them in
  // the reader's language.
  const say = sayWith(t);
  const shifts = useOnCallShifts();
  const members = useMembers();
  const workers = useWorkers();
  const endShift = useEndOnCallShift();
  const [isAdding, setIsAdding] = useState(false);
  const [ending, setEnding] = useState<OnCallShift | null>(null);

  const everyone = members.data?.data ?? [];
  const alone = everyone.filter((member) => !member.deactivated_at).length === 1;
  const nameOf = (id: string) =>
    everyone.find((member) => member.user_id === id)?.display_name ??
    t("settingsMore.someone");

  const hasHours = hasBusinessHours(company.business_hours);

  // The clock as it is when asked: a shift that starts "now" is said after this was drawn.
  const isLive = (shift: OnCallShift) => {
    const now = Date.now();
    return new Date(shift.starts_at).getTime() <= now && new Date(shift.ends_at).getTime() > now;
  };
  const live = (shifts.data ?? []).filter(isLive);
  const later = (shifts.data ?? []).filter((shift) => !isLive(shift));

  function lineOf(shift: OnCallShift): string {
    const name = nameOf(shift.user_id);
    const end = shiftTime(shift.ends_at, t);
    return isLive(shift)
      ? onCallLine(name, end, say)
      : t("settingsMore.onCallUpcoming", {
          name,
          start: shiftTime(shift.starts_at, t),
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

  const rowsOf = (list: OnCallShift[]) => (
    <div className="divide-y divide-border-subtle">
      {list.map((shift) => (
        <ItemRow
          key={shift.id}
          title={lineOf(shift)}
          onOpen={canEdit ? () => setEnding(shift) : undefined}
        />
      ))}
    </div>
  );

  let body;
  if (shifts.isPending) {
    body = <Skeleton className="h-5 w-64" />;
  } else if (shifts.isLoadingError) {
    body = <LoadError variant="inline" onRetry={() => void shifts.refetch()} />;
  } else {
    body = (
      <div className="space-y-4">
        {live.length > 0 ? (
          <div className="-mt-3">{rowsOf(live)}</div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {say(
              nobodyOnCallKey({
                isAlone: alone,
                hasHours,
                afterHoursCalls: company.after_hours_calls,
              }),
            )}
          </p>
        )}
        {later.length > 0 && (
          <div>
            <h3 className="text-xs font-medium text-muted-foreground">
              {t("settingsMore.onCallLater")}
            </h3>
            {rowsOf(later)}
          </div>
        )}
        {canEdit && !alone && workers.length > 0 && (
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

  const endWords = t(
    ending && !isLive(ending) ? "settingsMore.onCallRemoveShift" : "settingsMore.onCallEndShift",
  );

  return (
    <SettingsCard id="on-call" title={say(ON_CALL_COPY.heading)}>
      {body}
      {isAdding && (
        <PutOnCallDialog
          people={workers}
          rings={say(onCallRingsKey({ hasHours, afterHoursCalls: company.after_hours_calls }))}
          onPut={(shift) => toast.success(lineOf(shift))}
          onClose={() => setIsAdding(false)}
        />
      )}
      <ConfirmDialog
        open={ending !== null}
        onOpenChange={(open) => !open && setEnding(null)}
        tone="default"
        title={endWords}
        description={ending ? lineOf(ending) : undefined}
        cancelLabel={t("settingsMore.keepIt")}
        confirmLabel={endWords}
        pending={endShift.isPending}
        onConfirm={() => ending && finish(ending)}
      />
    </SettingsCard>
  );
}

/** Who, and for how long. */
function PutOnCallDialog({
  people,
  rings,
  onPut,
  onClose,
}: {
  /** Only those who answer customers: a call rings nobody else. */
  people: Member[];
  /** What being on call does under the workspace's own after-hours setting. */
  rings: string;
  onPut: (shift: OnCallShift) => void;
  onClose: () => void;
}) {
  const t = useT();
  const say = sayWith(t);
  const create = useCreateOnCallShift();
  const [userId, setUserId] = useState(people[0]?.user_id ?? "");
  const [preset, setPreset] = useState<OnCallPreset>("tonight");
  const now = new Date();

  async function put() {
    try {
      const { data: shift } = await create.mutateAsync({
        user_id: userId,
        ...onCallWindow(preset, new Date(), offsetMinutesNow()),
      });
      onPut(shift);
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
          <DialogDescription>{rings}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <SimpleSelect
            id="on-call-member"
            value={userId}
            onValueChange={setUserId}
            options={people.map((member) => ({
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
              description: onCallWindowLine(
                onCallWindow(option.key, now, offsetMinutesNow()),
                now,
                (iso) => shiftTime(iso, t),
                say,
              ),
            }))}
          />
        </div>
        <DialogFooter>
          <Button disabled={create.isPending} onClick={() => void put()}>
            {t("settingsMore.onCallPutConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
