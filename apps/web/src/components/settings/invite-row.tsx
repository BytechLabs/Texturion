"use client";

import { ASSIGNABLE_ROLES, roleHasCapability } from "@loonext/shared";
import { Link2, Mail } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { copyInviteLink, LinkToCopy } from "@/components/settings/invite-link";
import { InviteNumbers } from "@/components/settings/person-numbers";
import { roleLabels, RoleSelect } from "@/components/settings/role-select";
import { WarnBadge } from "@/components/settings/warn-badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ItemRow } from "@/components/ui/item-row";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useResendInvite, useRevokeInvite, useUpdateInvite } from "@/lib/api/team";
import type { Invite } from "@/lib/api/types";
import { formatCalendarDate, formatTimestamp } from "@/lib/format/time";

/** A link is passed around, so it never makes an admin. */
export const LINK_ROLES = ASSIGNABLE_ROLES.filter((role) => !roleHasCapability(role, "team.manage"));

/** Somebody invited who hasn't joined yet. Pressing them opens what can still be changed. */
export function InviteRow({ invite }: { invite: Invite }) {
  const t = useT();
  const [isOpen, setIsOpen] = useState(false);
  const isLink = invite.kind === "link";
  const isExpired = new Date(invite.expires_at).getTime() <= Date.now();
  const name = isLink ? t("appShell.teamLinkInvite") : invite.email;
  const role = roleLabels(t)[invite.role];
  const Icon = isLink ? Link2 : Mail;

  return (
    <>
      <ItemRow
        leading={
          <Avatar className="size-8">
            <AvatarFallback className="bg-muted text-muted-foreground">
              <Icon className="size-4" strokeWidth={1.75} aria-hidden />
            </AvatarFallback>
          </Avatar>
        }
        title={name}
        detail={
          isLink
            ? t("appShell.teamLinkMadeAt", { role, when: formatTimestamp(invite.created_at, { style: "clock", t }) })
            : role
        }
        state={
          isExpired ? (
            <WarnBadge>{t("appShell.teamInviteExpired")}</WarnBadge>
          ) : (
            <Badge variant="secondary">{t("appShell.teamInviteWaiting")}</Badge>
          )
        }
        onOpen={() => setIsOpen(true)}
      />
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="sm:max-w-md">
          <InviteDetails
            invite={invite}
            name={name}
            isLink={isLink}
            isExpired={isExpired}
            onDone={() => setIsOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

function InviteDetails({
  invite,
  name,
  isLink,
  isExpired,
  onDone,
}: {
  invite: Invite;
  name: string;
  isLink: boolean;
  isExpired: boolean;
  onDone: () => void;
}) {
  const t = useT();
  const resend = useResendInvite();
  const revoke = useRevokeInvite();
  const update = useUpdateInvite();
  const [link, setLink] = useState<string | null>(null);
  const isBusy = resend.isPending || revoke.isPending;
  const canResend = invite.allowed_actions?.includes("resend") ?? false;
  const canRevoke = invite.allowed_actions?.includes("revoke") ?? true;
  const until = { when: formatCalendarDate(invite.expires_at, t.locale) };

  const failed = (otherwise: string) => (cause: unknown) =>
    toast.error(cause instanceof ApiError ? cause.message : otherwise);

  function sendAgain() {
    resend.mutate(invite.id, {
      onSuccess: async (sent) => {
        if (!sent.link) toast.success(t("appShell.teamInviteResent"));
        else if (!(await copyInviteLink(sent.link, t))) {
          setLink(sent.link);
          return;
        }
        onDone();
      },
      onError: failed(t("appShell.teamInviteResendFailed")),
    });
  }

  async function copyEmailed() {
    const emailed = `${window.location.origin}/invite/${invite.id}`;
    if (await copyInviteLink(emailed, t)) onDone();
    else setLink(emailed);
  }

  let howLong = t(isLink ? "appShell.teamLinkWorksUntil" : "appShell.teamInviteWorksUntil", until);
  if (isExpired) howLong = t("appShell.teamInviteExpiredOn", until);

  return (
    <>
      <DialogHeader className="px-6 sm:pl-0">
        <DialogTitle className="leading-snug wrap-anywhere">{name}</DialogTitle>
        <DialogDescription>{link ? t("appShell.teamLinkRules") : howLong}</DialogDescription>
      </DialogHeader>
      {link ? (
        <LinkToCopy link={link} onCopied={onDone} />
      ) : (
        <>
          <div className="space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor="invite-role">{t("appShell.teamRoleLabel")}</Label>
              <RoleSelect
                id="invite-role"
                value={invite.role}
                t={t}
                roles={isLink ? LINK_ROLES : undefined}
                className="w-full"
                disabled={isBusy}
                onValueChange={(role) =>
                  update.mutate(
                    { inviteId: invite.id, role },
                    { onError: failed(t("appShell.teamInviteRoleFailed")) },
                  )
                }
              />
            </div>
            {!isExpired && <InviteNumbers invite={invite} />}
            {/* #521: a note can't be changed once it is sent, so this is where its writer reads it again. */}
            {invite.note && (
              <div className="space-y-1.5">
                <p className="text-sm font-medium">{t("appShell.teamNoteLabel")}</p>
                <blockquote className="max-h-24 overflow-y-auto text-sm break-words whitespace-pre-wrap text-muted-foreground">
                  {invite.note}
                </blockquote>
              </div>
            )}
          </div>
          <DialogFooter>
            {canRevoke && (
              <Button
                type="button"
                variant="outline"
                className="text-destructive sm:mr-auto"
                disabled={isBusy}
                onClick={() =>
                  revoke.mutate(invite.id, {
                    onSuccess: () => {
                      toast.success(t("appShell.teamInviteRevoked"));
                      onDone();
                    },
                    onError: failed(t("appShell.teamInviteRevokeFailed")),
                  })
                }
              >
                {t("appShell.teamRevoke")}
              </Button>
            )}
            {!isLink && !isExpired && (
              <Button type="button" variant="outline" disabled={isBusy} onClick={() => void copyEmailed()}>
                {t("appShell.teamCopyLink")}
              </Button>
            )}
            {canResend && (
              <Button type="button" disabled={isBusy} onClick={sendAgain}>
                {t(isLink ? "appShell.teamCopyNewLink" : "appShell.teamResendInvite")}
              </Button>
            )}
          </DialogFooter>
        </>
      )}
    </>
  );
}
