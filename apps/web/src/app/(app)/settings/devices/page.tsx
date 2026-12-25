"use client";

import { avatarInitials } from "@loonext/shared";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DeviceRow } from "@/components/settings/device-row";
import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { LoadError } from "@/components/ui/load-error";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import {
  useMySessions,
  useRevokeMemberSessions,
  useRevokeMySession,
  useWorkspaceSessions,
} from "@/lib/api/sessions";
import { useMembers } from "@/lib/api/team";
import type { WorkspaceSession } from "@/lib/api/sessions";
import type { Member } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";
import { formatTimestamp } from "@/lib/format/time";

/** Enough to spot a phone that should not be there; the rest is one press away. */
const DEVICES_SHOWN = 5;

/**
 * /settings/devices (#236) — what is signed in, and how to kill it.
 *
 * A phone is the primary device for this product, and phones get lost, stolen,
 * sold, and handed to the next person when a tech quits. Until this screen
 * existed there was no answer to "what is currently signed in", so the only
 * people who could act — the person whose account it is, and the owner who
 * knows somebody left — had nothing to act on.
 *
 * Two lists, in that order, because that is the order the two questions get
 * asked in: my own devices first (everyone has this question), then the crew's
 * (only an owner or admin does).
 */
export default function DevicesSettingsPage() {
  const t = useT();
  const { role } = useActiveCompany();
  const isAdmin = role === "owner" || role === "admin";

  return (
    <SettingsPage title={t("appShell.devicesTitle")}>
      <div className="space-y-6">
        <MyDevices />
        {isAdmin && <TeamDevices />}
      </div>
    </SettingsPage>
  );
}

function MyDevices() {
  const t = useT();
  const sessions = useMySessions();
  const revoke = useRevokeMySession();
  const [confirmAll, setConfirmAll] = useState(false);
  const [showsAll, setShowsAll] = useState(false);

  const rows = sessions.data?.data ?? [];
  // "This device" first, always. It is the row the reader needs to identify
  // and dismiss before any of the others mean anything.
  const ordered = rows.toSorted(
    (a, b) => Number(b.current) - Number(a.current),
  );
  const shown = showsAll ? ordered : ordered.slice(0, DEVICES_SHOWN);
  const others = rows.filter((row) => !row.current).length;

  function signOut(sessionId: string) {
    revoke.mutate(
      { sessionId },
      {
        onSuccess: () => toast.success(t("appShell.devicesSignedOutOne")),
        onError: (error) =>
          toast.error(
            error instanceof ApiError
              ? error.message
              : t("appShell.devicesSignOutOneFailed"),
          ),
      },
    );
  }

  function signOutEverywhereElse() {
    revoke.mutate(
      { others: true },
      {
        onSuccess: (result) => {
          setConfirmAll(false);
          toast.success(
            result.sessions === 0
              ? t("appShell.devicesNothingElseSignedIn")
              : t("appShell.devicesSignedOutOthers", {
                  count: result.sessions,
                  devices:
                    result.sessions === 1
                      ? t("appShell.deviceSingular")
                      : t("appShell.devicePlural"),
                }),
          );
        },
        onError: (error) =>
          toast.error(
            error instanceof ApiError
              ? error.message
              : t("appShell.devicesSignOutOthersFailed"),
          ),
      },
    );
  }

  return (
    <SettingsCard id="my-devices" title={t("appShell.devicesMineTitle")}>
      {sessions.isPending && (
        <div className="space-y-3" aria-label={t("appShell.devicesMineLoading")}>
          <Skeleton className="h-14 w-full rounded-md" />
          <Skeleton className="h-14 w-full rounded-md" />
        </div>
      )}

      {sessions.isError && <LoadError onRetry={() => void sessions.refetch()} />}

      {sessions.isSuccess && ordered.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {t("appShell.devicesNoneSignedIn")}
        </p>
      )}

      {sessions.isSuccess && ordered.length > 0 && (
        <div className="divide-y divide-border-subtle">
          {shown.map((row) => (
            <DeviceRow
              key={row.id}
              client={row.client}
              location={row.location}
              lastActiveAt={row.last_active_at}
              userAgent={row.user_agent}
              current={row.current}
              action={
                row.current ? undefined : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={revoke.isPending}
                    onClick={() => signOut(row.id)}
                  >
                    {t("appShell.devicesSignOut")}
                  </Button>
                )
              }
            />
          ))}
        </div>
      )}

      {others > 0 && (
        <div className="mt-4 flex flex-wrap gap-2 border-t border-border-subtle pt-4">
          {ordered.length > shown.length && (
            <Button type="button" variant="outline" onClick={() => setShowsAll(true)}>
              {t("appShell.devicesShowAll", { count: ordered.length })}
            </Button>
          )}
          <Button type="button" variant="outline" onClick={() => setConfirmAll(true)}>
            {t("appShell.devicesSignOutEverywhereElse")}
          </Button>
        </div>
      )}

      {/* One device is a small, reversible act (they sign back in). Everything
          at once is not, so it asks first. */}
      <ConfirmDialog
        open={confirmAll}
        onOpenChange={setConfirmAll}
        title={t("appShell.devicesSignOutEverywhereElseTitle")}
        description={
          others === 1
            ? t("appShell.devicesSignOutEverywhereElseBodyOne")
            : t("appShell.devicesSignOutEverywhereElseBody", { count: others })
        }
        confirmLabel={t("appShell.devicesSignThemOut")}
        pending={revoke.isPending}
        onConfirm={signOutEverywhereElse}
      />
    </SettingsCard>
  );
}

