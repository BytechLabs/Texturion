"use client";

import { roleHasCapability } from "@loonext/shared";
import { ChevronDown, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { InviteRow } from "@/components/settings/invite-row";
import { InviteTeammate } from "@/components/settings/invite-teammate";
import { MemberRow, RemovedMemberRow } from "@/components/settings/member-row";
import { CompanySwitchCard } from "@/components/settings/company-switch-row";
import { OwnershipCard } from "@/components/settings/ownership-card";
import { RequireTwoFactorCard } from "@/components/settings/require-two-factor-card";
import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import { LoadError } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { useOwnership } from "@/lib/api/ownership";
import { useInvites, useMembers } from "@/lib/api/team";
import type { Member } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";
import { countActiveMembers, countPendingInvites, seatUsage } from "@/lib/settings/seat-line";
import { cn } from "@/lib/utils";

/** People who left. Kept for the record and folded away: nothing can be done to them. */
function RemovedMembers({ members }: { members: Member[] }) {
  const t = useT();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="mt-5">
      <button
        type="button"
        aria-expanded={isOpen}
        className="tap-target flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        onClick={() => setIsOpen(!isOpen)}
      >
        {t("appShell.teamRemovedCount", { count: members.length })}
        <ChevronDown aria-hidden className={cn("size-4 transition-transform", isOpen && "rotate-180")} />
      </button>
      {isOpen && (
        <div className="mt-2 divide-y divide-border-subtle">
          {members.map((member) => (
            <RemovedMemberRow key={member.id} member={member} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Whoever hasn't joined yet, and the one button that invites. For owners and admins: the server refuses anybody else. */
function Invites({ activeMemberCount }: { activeMemberCount: number }) {
  const t = useT();
  const company = useCompany();
  const invites = useInvites();

  if (invites.isPending || company.isPending) return <Skeleton className="my-3 h-11 w-full" />;
  if (invites.isError || company.isError) {
    return (
      <LoadError
        onRetry={() => {
          void invites.refetch();
          void company.refetch();
        }}
      />
    );
  }

  const waiting = invites.data.data.filter((invite) => invite.accepted_at === null && invite.revoked_at === null);
  const seats = seatUsage(
    activeMemberCount,
    countPendingInvites(invites.data.data, new Date()),
    company.data.plan,
    // #392: the server's number wins, or an owner told they have room is then refused.
    company.data.seat_limit,
  );

  return (
    <>
      {waiting.map((invite) => (
        <InviteRow key={invite.id} invite={invite} />
      ))}
      <div id="team-invites" className="pt-5">
        {seats.full ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">
              {t(seats.canUpgrade ? "appShell.teamSeatsFull" : "appShell.teamSeatsFullTopPlan", { limit: seats.limit })}
            </p>
            {seats.canUpgrade && (
              <Button asChild size="sm" variant="outline">
                <Link href="/settings/billing?reason=seats">
                  {t("appShell.teamSeePlans")}
                  <ChevronRight className="size-4" aria-hidden />
                </Link>
              </Button>
            )}
          </div>
        ) : (
          <InviteTeammate />
        )}
      </div>
    </>
  );
}

export default function TeamSettingsPage() {
  const t = useT();
  const { role, userId } = useActiveCompany();
  const members = useMembers();
  // #314: the two-factor rule for the whole workspace lives on the company.
  const company = useCompany();
  const canManage = roleHasCapability(role, "team.manage");

  const active = members.data?.data.filter((member) => member.deactivated_at === null) ?? [];
  const removed = members.data?.data.filter((member) => member.deactivated_at !== null) ?? [];

  // Shown to everybody, a plain member included: a colleague is often the first
  // to notice a handover that is wrong (#332).
  const ownership = <OwnershipCard members={members.data?.data ?? []} />;
  const isChangingHands = useOwnership().data?.pending != null;

  if (members.isPending) {
    return (
      <SettingsPage title={t("appShell.teamTitle")}>
        <Skeleton className="h-64 w-full rounded-lg" aria-label={t("appShell.teamLoading")} />
      </SettingsPage>
    );
  }
  if (members.isError) {
    return (
      <SettingsPage title={t("appShell.teamTitle")}>
        <LoadError onRetry={() => void members.refetch()} />
      </SettingsPage>
    );
  }
  return (
    <SettingsPage title={t("appShell.teamTitle")}>
      <div className="space-y-6">
        {isChangingHands && ownership}
        <SettingsCard id="team-members">
          <div className="divide-y divide-border-subtle [&>:first-child]:pt-0">
            {active.map((member) => (
              <MemberRow
                key={member.id}
                member={member}
                canManage={canManage}
                isSelf={member.user_id === userId}
                teammates={active.filter((mate) => mate.id !== member.id)}
              />
            ))}
            {canManage ? (
              <Invites activeMemberCount={countActiveMembers(active)} />
            ) : (
              <p className="pt-4 text-sm text-muted-foreground">{t("appShell.teamOwnersOnly")}</p>
            )}
          </div>
          {removed.length > 0 && <RemovedMembers members={removed} />}
        </SettingsCard>
        {!isChangingHands && ownership}
        {/* D377: a crew of one has nobody to compare. */}
        {role === "owner" && company.data && (active.length > 1 || company.data.response_stats_per_member) && (
          <CompanySwitchCard
            id="team-results"
            settingKey="response_stats_per_member"
            saved={company.data.response_stats_per_member}
            onByDefault={false}
            canEdit
            label={t("settingsMore.teamResultsTitle")}
            hint={t("settingsMore.teamResultsBody")}
          />
        )}
        {/* #314: a rule for the whole crew sits with the crew, and only the owner can set one. */}
        {role === "owner" && (
          <RequireTwoFactorCard
            required={company.data?.mfa_required_at != null}
            graceUntil={company.data?.mfa_grace_until ?? null}
            ownerHasIt={company.data?.mfa_setup?.enrolled ?? true}
            progress={company.data?.mfa_setup?.team}
          />
        )}
      </div>
    </SettingsPage>
  );
}
