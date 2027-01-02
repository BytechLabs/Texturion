import { roleHasCapability, SELF_DOWNGRADE_ACK } from "@loonext/shared";
import type { AssignableRole } from "@loonext/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import { useCompanyId } from "@/lib/company/provider";

import { apiFetch } from "./client";
import { isInviteLink } from "@/lib/auth/invite-link";
import { keys } from "./keys";
import type {
  AcceptedInvite,
  CreatedInvite,
  Invite,
  Member,
  MemberHoldings,
  MyInvite,
  OffboardResult,
  Page,
} from "./types";

/** GET /v1/members — members + roles + profile display names. */
export function useMembers() {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: keys.members(companyId),
    queryFn: () => apiFetch<Page<Member>>("/v1/members", { companyId }),
    staleTime: 5 * 60_000,
  });
}

/** Everyone on the team today, whether or not they answer customers. */
export function useActiveMembers(): Member[] {
  const { data } = useMembers();
  return useMemo(() => (data?.data ?? []).filter((member) => member.deactivated_at === null), [data]);
}

/** Everyone who can be given work: a viewer and a bookkeeper can't do any. Somebody who has it already stays, to be taken off. */
export function useWorkers(onIt: readonly (string | null)[] = []): Member[] {
  const members = useActiveMembers();
  const works = (member: Member) => roleHasCapability(member.role, "conversations.note");
  const workers = useMemo(() => members.filter(works), [members]);
  return onIt.length === 0 ? workers : members.filter((member) => works(member) || onIt.includes(member.user_id));
}

/** Whether to show who has what. Assumed until it's known, so a crew's screen doesn't move when the names arrive. */
export function useHasTeammates(): boolean {
  const known = useMembers().data !== undefined;
  return useActiveMembers().length > 1 || !known;
}

/** The work moved, so every list that shows an assignee is now stale. */
function refreshWork(queryClient: QueryClient, companyId: string) {
  void queryClient.invalidateQueries({ queryKey: [companyId, "conversations"] });
  void queryClient.invalidateQueries({ queryKey: [companyId, "tasks"] });
}

/** PATCH /v1/members/:id — change an assignable role. */
export function useUpdateMemberRole() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      memberId: string;
      role: AssignableRole;
      /**
       * #538: present only when somebody is giving up their OWN access, having
       * been shown what that costs. The server refuses a self-downgrade without
       * it, so this is the client's evidence that the dialog was seen — not a
       * flag to set by default.
       */
      [SELF_DOWNGRADE_ACK]?: true;
      /** Who takes over their open work, for a role that can't answer customers. Null is nobody. */
      reassignTo?: string | null;
    }) =>
      apiFetch<Omit<Member, "display_name">>(`/v1/members/${input.memberId}`, {
        method: "PATCH",
        companyId,
        body: {
          role: input.role,
          ...(input[SELF_DOWNGRADE_ACK]
            ? { [SELF_DOWNGRADE_ACK]: true }
            : {}),
          ...(input.reassignTo !== undefined && { reassign_to: input.reassignTo }),
        },
      }),
    onSuccess: (updated, { reassignTo }) => {
      queryClient.setQueryData<Page<Member>>(keys.members(companyId), (page) =>
        page
          ? {
              ...page,
              data: page.data.map((m) =>
                m.id === updated.id ? { ...m, role: updated.role } : m,
              ),
            }
          : page,
      );
      if (reassignTo !== undefined) refreshWork(queryClient, companyId);
    },
  });
}

/** DELETE /v1/members/:id — deactivate (frees the seat, never a row delete). */
/**
 * GET /v1/members/:id/holdings (#276) — the open conversations and tasks this
 * person is carrying, so the removal flow can ask where they should go.
 * Enabled only while the dialog is open; asking on every list render would be
 * two queries per member for a number nobody is looking at.
 */
export function useMemberHoldings(memberId: string | null) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: [companyId, "members", memberId, "holdings"] as const,
    enabled: memberId !== null,
    queryFn: () =>
      apiFetch<MemberHoldings>(`/v1/members/${memberId}/holdings`, {
        companyId,
      }),
  });
}

/**
 * DELETE /v1/members/:id (#276) — remove someone and hand their open work on.
 *
 * `reassignTo` null RELEASES the work to the whole crew, which is a real
 * choice; what is no longer possible is leaving it pointing at someone who is
 * gone. The response says what actually moved so the confirmation can be
 * specific instead of a shrug.
 */
export function useDeactivateMember() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { memberId: string; reassignTo: string | null }) =>
      apiFetch<OffboardResult>(`/v1/members/${input.memberId}`, {
        method: "DELETE",
        companyId,
        searchParams: { reassign_to: input.reassignTo ?? undefined },
      }),
    onSuccess: (_result, input) => {
      queryClient.setQueryData<Page<Member>>(keys.members(companyId), (page) =>
        page
          ? {
              ...page,
              data: page.data.map((m) =>
                m.id === input.memberId
                  ? { ...m, deactivated_at: new Date().toISOString() }
                  : m,
              ),
            }
          : page,
      );
      refreshWork(queryClient, companyId);
    },
  });
}

