import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import type { Session } from "@supabase/supabase-js";

import {
  HELD_SIGN_IN_COOKIE,
  HELD_SIGN_IN_SECONDS,
  readHeldSignIn,
  SWITCH_ACCOUNT_PATH,
} from "@/lib/auth/email-link";
import type { HeldSignIn } from "@/lib/auth/email-link";
import { invitePath } from "@/lib/auth/invite-link";
import { hasSupabaseSessionCookie } from "@/lib/auth/redirects";
import { getSupabaseServer, getSupabaseWithoutCookies } from "@/lib/supabase/server";

type SupabaseServer = Awaited<ReturnType<typeof getSupabaseServer>>;
type LinkType = "signup" | "invite" | "recovery";

/** The signed-in user's id, null for nobody, "unknown" when it could not be read. */
async function signedInUserId(request: NextRequest, supabase: SupabaseServer): Promise<string | null> {
  if (!hasSupabaseSessionCookie(request.cookies.getAll().map(({ name }) => name))) return null;
  try {
    const { data, error } = await supabase.auth.getClaims();
    if (data?.claims) return data.claims.sub;
    return error !== null && isAuthRetryableFetchError(error) ? "unknown" : null;
  } catch {
    return "unknown";
  }
}

/**
 * Spends the link and signs its owner in, unless that would replace somebody
 * else who is signed in here. Then the new session comes back unused, to ask
 * about first. "refused" when the link no longer works.
 */
async function openLink(
  request: NextRequest,
  link: { type: LinkType; token_hash: string },
): Promise<"signed_in" | "refused" | Session> {
  const supabase = await getSupabaseServer();
  const current = await signedInUserId(request, supabase);
  if (current === null) {
    const { data, error } = await supabase.auth.verifyOtp(link);
    return !error && data.session ? "signed_in" : "refused";
  }
  const { data, error } = await getSupabaseWithoutCookies().auth.verifyOtp(link);
  if (error || !data.session) return "refused";
  if (data.session.user.id !== current) return data.session;
  const { error: notSaved } = await supabase.auth.setSession(data.session);
  return notSaved ? "refused" : "signed_in";
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const { origin, searchParams } = request.nextUrl;
  const type = searchParams.get("type");
  const tokenHash = searchParams.get("token_hash");
  const next = URL.parse(searchParams.get("next") ?? "", origin);
  const destination = new URL("/login?error=verification", origin);
  let held: HeldSignIn | null = null;

  let target: string | null = null;
  if (type === "signup") {
    // Somebody who signed up from an invitation goes back to it, not to setting up a business.
    target = (next?.origin === origin && invitePath(next.pathname)) || "/onboarding";
    if (next?.origin === origin && next.pathname === target) target += next.search;
  } else if (
    type === "invite" && next?.origin === origin && invitePath(next.pathname)
  ) {
    target = next.pathname;
  } else if (type === "recovery") {
    target = "/update-password";
    destination.href = new URL(`${target}?link=expired`, origin).href;
  }

  if (target && type !== "recovery") destination.searchParams.set("next", target);
  if (tokenHash && target && (type === "signup" || type === "invite" || type === "recovery")) {
    const opened = await openLink(request, { type, token_hash: tokenHash });
    if (opened !== "refused") {
      const verified = new URL(target, origin);
      // Supabase gives new invitees a generated password during verification.
      if (type === "invite") verified.searchParams.set("setup", "password");
      destination.href = verified.href;
    } else if (type === "invite") {
      const invitation = new URL(target, origin);
      invitation.searchParams.set("link", "expired");
      destination.href = invitation.href;
    }
    if (typeof opened === "object") {
      held = {
        refreshToken: opened.refresh_token,
        email: opened.user.email ?? "",
        next: destination.pathname + destination.search,
      };
      destination.href = new URL(SWITCH_ACCOUNT_PATH, origin).href;
    }
  }

  const response = NextResponse.redirect(destination, {
    headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
  if (held) {
    response.cookies.set(HELD_SIGN_IN_COOKIE, JSON.stringify(held), {
      httpOnly: true,
      maxAge: HELD_SIGN_IN_SECONDS,
      path: "/",
      // Lax: the page that asks is reached from somebody's mailbox.
      sameSite: "lax",
      secure: true,
    });
  }
  return response;
}

/** The yes from /auth/switch-account, once the other account has signed out. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  // Older Safari sends no such header; the cookie's SameSite covers those.
  if ((request.headers.get("sec-fetch-site") ?? "same-origin") !== "same-origin") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const held = readHeldSignIn(request.cookies.get(HELD_SIGN_IN_COOKIE)?.value);
  let next = "/login?error=verification";
  if (held) {
    const supabase = await getSupabaseServer();
    const { data, error } = await supabase.auth.refreshSession({ refresh_token: held.refreshToken });
    if (error && isAuthRetryableFetchError(error)) {
      return NextResponse.json({ error: "unavailable" }, { status: 503 });
    }
    if (data.session) ({ next } = held);
  }
  const response = NextResponse.json({ next }, { headers: { "Cache-Control": "no-store" } });
  response.cookies.set(HELD_SIGN_IN_COOKIE, "", { maxAge: 0, path: "/", secure: true });
  return response;
}
