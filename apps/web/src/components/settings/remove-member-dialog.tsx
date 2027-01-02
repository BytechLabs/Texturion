"use client";

import { useState } from "react";
import { toast } from "sonner";

import { TakesOver } from "@/components/settings/takes-over";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useDeactivateMember, useMemberHoldings } from "@/lib/api/team";
import type { Member } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";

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
  const [takesOver, setTakesOver] = useState<string | null>(userId);

  const confirm = () => {
    remove.mutate({ memberId: member.id, reassignTo: takesOver }, {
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
      <TakesOver holdings={holdings} teammates={teammates} value={takesOver} onChange={setTakesOver} />
    </ConfirmDialog>
  );
}
