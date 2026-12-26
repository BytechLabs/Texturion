/** @vitest-environment happy-dom */
import { beforeEach, expect, it, vi } from "vitest";

const { auth, removeAllChannels, replace, revoke } = vi.hoisted(() => ({
  auth: { signOut: vi.fn() },
  removeAllChannels: vi.fn(),
  replace: vi.fn(),
  revoke: vi.fn(),
}));

vi.mock("@/lib/supabase/browser", () => ({
  getSupabaseBrowser: () => ({ auth, removeAllChannels }),
}));
vi.mock("@/lib/api/client", () => ({ apiFetch: revoke }));
vi.mock("../push/release", () => ({ releasePushOnThisDevice: async () => {} }));

const DRAFT = "loonext:composer-draft:user-1:c-1";

async function load() {
  const drafts = await import("@/lib/messaging/composer-drafts");
  drafts.openComposerDraftsFor("user-1");
  localStorage.setItem(DRAFT, "half a thought");
  return import("./end-session");
}

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  auth.signOut.mockReset().mockResolvedValue({ error: null });
  removeAllChannels.mockReset().mockResolvedValue([]);
  replace.mockReset();
  revoke.mockReset().mockResolvedValue({ sessions: 1 });
  vi.spyOn(window.location, "replace").mockImplementation(replace);
  window.history.replaceState(null, "", "/inbox/c-1?tab=notes");
});

it("leaves an ended session for the sign-in page, saying why and where to return", async () => {
  const { leaveEndedSession } = await load();
  await Promise.all([leaveEndedSession(), leaveEndedSession()]);

  expect(removeAllChannels).toHaveBeenCalledOnce();
  expect(auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  expect(localStorage.getItem(DRAFT)).toBeNull();
  expect(replace).toHaveBeenCalledExactlyOnceWith(
    `/login?reason=signed-out&next=${encodeURIComponent("/inbox/c-1?tab=notes")}`,
  );
});

it("still leaves, without the session cookie, when signing out fails", async () => {
  // oxlint-disable-next-line unicorn/no-document-cookie -- The code under test reads the same jar.
  document.cookie = "sb-test-auth-token.0=value; Path=/; Secure";
  auth.signOut.mockRejectedValue(new Error("offline"));
  const { leaveEndedSession } = await load();
  await leaveEndedSession();

  expect(document.cookie).not.toContain("=value");
  expect(replace).toHaveBeenCalledOnce();
});

it("does not treat this browser's own sign-out as ended elsewhere", async () => {
  const { endSessionOnThisDevice, leaveEndedSession } = await load();
  revoke.mockImplementation(async () => {
    await leaveEndedSession();
    return { sessions: 1 };
  });
  await expect(endSessionOnThisDevice(null)).resolves.toEqual({ error: null });

  expect(replace).not.toHaveBeenCalled();
  expect(localStorage.getItem(DRAFT)).toBeNull();
});

it("keeps drafts when the person is still signed in after a failed sign-out", async () => {
  auth.signOut.mockResolvedValue({ error: new Error("offline") });
  const { endSessionOnThisDevice } = await load();
  await endSessionOnThisDevice(null);
  expect(localStorage.getItem(DRAFT)).toBe("half a thought");
});
