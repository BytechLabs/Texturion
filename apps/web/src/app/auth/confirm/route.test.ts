import { AuthRetryableFetchError } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { HELD_SIGN_IN_COOKIE } from "@/lib/auth/email-link";

import { GET, POST } from "./route";

const { verifyOtp, getClaims, setSession, refreshSession, verifyUnstored } = vi.hoisted(() => ({
  verifyOtp: vi.fn(),
  getClaims: vi.fn(),
  setSession: vi.fn(),
  refreshSession: vi.fn(),
  verifyUnstored: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServer: async () => ({ auth: { verifyOtp, getClaims, setSession, refreshSession } }),
  getSupabaseWithoutCookies: () => ({ auth: { verifyOtp: verifyUnstored } }),
}));

const ORIGIN = "https://app.loonext.test";
const INVITE_PATH = "/invite/25e4f67a-8a48-4e7f-a549-f0547ee4989e";

function confirm(type: string, next: string, cookie?: string) {
  const query = new URLSearchParams({ type, next, token_hash: "test-token-hash" });
  return GET(new NextRequest(`${ORIGIN}/auth/confirm?${query}`, {
    headers: cookie ? { cookie } : {},
  }));
}

beforeEach(() => {
  getClaims.mockReset().mockResolvedValue({ data: null, error: null });
  verifyOtp.mockReset().mockResolvedValue({ data: { session: { user: {} } }, error: null });
  setSession.mockReset().mockResolvedValue({ error: null });
  refreshSession.mockReset().mockResolvedValue({ data: { session: {} }, error: null });
  verifyUnstored.mockReset();
});

