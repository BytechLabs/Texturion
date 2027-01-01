"use client";

import { avatarInitials, roleHasCapability, SELF_DOWNGRADE_ACK } from "@loonext/shared";
import type { AssignableRole } from "@loonext/shared";
import { useState } from "react";
import { toast } from "sonner";

import { GiveUpAccessDialog, roleChangeNeedsConfirming } from "@/components/settings/give-up-access-dialog";
import { MemberNumbers } from "@/components/settings/person-numbers";
import { RemoveMemberDialog } from "@/components/settings/remove-member-dialog";
import { roleLabels, RoleSelect } from "@/components/settings/role-select";
import { hasOpenWork, TakesOver } from "@/components/settings/takes-over";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ItemRow } from "@/components/ui/item-row";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useMemberHoldings, useUpdateMemberRole } from "@/lib/api/team";
import type { Member } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";
import { formatTimestamp } from "@/lib/format/time";

/** The one window that is open: the person, taking them off the team, or a new role that asks something first. */
type Open = "person" | "removing" | "role" | null;

/** One person on the team. Pressing them opens their role, their numbers and removing them. */
export function MemberRow({
  member,
  canManage,
  isSelf,
  teammates,
}: {
  member: Member;
  canManage: boolean;
  isSelf: boolean;
  /** Who could take over this person's open work (#276). */
  teammates: Member[];
}) {
  const t = useT();
  const updateRole = useUpdateMemberRole();
  const { userId } = useActiveCompany();
  const [open, setOpen] = useState<Open>(null);
  const [newRole, setNewRole] = useState<AssignableRole>("read_only");
  const answers = roleHasCapability(member.role, "conversations.send");
  const holdings = useMemberHoldings(canManage && answers && open !== null ? member.id : null);
  // Whoever changes the role, as when removing somebody. Nobody takes over from themselves.
  const [takesOver, setTakesOver] = useState<string | null>(isSelf ? null : userId);
  const name = member.display_name || t("appShell.teamFallbackName");
  const row = {
    leading: <PersonAvatar name={name} />,
    title: isSelf ? `${name} ${t("appShell.teamYouSuffix")}` : name,
    detail: roleLabels(t)[member.role],
  };
  // The owner has every number, and the role moves only by handing the workspace over.
  if (!canManage || member.role === "owner") return <ItemRow {...row} />;

  const stopsAnswering = (role: AssignableRole) => answers && !roleHasCapability(role, "conversations.send");

  function pickRole(role: AssignableRole) {
    // #538: an admin who picks a lesser role for themselves can't change it back.
    const asks = roleChangeNeedsConfirming(isSelf, member.role, role) ||
      (stopsAnswering(role) && (holdings.isPending || hasOpenWork(holdings.data)));
    if (!asks) {
      changeRole(role);
      return;
    }
    setNewRole(role);
    setOpen("role");
  }

  function changeRole(role: AssignableRole) {
    updateRole.mutate(
      {
        memberId: member.id,
        role,
        ...(roleChangeNeedsConfirming(isSelf, member.role, role) && { [SELF_DOWNGRADE_ACK]: true }),
        ...(stopsAnswering(role) && { reassignTo: takesOver }),
      },
      {
        onSuccess: () => setOpen((now) => (now === "person" ? now : null)),
        onError: (cause) =>
          toast.error(cause instanceof ApiError ? cause.message : t("appShell.teamRoleChangeFailed")),
      },
    );
  }

  const handOver = stopsAnswering(newRole) && (
    <TakesOver holdings={holdings} teammates={teammates} value={takesOver} onChange={setTakesOver} />
  );
  const change = {
    pending: updateRole.isPending,
    confirmDisabled: stopsAnswering(newRole) && holdings.isPending,
    onConfirm: () => changeRole(newRole),
  };

  return (
    <>
      <ItemRow {...row} onOpen={() => setOpen("person")} />
      <Dialog open={open === "person"} onOpenChange={(isOpen) => setOpen(isOpen ? "person" : null)}>
        <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
          <DialogHeader className="px-6 sm:pl-0">
            <DialogTitle className="leading-snug wrap-anywhere">{name}</DialogTitle>
          </DialogHeader>
          <div className="min-w-0 space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor="member-role">{t("appShell.teamRoleLabel")}</Label>
              <RoleSelect
                id="member-role"
                value={member.role}
                t={t}
                className="w-full"
                disabled={updateRole.isPending}
                onValueChange={pickRole}
              />
            </div>
            <MemberNumbers userId={member.user_id} role={member.role} />
          </div>
          {!isSelf && (
            <DialogFooter className="sm:justify-start">
              <Button type="button" variant="outline" className="text-destructive" onClick={() => setOpen("removing")}>
                {t("appShell.teamRemoveAction")}
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
      {isSelf ? (
        <GiveUpAccessDialog from={member.role} to={open === "role" ? newRole : null} {...change} onCancel={() => setOpen("person")}>
          {handOver}
        </GiveUpAccessDialog>
      ) : (
        <ConfirmDialog
          open={open === "role"}
          onOpenChange={(isOpen) => !isOpen && setOpen("person")}
          title={t("appShell.teamChangeRoleTitle", { name, role: roleLabels(t)[newRole] })}
          confirmLabel={t("appShell.teamChangeRole")}
          tone="default"
          {...change}
        >
          {handOver}
        </ConfirmDialog>
      )}
      <RemoveMemberDialog
        member={member}
        name={name}
        teammates={teammates}
        open={open === "removing"}
        onOpenChange={(isOpen) => setOpen(isOpen ? "removing" : null)}
      />
    </>
  );
}

/** Somebody who has left. Nothing can be done to them. */
export function RemovedMemberRow({ member }: { member: Member }) {
  const t = useT();
  const name = member.display_name || t("appShell.teamFallbackName");
  return (
    <ItemRow
      leading={<PersonAvatar name={name} />}
      title={name}
      detail={t("appShell.teamRemovedAgo", {
        when: formatTimestamp(member.deactivated_at ?? "", { style: "short", t }),
      })}
    />
  );
}

function PersonAvatar({ name }: { name: string }) {
  return (
    <Avatar className="size-8">
      <AvatarFallback className="bg-primary/10 text-xs font-medium text-primary">{avatarInitials(name)}</AvatarFallback>
    </Avatar>
  );
}
