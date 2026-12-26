"use client";

import { numberAccessIsChosen } from "@loonext/shared";
import type { MemberRole, NumberAccessExplanation } from "@loonext/shared";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { NumberLevels } from "@/components/settings/number-levels";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useMemberNumberAccess, useNewcomerNumbers, useSetMemberNumber } from "@/lib/api/numbers";
import { useUpdateInvite } from "@/lib/api/team";
import type { Invite } from "@/lib/api/types";

/**
 * D237: the numbers somebody on the team can use. A change is saved as it is made.
 * Draws nothing for a role that reaches every number, or none.
 */
export function MemberNumbers({ userId, role }: { userId: string; role: MemberRole }) {
  const t = useT();
  const isChosen = numberAccessIsChosen(role);
  const access = useMemberNumberAccess(userId, isChosen);
  const save = useSetMemberNumber(userId);
  if (!isChosen) return null;

  return (
    <LoadedNumbers query={access}>
      {(numbers) => (
        <NumberLevels
          numbers={numbers}
          role={role}
          onChange={(numberId, level) =>
            save.mutate({ numberId, level }, { onError: (cause) => failed(cause, t("settingsMore.saveFailed")) })
          }
        />
      )}
    </LoadedNumbers>
  );
}

/** The same for somebody who has not joined yet. */
export function InviteNumbers({ invite }: { invite: Invite }) {
  const t = useT();
  const isChosen = numberAccessIsChosen(invite.role);
  const newcomer = useNewcomerNumbers(invite.role, isChosen);
  const update = useUpdateInvite();
  if (!isChosen) return null;

  return (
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
  const numbers = query.data?.numbers;
  let content = <Skeleton className="mt-2 h-16 w-full" />;
  if (numbers?.length === 0) {
    content = <p className="mt-2 text-sm text-muted-foreground">{t("appShell.teamNoNumbers")}</p>;
  } else if (numbers) content = <>{children(numbers)}</>;
  else if (query.isError) content = <LoadError onRetry={() => { void query.refetch(); }} />;
  return (
    <fieldset className="min-w-0">
      <legend className="text-sm font-medium">{t("appShell.teamNumbersAction")}</legend>
      {content}
    </fieldset>
  );
}
