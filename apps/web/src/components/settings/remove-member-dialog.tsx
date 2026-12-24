"use client";

import { roleHasCapability } from "@loonext/shared";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/ui/simple-select";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useDeactivateMember, useMemberHoldings } from "@/lib/api/team";
import type { Member } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";

/** A Select can't hold null. */
const NOBODY = "nobody";

/** Removes somebody, and asks who takes over when they have open work. */
export function RemoveMemberDialog({ member, name, teammates, open, onOpenChange }: {
  member: Member;
  name: string;
  /** Everybody else still on the team. */
  teammates: Member[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const { userId } = useActiveCompany();
  const holdings = useMemberHoldings(open ? member.id : null);
  const remove = useDeactivateMember();
  const [takesOver, setTakesOver] = useState(userId);

  const nameOf = (mate: Member) => mate.display_name || t("appShell.teamFallbackName");
  const workers = teammates.filter((mate) => roleHasCapability(mate.role, "conversations.note"));
  const owner = teammates.find((mate) => mate.role === "owner");
  const { conversations = 0, tasks = 0, bookings = 0 } = holdings.data ?? {};
  const work = [
    { count: conversations, one: t("appShell.countConversationOne"), many: t("appShell.countConversationMany") },
    { count: tasks, one: t("appShell.countTaskOne"), many: t("appShell.countTaskMany") },
  ].filter(({ count }) => count > 0).map(({ count, one, many }) => `${count} ${count === 1 ? one : many}`);

  const confirm = () => {
    remove.mutate({ memberId: member.id, reassignTo: takesOver === NOBODY ? null : takesOver }, {
      onSuccess: () => {
        onOpenChange(false);
        toast.success(t("appShell.teamMemberRemoved", { name }));
      },
      onError: (cause) => toast.error(cause instanceof ApiError ? cause.message : t("appShell.teamRemoveFailed", { name })),
    });
  };

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("appShell.teamRemoveTitle", { name })}
      description={t("appShell.teamRemoveBody")}
      confirmLabel={t("appShell.teamRemove")}
      pendingLabel={t("appShell.teamRemoving")}
      pending={remove.isPending}
      confirmDisabled={holdings.isPending}
      onConfirm={confirm}
    >
      {holdings.isPending && <Skeleton className="h-[62px] w-full" />}
      {work.length > 0 && (
        <div className="space-y-1.5">
          <Label htmlFor="takes-over">
            {t("appShell.teamTakesOver", { work: new Intl.ListFormat(t.locale).format(work) })}
          </Label>
          <SimpleSelect
            id="takes-over"
            value={takesOver}
            onValueChange={setTakesOver}
            options={[
              ...workers.map((mate) => ({
                value: mate.user_id,
                label: mate.user_id === userId ? `${nameOf(mate)} ${t("appShell.teamYouSuffix")}` : nameOf(mate),
              })),
              { value: NOBODY, label: t("appShell.teamNobodyYet") },
            ]}
          />
          {takesOver === NOBODY && bookings > 0 && owner && (
            <p className="text-sm text-muted-foreground">{t("appShell.teamBookingsToOwner", { name: nameOf(owner) })}</p>
          )}
        </div>
      )}
    </ConfirmDialog>
  );
}
