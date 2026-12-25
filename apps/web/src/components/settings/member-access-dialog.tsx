"use client";

import { numberAccessReason } from "@loonext/shared";
import type { MemberRole, NumberAccessExplanation } from "@loonext/shared";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { NumberLevels } from "@/components/settings/number-levels";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { sayWith, useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useMemberNumberAccess, useNewcomerNumbers, useSetMemberNumber } from "@/lib/api/numbers";
import { useUpdateInvite } from "@/lib/api/team";
import type { Invite } from "@/lib/api/types";

/** D235: which numbers somebody on the team can use. A change is saved as it is made. */
export function MemberAccessDialog({
  userId,
  name,
  role,
  open,
  onOpenChange,
}: {
  userId: string;
  name: string;
  role: MemberRole;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const access = useMemberNumberAccess(userId, open);
  const save = useSetMemberNumber(userId);
  const hasEveryNumber = role === "owner" || role === "admin";

  return (
    <NumbersDialog
      name={name}
      hint={hasEveryNumber ? numberAccessReason("role-override", role, sayWith(t)) : t("settings.memberAccessDescription")}
      open={open}
      onOpenChange={onOpenChange}
    >
      {!hasEveryNumber && (
        <LoadedNumbers query={access}>
          {(numbers) => (
            <NumberLevels
              numbers={numbers}
              role={role}
              onChange={(numberId, level) => save.mutate({ numberId, level }, { onError: (cause) => failed(cause, t("settingsMore.saveFailed")) })}
            />
          )}
        </LoadedNumbers>
      )}
    </NumbersDialog>
  );
}

/** The same for somebody who has not joined yet. */
export function InviteNumbersDialog({
  invite,
  name,
  open,
  onOpenChange,
}: {
  invite: Invite;
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const newcomer = useNewcomerNumbers(invite.role, open);
  const update = useUpdateInvite();

  return (
    <NumbersDialog name={name} hint={t("settings.memberAccessDescription")} open={open} onOpenChange={onOpenChange}>
      <LoadedNumbers query={newcomer}>
        {(numbers) => (
          <NumberLevels
            numbers={withChosen(numbers, invite.numbers)}
            role={invite.role}
            onChange={(numberId, level) =>
              update.mutate(
                { inviteId: invite.id, numbers: { ...invite.numbers, [numberId]: level } },
                { onError: (cause) => failed(cause, t("settingsMore.saveFailed")) },
              )
            }
          />
        )}
      </LoadedNumbers>
    </NumbersDialog>
  );
}

export function withChosen(
  numbers: readonly NumberAccessExplanation[],
  chosen: Invite["numbers"],
): NumberAccessExplanation[] {
  return numbers.map((number) => ({ ...number, level: chosen?.[number.phone_number_id] ?? number.level }));
}

function failed(cause: unknown, otherwise: string) {
  toast.error(cause instanceof ApiError ? cause.message : otherwise);
}

function NumbersDialog({
  name,
  hint,
  open,
  onOpenChange,
  children,
}: {
  name: string;
  hint: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="px-6 sm:pl-0">
          <DialogTitle>{t("settings.memberAccessTitle", { name })}</DialogTitle>
          <DialogDescription>{hint}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function LoadedNumbers({
  query,
  children,
}: {
  query: {
    data: { numbers: NumberAccessExplanation[] } | undefined;
    isError: boolean;
    refetch: () => unknown;
  };
  children: (numbers: NumberAccessExplanation[]) => ReactNode;
}) {
  const t = useT();
  if (query.data === undefined) {
    return query.isError ? <LoadError onRetry={() => { void query.refetch(); }} /> : <Skeleton className="h-24 w-full" />;
  }
  if (query.data.numbers.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">{t("settings.memberAccessNoNumbers")}</p>;
  }
  return children(query.data.numbers);
}
