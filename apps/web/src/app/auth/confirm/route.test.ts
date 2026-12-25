import { AuthRetryableFetchError } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "./route";

const { verifyOtp, getClaims } = vi.hoisted(() => ({ verifyOtp: vi.fn(), getClaims: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServer: async () => ({ auth: { verifyOtp, getClaims } }),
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
  verifyOtp.mockReset().mockResolvedValue({ data: { session: {} }, error: null });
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

  it("confirms an invite and redirects to its acceptance page", async () => {
    const result = await confirm("invite", INVITE_PATH);
    expect(result.headers.get("location")).toBe(`${ORIGIN}${INVITE_PATH}?setup=password`);
    expect(verifyOtp).toHaveBeenCalledExactlyOnceWith({
      token_hash: "test-token-hash",
      type: "invite",
    });
  });

  it("retains the acceptance destination after an expired invite", async () => {
    verifyOtp.mockResolvedValue({ data: { session: null }, error: {} });
    const result = await confirm("invite", INVITE_PATH);
    const redirect = new URL(result.headers.get("location")!);
    expect(redirect.pathname).toBe("/login");
    expect(Object.fromEntries(redirect.searchParams)).toEqual({
      error: "verification",
      next: INVITE_PATH,
    });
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

  describe("while somebody is signed in", () => {
    const SESSION = "sb-test-auth-token=value";

    it.each(["signup", "invite"])("asks before opening a %s link, and leaves it unspent", async (type) => {
      getClaims.mockResolvedValue({ data: { claims: { sub: "user-1" } }, error: null });
      const next = type === "invite" ? INVITE_PATH : "/onboarding";
      const result = await confirm(type, next, SESSION);
      const redirect = new URL(result.headers.get("location")!);
      expect(redirect.origin + redirect.pathname).toBe(`${ORIGIN}/auth/switch-account`);
      expect(Object.fromEntries(redirect.searchParams)).toEqual({
        type,
        next,
        token_hash: "test-token-hash",
      });
      expect(verifyOtp).not.toHaveBeenCalled();
    });

    it("asks when it cannot tell", async () => {
      getClaims.mockRejectedValue(new Error("offline"));
      await confirm("signup", "/onboarding", SESSION);
      getClaims.mockResolvedValue({ data: null, error: new AuthRetryableFetchError("offline", 503) });
      await confirm("signup", "/onboarding", SESSION);
      expect(verifyOtp).not.toHaveBeenCalled();
    });

    it("does not ask over a leftover cookie whose session has ended", async () => {
      await confirm("signup", "/onboarding", SESSION);
      expect(verifyOtp).toHaveBeenCalledOnce();
    });
  });
});