describe("email link confirmation", () => {
  it("confirms a signup without a browser PKCE verifier and preserves the plan", async () => {
    const next = "/onboarding?plan=pro&modules=regions_ca";
    const result = await confirm("signup", `${ORIGIN}${next}`);
    expect(result.headers.get("location")).toBe(`${ORIGIN}${next}`);
    expect(result.headers.get("cache-control")).toBe("no-store");
    expect(result.headers.get("referrer-policy")).toBe("no-referrer");
    expect(verifyOtp).toHaveBeenCalledExactlyOnceWith({
      token_hash: "test-token-hash",
      type: "signup",
    });
  });

  it("asks for a password first when two people had signed up with the address", async () => {
    verifyOtp.mockResolvedValue({ data: { session: { user: { has_password: false } } }, error: null });
    const result = await confirm("signup", `${ORIGIN}/onboarding?plan=pro`);
    expect(result.headers.get("location")).toBe(`${ORIGIN}/update-password?next=%2Fonboarding%3Fplan%3Dpro`);
  });

  it("confirms an invite and redirects to its acceptance page", async () => {
    const result = await confirm("invite", INVITE_PATH);
    expect(result.headers.get("location")).toBe(`${ORIGIN}${INVITE_PATH}?setup=password`);
    expect(verifyOtp).toHaveBeenCalledExactlyOnceWith({
      token_hash: "test-token-hash",
      type: "invite",
    });
  });

  it("opens the invitation itself after its link expired", async () => {
    verifyOtp.mockResolvedValue({ data: { session: null }, error: {} });
    const result = await confirm("invite", INVITE_PATH);
    expect(result.headers.get("location")).toBe(`${ORIGIN}${INVITE_PATH}?link=expired`);
  });

  it("ignores an external signup destination", async () => {
    const result = await confirm("signup", "https://elsewhere.test/onboarding");
    expect(result.headers.get("location")).toBe(`${ORIGIN}/onboarding`);
  });

  it("does not consume invite tokens with an unrelated destination", async () => {
    const result = await confirm("invite", `//elsewhere.test${INVITE_PATH}`);
    expect(result.headers.get("location")).toBe(`${ORIGIN}/login?error=verification`);
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it("opens the new-password page from a password email", async () => {
    const result = await confirm("recovery", "");
    expect(result.headers.get("location")).toBe(`${ORIGIN}/update-password`);
    verifyOtp.mockResolvedValue({ data: { session: null }, error: {} });
    const expired = await confirm("recovery", "");
    expect(expired.headers.get("location")).toBe(`${ORIGIN}/update-password?link=expired`);
  });

  describe("while somebody is signed in", () => {
    const SESSION = "sb-test-auth-token=value";
    const linkSession = (id: string) => ({
      refresh_token: "held-refresh",
      user: { id, email: "ben@example.com" },
    });

    beforeEach(() => {
      getClaims.mockResolvedValue({ data: { claims: { sub: "user-1" } }, error: null });
    });

    it("carries straight on when the link is their own", async () => {
      const session = linkSession("user-1");
      verifyUnstored.mockResolvedValue({ data: { session }, error: null });
      const result = await confirm("invite", INVITE_PATH, SESSION);
      expect(result.headers.get("location")).toBe(`${ORIGIN}${INVITE_PATH}?setup=password`);
      expect(setSession).toHaveBeenCalledExactlyOnceWith(session);
      expect(result.cookies.get(HELD_SIGN_IN_COOKIE)).toBeUndefined();
    });

    it("asks nothing about a link that was already used", async () => {
      verifyUnstored.mockResolvedValue({ data: { session: null }, error: {} });
      const result = await confirm("signup", "/onboarding", SESSION);
      expect(new URL(result.headers.get("location")!).pathname).toBe("/login");
    });

    it.each([
      ["signup", "/onboarding", "/onboarding"],
      ["invite", INVITE_PATH, `${INVITE_PATH}?setup=password`],
      ["recovery", "", "/update-password"],
    ])("asks before a %s link replaces them with another account", async (type, next, held) => {
      verifyUnstored.mockResolvedValue({ data: { session: linkSession("user-2") }, error: null });
      const result = await confirm(type, next, SESSION);
      expect(result.headers.get("location")).toBe(`${ORIGIN}/auth/switch-account`);
      expect(verifyOtp).not.toHaveBeenCalled();
      expect(setSession).not.toHaveBeenCalled();
      const cookie = result.cookies.get(HELD_SIGN_IN_COOKIE);
      expect(cookie).toMatchObject({ httpOnly: true, secure: true, path: "/", sameSite: "lax" });
      expect(JSON.parse(cookie!.value)).toEqual({
        refreshToken: "held-refresh",
        email: "ben@example.com",
        next: held,
      });
    });

    it("asks when it cannot tell who is signed in", async () => {
      verifyUnstored.mockResolvedValue({ data: { session: linkSession("user-1") }, error: null });
      getClaims.mockRejectedValue(new Error("offline"));
      expect((await confirm("signup", "/onboarding", SESSION)).headers.get("location"))
        .toBe(`${ORIGIN}/auth/switch-account`);
      getClaims.mockResolvedValue({ data: null, error: new AuthRetryableFetchError("offline", 503) });
      expect((await confirm("signup", "/onboarding", SESSION)).headers.get("location"))
        .toBe(`${ORIGIN}/auth/switch-account`);
    });

    it("does not ask over a leftover cookie whose session has ended", async () => {
      getClaims.mockResolvedValue({ data: null, error: null });
      await confirm("signup", "/onboarding", SESSION);
      expect(verifyOtp).toHaveBeenCalledOnce();
    });
  });
});

describe("switching to the link's account", () => {
  const HELD = JSON.stringify({ refreshToken: "held-refresh", email: "ben@example.com", next: "/onboarding" });

  function agree(headers: Record<string, string> = {}, held: string | null = HELD) {
    const request = new NextRequest(`${ORIGIN}/auth/confirm`, { method: "POST", headers });
    if (held) request.cookies.set(HELD_SIGN_IN_COOKIE, held);
    return POST(request);
  }

  it("signs the link's owner in and forgets the held session", async () => {
    const result = await agree({ "sec-fetch-site": "same-origin" });
    await expect(result.json()).resolves.toEqual({ next: "/onboarding" });
    expect(refreshSession).toHaveBeenCalledExactlyOnceWith({ refresh_token: "held-refresh" });
    expect(result.cookies.get(HELD_SIGN_IN_COOKIE)?.value).toBe("");
  });

  it("keeps the held session through an outage, so trying again works", async () => {
    refreshSession.mockResolvedValue({
      data: { session: null },
      error: new AuthRetryableFetchError("offline", 503),
    });
    const result = await agree();
    expect(result.status).toBe(503);
    expect(result.cookies.get(HELD_SIGN_IN_COOKIE)).toBeUndefined();
  });

  it.each([null, "not json", "{}"])("sends %s to the log-in page", async (held) => {
    const result = await agree({}, held);
    await expect(result.json()).resolves.toEqual({ next: "/login?error=verification" });
    expect(refreshSession).not.toHaveBeenCalled();
  });

  it("answers only this site", async () => {
    expect((await agree({ "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect(refreshSession).not.toHaveBeenCalled();
  });
});
