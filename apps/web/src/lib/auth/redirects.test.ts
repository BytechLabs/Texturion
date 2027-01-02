import { describe, expect, it } from "vitest";

import {
  decideAuthRedirect,
  hasSupabaseSessionCookie,
  isAuthPage,
  isProtectedPath,
  isTransientAuthBlip,
  safeNextPath,
} from "./redirects";

describe("middleware redirect logic (SPEC §10, G12)", () => {
  it("sends signed-out users on app routes to /login with a next target", () => {
    expect(decideAuthRedirect("/inbox/abc-123", false)).toEqual({
      pathname: "/login",
      search: `?next=${encodeURIComponent("/inbox/abc-123")}`,
    });
    expect(decideAuthRedirect("/settings/billing", false)).toEqual({
      pathname: "/login",
      search: `?next=${encodeURIComponent("/settings/billing")}`,
    });
    expect(decideAuthRedirect("/onboarding", false)).toEqual({
      pathname: "/login",
      search: `?next=${encodeURIComponent("/onboarding")}`,
    });
  });

  it("keeps the filters of the list a link opens", () => {
    expect(decideAuthRedirect("/tasks", false, "?unassigned=1")?.search).toBe(`?next=${encodeURIComponent("/tasks?unassigned=1")}`);
    expect(decideAuthRedirect("/for-you", false, "?panel=response_time")?.search).toBe(
      `?next=${encodeURIComponent("/for-you?panel=response_time")}`,
    );
  });

  it("omits the redundant next param for the default landing (/for-you)", () => {
    expect(decideAuthRedirect("/for-you", false)).toEqual({
      pathname: "/login",
      search: "",
    });
  });

  it("bounces signed-in users off the auth pages to /for-you", () => {
    for (const path of ["/login", "/signup", "/reset-password"]) {
      expect(decideAuthRedirect(path, true)).toEqual({
        pathname: "/for-you",
        search: "",
      });
    }
  });

  it("lets signed-in users through to app routes", () => {
    expect(decideAuthRedirect("/inbox", true)).toBeNull();
    expect(decideAuthRedirect("/contacts/42", true)).toBeNull();
    expect(decideAuthRedirect("/onboarding/plan", true)).toBeNull();
  });

  it("guards the new nav routes (/for-you, /tasks) like the rest of the app", () => {
    // Zero dead links (PORTAL-UX §2): unauthenticated visits redirect to login
    // instead of 404ing; authenticated visits render in-shell. /for-you is the
    // default landing, so it omits the redundant next param.
    expect(decideAuthRedirect("/for-you", false)).toEqual({
      pathname: "/login",
      search: "",
    });
    expect(decideAuthRedirect("/tasks", false)).toEqual({
      pathname: "/login",
      search: `?next=${encodeURIComponent("/tasks")}`,
    });
    expect(decideAuthRedirect("/for-you", true)).toBeNull();
    expect(decideAuthRedirect("/tasks", true)).toBeNull();
    expect(isProtectedPath("/for-you")).toBe(true);
    expect(isProtectedPath("/lou")).toBe(true);
    expect(isProtectedPath("/tasks")).toBe(true);
  });

  it("lets signed-out users reach public and dual-state pages", () => {
    expect(decideAuthRedirect("/", false)).toBeNull();
    expect(decideAuthRedirect("/login", false)).toBeNull();
    expect(decideAuthRedirect("/update-password", false)).toBeNull();
    expect(decideAuthRedirect("/invite/abc", false)).toBeNull();
  });

  it("leaves the page where an app is let in to send its own visitor to sign in", () => {
    // What it is asked rides after the # of its address, and a redirect made here would drop that.
    expect(isProtectedPath("/connect")).toBe(false);
    expect(decideAuthRedirect("/connect", false)).toBeNull();
    expect(decideAuthRedirect("/connect", true)).toBeNull();
    expect(safeNextPath("/connect")).toBe("/connect");
  });

  it("never bounces the recovery/invite pages for signed-in users either", () => {
    expect(decideAuthRedirect("/update-password", true)).toBeNull();
    expect(decideAuthRedirect("/invite/abc", true)).toBeNull();
  });

  it("prefix matching is segment-safe", () => {
    expect(isProtectedPath("/inboxes")).toBe(false);
    expect(isProtectedPath("/inbox")).toBe(true);
    expect(isProtectedPath("/inbox/new")).toBe(true);
    expect(isAuthPage("/login-help")).toBe(false);
    expect(isAuthPage("/login")).toBe(true);
  });

  it("safeNextPath only honors same-origin absolute paths", () => {
    expect(safeNextPath("/inbox/abc")).toBe("/inbox/abc");
    expect(safeNextPath("/settings/billing")).toBe("/settings/billing");
    expect(safeNextPath("/inbox/abc-123")).toBe("/inbox/abc-123");
    expect(safeNextPath("https://evil.example")).toBe("/for-you");
    expect(safeNextPath("//evil.example")).toBe("/for-you");
    expect(safeNextPath("/.//evil.example")).toBe("/for-you");
    expect(safeNextPath("/inbox/../settings")).toBe("/settings");
    expect(safeNextPath(null)).toBe("/for-you");
    expect(safeNextPath("")).toBe("/for-you");
  });

  it("hasSupabaseSessionCookie detects the (possibly chunked) auth-token cookie", () => {
    expect(hasSupabaseSessionCookie(["sb-abcdef-auth-token"])).toBe(true);
    expect(
      hasSupabaseSessionCookie(["sb-abcdef-auth-token.0", "sb-abcdef-auth-token.1"]),
    ).toBe(true);
    expect(hasSupabaseSessionCookie(["other", "theme"])).toBe(false);
    expect(hasSupabaseSessionCookie([])).toBe(false);
  });

  it("hasSupabaseSessionCookie ignores the PKCE code-verifier cookie an abandoned OAuth start leaves", () => {
    expect(hasSupabaseSessionCookie(["sb-abcdef-auth-token-code-verifier"])).toBe(false);
    expect(
      hasSupabaseSessionCookie(["sb-abcdef-auth-token-code-verifier", "theme"]),
    ).toBe(false);
    expect(
      hasSupabaseSessionCookie(["sb-abcdef-auth-token-code-verifier", "sb-abcdef-auth-token.0"]),
    ).toBe(true);
  });

  describe("isTransientAuthBlip (the intermittent full-reload flash fix)", () => {
    const loginBounce = decideAuthRedirect("/inbox", false); // → /login

    it("suppresses a /login bounce when getUser blipped but a session cookie is present", () => {
      // Authed nav where getClaims() transiently failed: DO NOT hard-reload them.
      expect(isTransientAuthBlip(loginBounce, true, true)).toBe(true);
    });

    it("still redirects a genuinely signed-out request (no session cookie)", () => {
      expect(isTransientAuthBlip(loginBounce, true, false)).toBe(false);
      // getUser succeeded and returned no user → a real sign-out, not a blip.
      expect(isTransientAuthBlip(loginBounce, false, true)).toBe(false);
    });

    it("never suppresses a non-/login redirect (e.g. authed user off an auth page)", () => {
      const authPageBounce = decideAuthRedirect("/login", true); // → /for-you
      expect(isTransientAuthBlip(authPageBounce, true, true)).toBe(false);
      expect(isTransientAuthBlip(null, true, true)).toBe(false);
    });
  });

  it("safeNextPath rejects backslash/control-char open-redirect bypasses", () => {
    // The URL parser folds `\` -> `/`, so `/\evil` would resolve to `//evil`
    // (protocol-relative → off-site) when the callback does new URL(next, origin).
    expect(safeNextPath(String.raw`/\evil.example`)).toBe("/for-you");
    expect(safeNextPath(String.raw`/\/evil.example`)).toBe("/for-you");
    expect(safeNextPath("/\tevil.example")).toBe("/for-you");
    expect(safeNextPath("/\nevil.example")).toBe("/for-you");
    expect(safeNextPath("/ evil.example")).toBe("/for-you");
  });
});