/** GET /v1/invites — owner/admin. */
export function useInvites() {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: keys.invites(companyId),
    queryFn: () => apiFetch<Page<Invite>>("/v1/invites", { companyId }),
  });
}

/**
 * POST /v1/invites — { email, role, note? }; seat limit enforced server-side
 * (409). The response carries `email_sent` (false when the address already has
 * an account) so the caller can prompt the inviter to share the accept link.
 *
 * #521: `note` is why this person is being added, in the inviter's own words,
 * and it travels with the invite to the member's joining screen. Optional, 500
 * characters, and written once. There is no edit path, because an invite that
 * has been sent is something somebody has already read.
 */
export function useCreateInvite() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      /** Null makes a link to pass on instead of an email. */
      email: string | null;
      /** Who the link is for. */
      name?: string;
      role: AssignableRole;
      note?: string | null;
      /** Only the numbers that differ from what the role starts with. */
      numbers?: Invite["numbers"];
    }) =>
      apiFetch<CreatedInvite>("/v1/invites", {
        method: "POST",
        companyId,
        body: input,
      }),
    onSuccess: (invite) => {
      queryClient.setQueryData<Page<Invite>>(keys.invites(companyId), (page) =>
        page ? { ...page, data: [invite, ...page.data.filter((item) => item.id !== invite.id)] } : page,
      );
    },
  });
}

export function useResendInvite() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (inviteId: string) =>
      apiFetch<CreatedInvite>(`/v1/invites/${inviteId}/resend`, {
        method: "POST",
        companyId,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.invites(companyId) }),
  });
}

/** PATCH /v1/invites/:id: the role and the numbers somebody will join with. Shown at once. */
export function useUpdateInvite() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ inviteId, ...change }: { inviteId: string; role?: AssignableRole; numbers?: Invite["numbers"] }) =>
      apiFetch<Invite>(`/v1/invites/${inviteId}`, {
        method: "PATCH",
        companyId,
        body: change,
      }),
    onMutate: async ({ inviteId, ...change }) => {
      await queryClient.cancelQueries({ queryKey: keys.invites(companyId) });
      queryClient.setQueryData<Page<Invite>>(keys.invites(companyId), (page) =>
        page && {
          ...page,
          data: page.data.map((item) => (item.id === inviteId ? { ...item, ...change } : item)),
        },
      );
    },
    onError: () => queryClient.invalidateQueries({ queryKey: keys.invites(companyId) }),
    onSuccess: (invite) => {
      queryClient.setQueryData<Page<Invite>>(keys.invites(companyId), (page) =>
        page
          ? { ...page, data: page.data.map((item) => (item.id === invite.id ? invite : item)) }
          : page,
      );
    },
  });
}

/** DELETE /v1/invites/:id — revoke a pending invite. */
export function useRevokeInvite() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (inviteId: string) =>
      apiFetch<undefined>(`/v1/invites/${inviteId}`, {
        method: "DELETE",
        companyId,
      }),
    onSuccess: (_void, inviteId) => {
      queryClient.setQueryData<Page<Invite>>(keys.invites(companyId), (page) =>
        page
          ? {
              ...page,
              data: page.data.map((i) =>
                i.id === inviteId
                  ? { ...i, revoked_at: new Date().toISOString() }
                  : i,
              ),
            }
          : page,
      );
    },
  });
}

/**
 * GET /v1/invites/mine — company-exempt (#109): the caller's own PENDING
 * invites across all companies, matched server-side on their confirmed email.
 * Powers the in-app "you've been invited — Join" banner and the first screen of
 * onboarding.
 */
export function useMyInvites(enabled = true) {
  return useQuery({
    queryKey: keys.myInvites,
    enabled,
    queryFn: () => apiFetch<{ data: MyInvite[] }>("/v1/invites/mine"),
    // The banner is ambient — a gentle refetch cadence, no realtime needed.
    staleTime: 60_000,
  });
}

/**
 * POST /v1/invites/accept — company-exempt (the caller is not a member yet).
 * Used by /invite/[token]; the caller refreshes /v1/me and activates the new
 * company on success.
 */
export function acceptInvite(invite: string): Promise<AcceptedInvite> {
  return apiFetch<AcceptedInvite>("/v1/invites/accept", {
    method: "POST",
    body: isInviteLink(invite) ? { token: invite } : { invite_id: invite },
  });
}

export function useAcceptInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: acceptInvite,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.me });
      // #109: the banner's pending set changed too.
      void queryClient.invalidateQueries({ queryKey: keys.myInvites });
    },
  });
}

/** What leaving reports back — the work that was released, and access ended. */
export interface LeaveResult {
  conversations_released: number;
  tasks_released: number;
  sessions_ended: number;
  push_devices_removed: number;
}

/**
 * #406: leave this workspace yourself.
 *
 * Every membership action used to be something done TO a member and never BY
 * one, so a tech who quit on Friday still had the customer list on Monday. The
 * person with the strongest reason to sever the connection was the only one who
 * could not.
 */
export function useLeaveWorkspace() {
  const companyId = useCompanyId();
  return useMutation({
    mutationFn: () =>
      apiFetch<LeaveResult>("/v1/members/me", {
        method: "DELETE",
        companyId,
      }),
  });
}
