"use client";

import { roleHasCapability } from "@loonext/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { preconnect } from "react-dom";

import { GateSignOut } from "@/components/shell/gate-escape";
import { SessionExpiredCard } from "@/components/shell/session-expired";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { publicEnv } from "@/env";
import { LocaleProvider, useT } from "@/i18n/provider";
import { keys } from "@/lib/api/keys";
import { meCompanyQueryOptions, useMe } from "@/lib/api/me";
import type { ClosedWorkspace, MemberRole, Membership } from "@/lib/api/types";
import { useSession } from "@/lib/auth/use-session-ready";
import { uuidOrNull } from "@/lib/uuid";

import {
  readCompanyCookie,
  resolveActiveCompanyId,
  writeCompanyCookie,
} from "./cookie";

const API_ORIGIN = new URL(publicEnv.NEXT_PUBLIC_API_URL).origin;

/** Set by LandingGate on the first app screen of a browser session (D23). */
export const LANDED_KEY = "jt-landed";

function landingRoleKey(userId: string, companyId: string): string {
  return `loonext:landing-role:${userId}:${companyId}`;
}

/**
 * The role LandingGate resolved, kept so the next launch can send a member to
 * For you while /v1/me is still in flight. A hint only: LandingGate decides.
 */
export function rememberLandingRole(
  userId: string,
  companyId: string,
  role: MemberRole,
): void {
  try {
    localStorage.setItem(landingRoleKey(userId, companyId), role);
  } catch {
    // Storage disabled: every launch waits for /v1/me, as before.
  }
}

function readLandingRole(userId: string, companyId: string): string | null {
  try {
    return localStorage.getItem(landingRoleKey(userId, companyId));
  } catch {
    return null;
  }
}

function hasLanded(): boolean {
  try {
    return sessionStorage.getItem(LANDED_KEY) === "1";
  } catch {
    return false;
  }
}

export interface CompanyContextValue {
  companyId: string;
  /** The active membership (name, role, subscription state). */
  membership: Membership;
  memberships: Membership[];
  /** The ones this member closed and can still reopen. */
  closedWorkspaces: ClosedWorkspace[];
  role: MemberRole;
  userId: string;
  displayName: string;
  /** Persist + activate another workspace (multi-company users only). */
  switchCompany: (companyId: string) => void;
}

const CompanyContext = createContext<CompanyContextValue | null>(null);

/** About seven seconds, with the waits of useMe. */
const FAILURES_BEFORE_SAYING_SO = 2;

/**
 * Resolves the active company from GET /v1/me, persists the choice in a
 * cookie, and provides it to the API hooks (X-Company-Id) and the realtime
 * channel (G12). Users with no membership are routed to onboarding;
 * single-company users never see a switcher (the shell checks
 * `memberships.length`).
 */
