"use client";

import { avatarInitials } from "@loonext/shared";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { deviceName, DeviceRow, lastActive } from "@/components/settings/device-row";
import { foldDevices } from "@/components/settings/fold-devices";
import type { FoldedDevice } from "@/components/settings/fold-devices";
import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { ItemRow } from "@/components/ui/item-row";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LoadError } from "@/components/ui/load-error";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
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
  const [target, setTarget] = useState<FoldedDevice | null>(null);

  const devices = foldDevices(sessions.data?.data ?? [], (session) => deviceName(session, t));
  const shown = showsAll ? devices : devices.slice(0, DEVICES_SHOWN);
  const others = devices.filter((device) => !device.current).length;

  function signOut(device: FoldedDevice) {
    revoke.mutate(
      { sessionIds: device.sessionIds },
      {
        onSuccess: () => {
          setTarget(null);
          toast.success(t("appShell.devicesSignedOutOne"));
        },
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
                  // The lines on the list, not the sign-ins folded into them.
                  count: others,
                  devices:
                    others === 1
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

      {sessions.isSuccess && devices.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {t("appShell.devicesNoneSignedIn")}
        </p>
      )}

      {sessions.isSuccess && devices.length > 0 && (
        <div className="divide-y divide-border-subtle">
          {shown.map((device) => (
            <DeviceRow
              key={device.sessionIds[0]}
              device={device}
              onOpen={device.current ? undefined : () => setTarget(device)}
            />
          ))}
          {devices.length > shown.length && (
            <ItemRow
              title={t("appShell.devicesShowAll", { count: devices.length })}
              isExpanded={false}
              onOpen={() => setShowsAll(true)}
            />
          )}
        </div>
      )}

      {others > 0 && (
        <Button type="button" variant="outline" className="mt-4" onClick={() => setConfirmAll(true)}>
          {t("appShell.devicesSignOutEverywhereElse")}
        </Button>
      )}

      <ConfirmDialog
        open={target !== null}
        onOpenChange={() => setTarget(null)}
        title={target?.name ?? ""}
        description={
          target && (
            <>
              {target.location && <span className="block">{target.location}</span>}
              {lastActive(target.lastActiveAt, t)}
            </>
          )
        }
        confirmLabel={t("appShell.devicesSignOut")}
        pending={revoke.isPending}
        onConfirm={() => target && signOut(target)}
      />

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
  /** Latest first. */
  devices: FoldedDevice[];
}

/**
 * One row per teammate, latest first, because signing out from here signs a
 * person out everywhere. Left out: whoever is reading, whose devices are in the
 * card above, and the owner, whom an admin cannot sign out.
 */
function devicesByTeammate(
  sessions: readonly WorkspaceSession[],
  teammates: readonly Member[],
  t: Translate,
): TeammateDevices[] {
  return teammates
    .map((member) => ({
      memberId: member.id,
      name: member.display_name?.trim() || t("appShell.devicesACrewMember"),
      devices: foldDevices(
        sessions.filter((session) => session.member_id === member.id),
        (session) => deviceName(session, t),
      ),
    }))
    .filter(({ devices }) => devices.length > 0)
    .toSorted((a, b) => b.devices[0].lastActiveAt.localeCompare(a.devices[0].lastActiveAt));
}

function TeamDevices() {
  const t = useT();
  const { userId } = useActiveCompany();
  const sessions = useWorkspaceSessions(true);
  const members = useMembers();
  const revoke = useRevokeMemberSessions();
  const [target, setTarget] = useState<TeammateDevices | null>(null);
  const [isAsking, setIsAsking] = useState(false);

  const teammates = (members.data?.data ?? []).filter(
    (member) =>
      member.deactivated_at === null && member.user_id !== userId && member.role !== "owner",
  );
  const rows = devicesByTeammate(sessions.data?.data ?? [], teammates, t);
  const isLoading = sessions.isPending || members.isPending;
  const isFailed = sessions.isError || members.isError;

  if (!isLoading && !isFailed && rows.length === 0) return null;

  function close() {
    setTarget(null);
    setIsAsking(false);
  }

  function signOutMember() {
    if (!target) return;
    revoke.mutate(target.memberId, {
      onSuccess: (result) => {
        close();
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

      {!isLoading && !isFailed && (
        <div className="divide-y divide-border-subtle">
          {rows.map((row) => (
            <ItemRow
              key={row.memberId}
              leading={
                <Avatar className="size-8">
                  <AvatarFallback className="bg-primary/10 text-xs font-medium text-primary">
                    {avatarInitials(row.name)}
                  </AvatarFallback>
                </Avatar>
              }
              title={row.name}
              detail={lastActive(row.devices[0].lastActiveAt, t)}
              onOpen={() => setTarget(row)}
            />
          ))}
        </div>
      )}

      <Dialog open={target !== null && !isAsking} onOpenChange={close}>
        <DialogContent
          className="max-h-[85vh] overflow-y-auto sm:max-w-sm"
          aria-describedby={undefined}
        >
          <DialogHeader>
            <DialogTitle className="px-4 leading-tight break-words sm:pr-6 sm:pl-0">
              {target?.name}
            </DialogTitle>
          </DialogHeader>
          <div className="divide-y divide-border-subtle">
            {target?.devices.map((device) => (
              <DeviceRow key={device.sessionIds[0]} device={device} showsPlace />
            ))}
          </div>
          <Button type="button" variant="outline" onClick={() => setIsAsking(true)}>
            {t("appShell.devicesSignThemOut")}
          </Button>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={target !== null && isAsking}
        onOpenChange={close}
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