interface TeammateDevices {
  memberId: string;
  name: string;
  count: number;
  lastActiveAt: string;
}

/**
 * One row per teammate, latest first, because signing out from here signs a
 * person out everywhere. Left out: whoever is reading, whose devices are in the
 * card above, and the owner, whom an admin cannot sign out.
 */
function devicesByTeammate(
  sessions: readonly WorkspaceSession[],
  teammates: readonly Member[],
  fallbackName: string,
): TeammateDevices[] {
  return teammates
    .flatMap((member) => {
      const lastActive = sessions
        .filter((session) => session.member_id === member.id)
        .map((session) => session.last_active_at)
        .toSorted();
      const lastActiveAt = lastActive.at(-1);
      if (lastActiveAt === undefined) return [];
      return {
        memberId: member.id,
        name: member.display_name?.trim() || fallbackName,
        count: lastActive.length,
        lastActiveAt,
      };
    })
    .toSorted((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
}

function TeamDevices() {
  const t = useT();
  const { userId } = useActiveCompany();
  const sessions = useWorkspaceSessions(true);
  const members = useMembers();
  const revoke = useRevokeMemberSessions();
  const [target, setTarget] = useState<TeammateDevices | null>(null);

  const teammates = (members.data?.data ?? []).filter(
    (member) =>
      member.deactivated_at === null && member.user_id !== userId && member.role !== "owner",
  );
  const rows = devicesByTeammate(
    sessions.data?.data ?? [],
    teammates,
    t("appShell.devicesACrewMember"),
  );
  const isLoading = sessions.isPending || members.isPending;
  const isFailed = sessions.isError || members.isError;

  if (!isLoading && !isFailed && teammates.length === 0) return null;

  function signOutMember() {
    if (!target) return;
    revoke.mutate(target.memberId, {
      onSuccess: (result) => {
        setTarget(null);
        toast.success(
          result.sessions === 0
            ? t("appShell.devicesTheyHadNothing")
            : t("appShell.devicesSignedMemberOut", {
                name: target.name,
                count: result.sessions,
                devices:
                  result.sessions === 1
                    ? t("appShell.deviceSingular")
                    : t("appShell.devicePlural"),
              }),
        );
      },
      onError: (error) => {
        toast.error(
          error instanceof ApiError
            ? error.message
            : t("appShell.devicesSignThemOutFailed"),
        );
      },
    });
  }

  return (
    <SettingsCard id="crew-devices" title={t("appShell.devicesCrewTitle")}>
      {isFailed && (
        <LoadError
          onRetry={() => {
            void sessions.refetch();
            void members.refetch();
          }}
        />
      )}

      {isLoading && !isFailed && (
        <div className="space-y-3" aria-label={t("appShell.devicesCrewLoading")}>
          <Skeleton className="h-14 w-full rounded-md" />
          <Skeleton className="h-14 w-full rounded-md" />
        </div>
      )}

      {!isLoading && !isFailed && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {t("appShell.devicesCrewNoneSignedIn")}
        </p>
      )}

      {!isLoading && !isFailed && rows.length > 0 && (
        <div className="divide-y divide-border-subtle">
          {rows.map((row) => (
            <div key={row.memberId} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
              <Avatar className="size-8">
                <AvatarFallback className="bg-primary/10 text-xs font-medium text-primary">
                  {avatarInitials(row.name)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium break-words">{row.name}</p>
                <p className="text-sm text-muted-foreground">
                  {t(row.count === 1 ? "appShell.devicesCrewCountOne" : "appShell.devicesCrewCount", {
                    count: row.count,
                    when: formatTimestamp(row.lastActiveAt, { style: "long", t }),
                  })}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={revoke.isPending}
                aria-label={t("appShell.devicesSignMemberOutAria", { name: row.name })}
                onClick={() => setTarget(row)}
              >
                {t("appShell.devicesSignOut")}
              </Button>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={target !== null}
        onOpenChange={() => setTarget(null)}
        title={t("appShell.devicesSignMemberOutTitle", {
          name: target?.name ?? "",
        })}
        description={t("appShell.devicesSignMemberOutBody")}
        confirmLabel={t("appShell.devicesSignThemOut")}
        pending={revoke.isPending}
        onConfirm={signOutMember}
      />
    </SettingsCard>
  );
}