export function CompanyProvider({
  children,
  scopeClassName = "",
}: {
  children: React.ReactNode;
  /**
   * The app's font and token scope, from the (app) layout that owns it, so the
   * gates drawn before the shell use the shell's face instead of Inter.
   */
  scopeClassName?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  /*
   * #228: these three sentences read English, and that is not an oversight.
   *
   * The LocaleProvider this component mounts is BELOW every branch that uses
   * them — a failed or unresolved /v1/me is exactly the state in which the
   * member's language is not yet known — so `t` here resolves against the
   * default catalogue. The keys are in the catalogue anyway: the day a
   * provider sits above this one, these translate without a second pass, and
   * until then they are no more English than they were as literals.
   */
  const t = useT();

  // Gate /v1/me on the resolved Supabase session so the first call after an
  // OAuth redirect carries a token (shared with the onboarding wizard, which
  // loads /me the same way outside this provider).
  const session = useSession();
  const sessionState = session.state;
  const me = useMe(sessionState === "ready");
  const [chosen, setChosen] = useState<string | null>(() =>
    readCompanyCookie(),
  );
  const memberships = useMemo(
    () => me.data?.memberships ?? [],
    [me.data?.memberships],
  );
  const activeId = resolveActiveCompanyId(memberships, chosen);

  // The next person to sign in on this tab must not start from this one's data.
  useEffect(() => {
    if (sessionState === "signed-out") queryClient.clear();
  }, [sessionState, queryClient]);

  // The hydrated /v1/me for the remembered workspace starts beside the plain
  // one, so RealtimeProvider and useCompany join it instead of waiting for
  // /v1/me first. A stale cookie's refusal is ignored: the effect below
  // rewrites the cookie and this follows it. No retry override: the query is
  // shared, and the last observer to render sets the retries of its refetches.
  const rememberedId = uuidOrNull(chosen);
  const workspaceId = activeId ?? rememberedId;
  const hydrated = useQuery({
    ...meCompanyQueryOptions(queryClient, workspaceId ?? ""),
    enabled: sessionState === "ready" && workspaceId !== null,
  });

  // D23 for a member's launch: the hop to For you overlaps /v1/me, and the
  // inbox never mounts. LandingGate still checks the real role.
  const sentToForYou = useRef(false);
  useEffect(() => {
    if (sentToForYou.current || me.data || session.userId === null) return;
    if (rememberedId === null || pathname !== "/inbox" || hasLanded()) return;
    if (readLandingRole(session.userId, rememberedId) !== "member") return;
    sentToForYou.current = true;
    router.replace("/for-you");
  }, [me.data, session.userId, rememberedId, pathname, router]);

  // Keep the cookie in sync when the fallback (first membership) was used or
  // the persisted company disappeared.
  useEffect(() => {
    if (activeId !== null && activeId !== chosen) {
      writeCompanyCookie(activeId);
      setChosen(activeId);
    }
  }, [activeId, chosen]);

  // An account with no workspace belongs in onboarding (SPEC §4.1), and one whose
  // workspace is closed or locked where it says so.
  const needsOnboarding = me.isSuccess && memberships.length === 0;
  const isClosed =
    needsOnboarding &&
    [...(me.data.closed_workspaces ?? []), ...(me.data.locked_workspaces ?? [])].length > 0;
  useEffect(() => {
    if (needsOnboarding) router.replace(isClosed ? "/onboarding/closed" : "/onboarding");
  }, [needsOnboarding, isClosed, router]);

  const switchCompany = useCallback(
    (companyId: string) => {
      if (companyId === activeId) return; // re-selecting the current one is a no-op
      writeCompanyCookie(companyId);
      setChosen(companyId);
      // Leave the entity URL behind. Every id in the path — conversation, task,
      // contact — belongs to the workspace you just LEFT, so switching from
      // /inbox/<id> re-rendered the same route against the new company and
      // showed "this conversation doesn't exist". Land somewhere that is valid
      // in any workspace instead.
      router.replace("/for-you");
    },
    [activeId, router],
  );

  const value = useMemo<CompanyContextValue | null>(() => {
    if (!me.data || activeId === null) return null;
    const membership = memberships.find((m) => m.company_id === activeId);
    if (!membership) return null;
    return {
      companyId: activeId,
      membership,
      memberships,
      closedWorkspaces: (me.data.closed_workspaces ?? []).filter(({ role }) =>
        roleHasCapability(role, "workspace.own"),
      ),
      role: membership.role,
      userId: me.data.user_id,
      displayName: me.data.display_name,
      switchCompany,
    };
  }, [me.data, activeId, memberships, switchCompany]);

  // An owner/admin whose checkout never completed belongs back in onboarding to
  // finish paying (SPEC §4.1). Members can't pay, so they stay in the app and
  // see the "ask your owner" workspace banner instead of a dead redirect loop.
  const needsSetup =
    value !== null &&
    value.role !== "member" &&
    (value.membership.subscription_status === "incomplete" ||
      value.membership.subscription_status === "incomplete_expired");
  useEffect(() => {
    if (needsSetup) router.replace("/onboarding");
  }, [needsSetup, router]);

  // The first /v1/me waits on getSession(), so the connection is opened now.
  // Anonymous, like the uncredentialed fetch that will reuse it.
  preconnect(API_ORIGIN, { crossOrigin: "anonymous" });

  /** At once, instead of when the next try is due. */
  async function tryAgain() {
    await queryClient.cancelQueries({ queryKey: keys.me, exact: true });
    await me.refetch();
  }

  // A session that resolved to "no session" is NOT loading — it is a dead end.
  // The middleware fails open, so nothing downstream redirects, and this gate
  // used to sit on "Loading your workspace…" forever with no sign-out and no
  // route back to login. Say what happened and offer the way out. It also
  // replaces a loaded shell whose session ended, since every read now 401s.
  if (sessionState === "signed-out") {
    return (
      <div className={scopeClassName}>
        <SessionExpiredCard />
      </div>
    );
  }

  // Only a FIRST load that failed. A background refetch that fails keeps the
  // cached /me, and with it the shell, realtime and the softphone.
  // It is said after some seconds without a signal, while the retries go on: they take over a minute.
  if (me.isLoadingError || (me.isPending && me.failureCount > FAILURES_BEFORE_SAYING_SO)) {
    // The last retry-only dead end from the #207 gate-escape audit: with /me
    // failed, memberships are unknowable, so no workspace switcher is possible
    // here - but sign-out must still be reachable (shared GateSignOut, the
    // same escape the gate layouts mount).
    return (
      <div
        className={`${scopeClassName} flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center`}
      >
        <p className="text-sm text-muted-foreground">
          {t("misc.workspaceLoadFailed")}
        </p>
        {/* Away from "Sign out": without a signal nobody gets back in. */}
        <Button onClick={() => void tryAgain()} variant="outline" className="mb-6 h-11 px-6">
          {t("common.retry")}
        </Button>
        <GateSignOut />
      </div>
    );
  }

  if (!value || needsSetup || hydrated.isPending) {
    // Loading (or redirecting to onboarding): named state, never a bare
    // spinner (G1 "no spinners without words").
    return (
      <div
        className={`${scopeClassName} flex min-h-screen flex-col items-center justify-center gap-3 px-6`}
      >
        <Skeleton className="h-8 w-40" />
        <p className="text-sm text-muted-foreground">
          {(needsOnboarding && !isClosed) || needsSetup
            ? t("misc.workspaceTakingYouToSetup")
            : t("misc.workspaceLoading")}
        </p>
      </div>
    );
  }

  return (
    <CompanyContext.Provider value={value}>
      {/*
       * #228: the app's language, decided once, here.
       *
       * This is the only place in the tree where all three inputs exist at
       * once — the member's own setting from /v1/me, the device's, and the
       * workspace's. And it is safe to read `navigator.language` from: nothing
       * under this provider is server-rendered, because it renders only after
       * a client-side /me resolves. Reading the navigator higher up would make
       * the first paint disagree with the second, which React resolves by
       * silently discarding the server HTML on every load.
       */}
      <LocaleProvider
        userLocale={me.data?.locale ?? null}
        companyLocale={value.membership.locale ?? null}
        deviceLocale={
          typeof navigator === "undefined" ? null : navigator.language
        }
      >
        {children}
      </LocaleProvider>
    </CompanyContext.Provider>
  );
}

/** Active company context; throws outside the (app) shell. */
export function useActiveCompany(): CompanyContextValue {
  const value = useContext(CompanyContext);
  if (!value) {
    throw new Error("useActiveCompany must be used inside CompanyProvider");
  }
  return value;
}

/** Shorthand for the X-Company-Id every scoped hook injects. */
export function useCompanyId(): string {
  return useActiveCompany().companyId;
}
