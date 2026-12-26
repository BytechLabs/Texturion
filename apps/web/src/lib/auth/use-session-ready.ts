"use client";

import { useEffect, useState } from "react";

import { closeComposerDrafts, openComposerDraftsFor } from "@/lib/messaging/composer-drafts";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

/**
 * `pending` — still hydrating; `ready` — a session is in hand; `signed-out` —
 * there is no session and one is not coming.
 */
export type SessionState = "pending" | "ready" | "signed-out";

export interface SessionStatus {
  state: SessionState;
  /** The signed-in user's id once a session is in hand. */
  userId: string | null;
}

const PENDING: SessionStatus = { state: "pending", userId: null };

let endingSessionHere = false;

export function isEndingSessionHere(): boolean {
  return endingSessionHere;
}

/**
 * Runs this tab's own sign-out. Its SIGNED_OUT is not reported as `signed-out`:
 * the caller goes to /login next, and the expired-session card would flash in
 * between.
 */
export async function whileEndingSessionHere<T>(
  signOut: () => Promise<T>,
): Promise<T> {
  endingSessionHere = true;
  try {
    return await signOut();
  } finally {
    endingSessionHere = false;
  }
}

/**
 * How long to wait before calling a missing session missing.
 *
 * After an OAuth redirect the client hydrates a beat after mount, so a null
 * `getSession()` is normal for a moment. 2.5s covers that beat — the same
 * window the update-password screen already uses for the same question.
 */
const HYDRATION_GRACE_MS = 2500;

/**
 * Resolves the Supabase browser client's session state.
 *
 * After an OAuth redirect the client hydrates the session a beat after mount,
 * so an authenticated query fired before then goes out tokenless and 401s (the
 * "couldn't load your workspace" / onboarding "check your connection" flash a
 * manual refresh used to clear). Gate those queries on this. Reads the current
 * session with getSession() and stays subscribed so a late SIGNED_IN /
 * INITIAL_SESSION also flips it — belt and suspenders.
 *
 * Crucially it now also settles NEGATIVELY. It used to flip only to true, so a
 * dead or expired session left every caller waiting forever: the workspace gate
 * sat on "Loading your workspace…" indefinitely, with no sign-out and no way
 * back to login, because the middleware fails open and nothing downstream ever
 * enforced. A session that has not arrived within the grace window is reported
 * as `signed-out` so callers can offer a way out; a later SIGNED_IN still wins.
 * A SIGNED_OUT from another tab or a refresh token the server refused settles
 * it at once.
 */
export function useSession(): SessionStatus {
  const [status, setStatus] = useState<SessionStatus>(PENDING);
  useEffect(() => {
    const supabase = getSupabaseBrowser();
    let active = true;
    let graceTimer: ReturnType<typeof setTimeout> | undefined;

    // Keeps the same object when nothing moved, so an hourly TOKEN_REFRESHED
    // does not re-render every gate.
    const settle = (state: SessionState, userId: string | null) => {
      if (userId === null) closeComposerDrafts();
      else openComposerDraftsFor(userId);
      setStatus((current) =>
        current.state === state && current.userId === userId
          ? current
          : { state, userId },
      );
    };

    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (data.session) {
        settle("ready", data.session.user.id);
        return;
      }
      graceTimer = setTimeout(() => {
        if (!active) return;
        // Only settle a state that is STILL pending — a SIGNED_IN that landed
        // during the window has already won.
        setStatus((current) =>
          current.state === "pending"
            ? { state: "signed-out", userId: null }
            : current,
        );
      }, HYDRATION_GRACE_MS);
    });

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (session) {
        if (graceTimer) clearTimeout(graceTimer);
        settle("ready", session.user.id);
      } else if (event === "SIGNED_OUT" && !endingSessionHere) {
        if (graceTimer) clearTimeout(graceTimer);
        settle("signed-out", null);
      }
    });

    return () => {
      active = false;
      if (graceTimer) clearTimeout(graceTimer);
      data.subscription.unsubscribe();
    };
  }, []);
  return status;
}

export function useSessionState(): SessionState {
  return useSession().state;
}

/** Boolean flavour for callers that only gate a query on "do we have a token". */
export function useSessionReady(): boolean {
  return useSessionState() === "ready";
}
