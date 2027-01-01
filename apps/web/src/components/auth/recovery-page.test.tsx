// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/error";

import { RecoveryPage } from "./recovery-page";
import type { RecoveryLink } from "./recovery-page";

const world = vi.hoisted(() => ({
  session: "ready" as "pending" | "ready" | "signed-out",
  apiFetch: vi.fn(),
  push: vi.fn(),
}));
vi.mock("@/lib/auth/use-session-ready", () => ({ useSession: () => ({ state: world.session, userId: null }) }));
vi.mock("@/lib/api/client", () => ({ apiFetch: world.apiFetch }));
vi.mock("@/lib/auth/end-session", () => ({ endSessionOnThisDevice: vi.fn(async () => undefined) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: world.push }) }));
vi.mock("./mfa-challenge", () => ({
  MfaChallenge: ({ onVerified }: { onVerified: () => void }) => <button type="button" onClick={onVerified}>Code entered</button>,
}));

const link: RecoveryLink = {
  kind: "object", email: "dana@example.com", company_name: "Harbour Plumbing", person: "Dana Reyes",
  used: false, objected: false, given_back: false, locked: false, second_step: false,
};
const colleague: RecoveryLink = { ...link, kind: "colleague" };

beforeEach(() => {
  world.session = "ready";
  world.apiFetch.mockReset();
  world.push.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function answer(body: object | null, status = 200) {
  const request = vi.fn(async (_url: string, _init?: RequestInit) => Response.json(body, { status }));
  vi.stubGlobal("fetch", request);
  return request;
}
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const heading = () => screen.getByRole("heading").textContent;

it("objects with one press, and not by being opened", async () => {
  const request = answer({ ...link, objected: true });
  render(<RecoveryPage token="abc" link={link} />);
  expect(heading()).toBe("Stop us from giving back Harbour Plumbing?");
  expect(request).not.toHaveBeenCalled();
  press("Stop it");
  expect(request).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/\/recovery\/abc$/), { method: "POST" });
  await screen.findByRole("heading", { name: "You stopped it" });
  expect(document.activeElement?.tagName).toBe("H1");
  expect(screen.queryByRole("button")).toBeNull();
});

it("says that it locks the workspace once it was given back", () => {
  render(<RecoveryPage token="abc" link={{ ...link, given_back: true }} />);
  expect(heading()).toBe("Lock Harbour Plumbing again?");
  expect(screen.getByRole("button", { name: "Lock it again" })).toBeDefined();
  cleanup();
  render(<RecoveryPage token="abc" link={{ ...link, objected: true, locked: true }} />);
  expect(heading()).toBe("Harbour Plumbing is locked");
});

it("takes the address, then the code of the old app, and a wrong one can be typed again", async () => {
  answer({ ...link, kind: "email", used: true, second_step: true });
  render(<RecoveryPage token="abc" link={{ ...link, kind: "email" }} />);
  expect(heading()).toBe("Is dana@example.com your address?");
  press("Yes, it's mine");
  const code = await screen.findByRole("textbox");

  answer({}, 409);
  fireEvent.change(code, { target: { value: "111111" } });
  expect((await screen.findByRole("alert")).textContent).toBe("That code is wrong. Try the next one.");

  const request = answer({ ok: true });
  fireEvent.change(code, { target: { value: "123456" } });
  await screen.findByRole("heading", { name: "We know that dana@example.com is yours" });
  expect(request.mock.calls[0][0]).toMatch(/\/recovery\/abc\/code$/);
  expect(request.mock.calls[0][1]?.body).toBe('{"code":"123456"}');
});

it("lets a signed-out colleague say no, and sends them to sign in for a yes", async () => {
  world.session = "signed-out";
  answer({ ...colleague, objected: true });
  render(<RecoveryPage token="abc" link={colleague} />);
  expect(heading()).toBe("Was it Dana Reyes who wrote to us?");
  expect(screen.getByRole("link", { name: "Sign in to say yes" }).getAttribute("href")).toBe("/login?next=%2Frecovery%2Fabc");
  press("No, it wasn't");
  await screen.findByRole("heading", { name: "You stopped it" });
});

it("asks a colleague for their second step and then carries the yes through", async () => {
  world.apiFetch.mockRejectedValueOnce(new ApiError("mfa_challenge_required", "Enter the code", 403)).mockResolvedValueOnce({ ok: true });
  render(<RecoveryPage token="abc" link={colleague} />);
  press("Yes, it was them");
  fireEvent.click(await screen.findByRole("button", { name: "Code entered" }));
  await screen.findByRole("heading", { name: "You said it was Dana Reyes" });
  expect(world.apiFetch).toHaveBeenLastCalledWith("/v1/recovery/vouch", { method: "POST", body: { token: "abc" } });
});

it("shows a colleague their answer again, and lets them take a yes back", async () => {
  const request = answer({ ...colleague, used: true, objected: true });
  render(<RecoveryPage token="abc" link={{ ...colleague, used: true }} />);
  expect(heading()).toBe("You said it was Dana Reyes");
  press("That was a mistake");
  await screen.findByRole("heading", { name: "You stopped it" });
  expect(request).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/\/recovery\/abc$/), { method: "POST" });
});

it("goes on without the code when they don't have the app any more", () => {
  render(<RecoveryPage token="abc" link={{ ...link, kind: "email", used: true, second_step: true }} />);
  press("I don't have it any more");
  expect(heading()).toBe("We know that dana@example.com is yours");
});

it("offers another account when the link was written to somebody else", async () => {
  world.apiFetch.mockRejectedValueOnce(new ApiError("forbidden", "This link belongs to somebody else.", 403));
  render(<RecoveryPage token="abc" link={colleague} />);
  press("Yes, it was them");
  expect((await screen.findByRole("alert")).textContent).toBe("This link belongs to somebody else.");
  press("Use a different account");
  await vi.waitFor(() => { expect(world.push).toHaveBeenCalledWith("/login?next=%2Frecovery%2Fabc"); });
});

it("tells an old link from a server that didn't answer, and can be pressed again", async () => {
  render(<RecoveryPage token="abc" link={null} />);
  expect(heading()).toBe("This link doesn't work any more");
  cleanup();
  render(<RecoveryPage token="abc" link="down" />);
  expect(heading()).toBe("This page didn't load");
  cleanup();
  answer(null, 500);
  render(<RecoveryPage token="abc" link={link} />);
  press("Stop it");
  expect((await screen.findByRole("alert")).textContent).toBe("That didn't finish. Try again.");
});
