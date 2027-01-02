/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render as mount, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { MfaState } from "@/lib/api/mfa";
import { TwoFactorRow } from "./two-factor-row";

/**
 * #314 — the two-factor row. The real risk is lockout, not friction, so somebody
 * with no recovery codes left is told to fix it rather than shown a statistic.
 */

let state: MfaState = {
  factors: [],
  enrolled: false,
  recovery_codes_remaining: 0,
  aal: "aal1",
};

const phones = vi.hoisted(() => ({ canAsk: true }));

vi.mock(import("@loonext/shared"), async (original) => ({
  ...(await original()),
  offersPasskeys: () => phones.canAsk,
}));
const { turnOff, prove, mfa, askForPasskey, issue } = vi.hoisted(() => ({
  turnOff: vi.fn<() => Promise<void>>(),
  prove: vi.fn(),
  mfa: { listFactors: vi.fn(), enroll: vi.fn(), unenroll: vi.fn() },
  askForPasskey: vi.fn(),
  issue: vi.fn(),
}));

vi.mock("@/lib/api/mfa", () => ({
  useMfa: () => ({ isPending: false, data: state, refetch: () => Promise.resolve({ isSuccess: true, data: state }) }),
  useProveBeforeChange: () => prove,
  useTurnOffTwoFactor: () => ({ mutateAsync: turnOff }),
  useIssueRecoveryCodes: () => ({ isPending: false, mutateAsync: issue }),
}));

vi.mock("@/lib/supabase/browser", () => ({
  getSupabaseBrowser: () => ({ auth: { mfa } }),
}));
vi.mock(import("@/lib/supabase/second-factor"), async (original) => ({ ...(await original()), askForPasskey }));


/** The row on the page, which an open dialog hides from a screen reader. */
const row = () =>
  screen.getByRole("button", { name: /^Two-factor authentication/, hidden: true });

/** The words in the dialog the row opens. */
function render() {
  mount(<TwoFactorRow />);
  fireEvent.click(row());
  return screen.getByRole("dialog").textContent;
}

afterEach(cleanup);

describe("the two-factor row", () => {
  it("is one row that says whether it is on, until it's pressed", () => {
    state = { ...state, enrolled: false };
    mount(<TwoFactorRow />);
    expect(row().textContent).toBe("Two-factor authenticationOff");
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("asks before turning off, in place of the first dialog", () => {
    state = {
      factors: [{ id: "f1", type: "totp", name: null, created_at: null }],
      enrolled: true,
      recovery_codes_remaining: 7,
      aal: "aal2",
    };
    render();
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(
      screen.getByRole("dialog", { name: "Turn off two-factor authentication?" }),
    ).toBeInstanceOf(Element);
  });

  it("shows the ways to set it up at once where that is the only task", () => {
    state = { ...state, enrolled: false, factors: [] };
    mount(<TwoFactorRow isOnlyTask />);
    expect(screen.getByRole("button", { name: "Use an authenticator app" })).toBeInstanceOf(Element);
  });

  it("says what it protects against before asking somebody to start", () => {
    state = { ...state, enrolled: false };
    const html = render();
    expect(html).toContain("a stolen password isn't enough");
    expect(html).toContain("Use an authenticator app");
  });

  it("shows how many recovery codes are left once enrolled", () => {
    state = {
      factors: [{ id: "f1", type: "totp", name: null, created_at: null }],
      enrolled: true,
      recovery_codes_remaining: 7,
      aal: "aal2",
    };
    const html = render();
    expect(html).toContain("Authenticator app is on");
    expect(html).toContain("7 recovery");
  });

  it("treats zero recovery codes as something to fix, not a number to read", () => {
    state = {
      factors: [{ id: "f1", type: "totp", name: null, created_at: null }],
      enrolled: true,
      recovery_codes_remaining: 0,
      aal: "aal2",
    };
    // Nought left is a lockout waiting for a lost phone, so the row itself says it.
    expect(render()).toContain("No recovery codes left");
    expect(row().textContent).toContain("No recovery codes left");
  });

  it("offers a way to re-issue codes without turning the factor off", () => {
    state = {
      factors: [{ id: "f1", type: "totp", name: null, created_at: null }],
      enrolled: true,
      recovery_codes_remaining: 2,
      aal: "aal2",
    };
    const html = render();
    expect(html).toContain("New recovery codes");
    expect(html).toContain("Turn off");
  });
});

/**
 * #473 — the passkey half. The test browser has no passkeys until a test gives it some, which is
 * itself the first assertion: a browser that can't do it must not be offered one, and Safari
 * on an old iPad in a work van is a real device.
 */
describe("passkeys (#473)", () => {
  function withWebAuthn<T>(body: () => T): T {
    // Only what the card tests for.
    vi.stubGlobal("PublicKeyCredential", vi.fn());
    try {
      return body();
    } finally {
      vi.unstubAllGlobals();
    }
  }

  it("offers no passkey button where the browser cannot do it", () => {
    state = { factors: [], enrolled: false, recovery_codes_remaining: 0, aal: "aal1" };
    const html = render();
    expect(html).not.toContain("passkey");
    expect(html).toContain("Use an authenticator app");
  });

  it("offers none while a phone app couldn't ask for it", () => {
    state = { factors: [], enrolled: false, recovery_codes_remaining: 0, aal: "aal1" };
    phones.canAsk = false;
    const html = withWebAuthn(render);
    phones.canAsk = true;
    expect(html).not.toContain("passkey");
  });

  it("leads with the passkey where the browser can, and still offers the app", () => {
    state = { factors: [], enrolled: false, recovery_codes_remaining: 0, aal: "aal1" };
    withWebAuthn(render);
    const rows = within(screen.getByRole("dialog")).getAllByRole("button", { name: /^Use/ });
    expect(rows.map((option) => option.textContent)).toEqual([
      "Use a passkeyA passkey uses your face, fingerprint or screen lock.",
      "Use an authenticator app",
    ]);
  });

  it("asks for proof first, and leaves nothing behind when the window is closed", async () => {
    state = { ...state, enrolled: false, factors: [] };
    mfa.listFactors
      .mockResolvedValueOnce({ data: { all: [] }, error: null })
      .mockResolvedValueOnce({ data: { all: [{ id: "new", status: "unverified" }] }, error: null });
    mfa.enroll.mockResolvedValue({ data: { id: "new" }, error: null });
    mfa.unenroll.mockResolvedValue({ error: null });
    askForPasskey.mockResolvedValue(false);
    withWebAuthn(() => {
      mount(<TwoFactorRow isOnlyTask />);
      fireEvent.click(screen.getByRole("button", { name: "Use a passkey" }));
    });
    await waitFor(() => expect(mfa.unenroll).toHaveBeenCalledWith({ factorId: "new" }));
    expect(prove.mock.invocationCallOrder[0]).toBeLessThan(mfa.enroll.mock.invocationCallOrder[0]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    { left: 4, issued: 0 },
    { left: 0, issued: 1 },
  ])("keeps the recovery codes somebody has when a passkey is added: $left left", async ({ left, issued }) => {
    state = {
      factors: [{ id: "f1", type: "totp", name: null, created_at: null }],
      enrolled: true,
      recovery_codes_remaining: left,
      aal: "aal2",
    };
    issue.mockReset().mockResolvedValue({ codes: ["AAAAA-BBBBB"] });
    mfa.listFactors.mockResolvedValue({ data: { all: [] }, error: null });
    mfa.enroll.mockResolvedValue({ data: { id: "new" }, error: null });
    askForPasskey.mockResolvedValue(true);
    withWebAuthn(() => {
      render();
      fireEvent.click(screen.getByRole("button", { name: "Add a passkey" }));
    });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Add a passkey" })).toBeNull());
    expect(issue).toHaveBeenCalledTimes(issued);
    expect(screen.queryAllByText("AAAAA-BBBBB")).toHaveLength(issued);
  });

  it("names a passkey as what is on, rather than saying authenticator app", () => {
    // The acceptance criterion that `GET /v1/mfa` distinguishes the types, read
    // by the person it is about. Saying "Authenticator app is on" to somebody who
    // enrolled a passkey is a wrong answer to "what happens if I lose this
    // phone".
    state = {
      factors: [{ id: "f1", type: "webauthn", name: "Passkey", created_at: null }],
      enrolled: true,
      recovery_codes_remaining: 8,
      aal: "aal2",
    };
    const html = render();
    expect(html).toContain("Passkey is on");
    expect(html).not.toContain("Authenticator app is on");
  });

  it("names both when both are enrolled", () => {
    state = {
      factors: [
        { id: "f1", type: "webauthn", name: "Passkey", created_at: null },
        { id: "f2", type: "totp", name: null, created_at: null },
      ],
      enrolled: true,
      recovery_codes_remaining: 8,
      aal: "aal2",
    };
    expect(render()).toContain("Passkey and authenticator app are on");
  });

  /*
   * #473 — the state above had NO ROUTE TO IT until 2026-08-16, and the test
   * that asserted its copy passed the whole time.
   *
   * `enrolled` is `factors.length > 0`, and the enrolment controls lived in
   * the other branch of that ternary. So one factor hid the way to the second:
   * a member with an authenticator app could never add a passkey, and a member
   * with a passkey could never add the app. The issue's second acceptance
   * criterion asks for exactly that pairing.
   *
   * A label test could not catch it, because the label was fine — it was the
   * PATH that was missing. These assert the path.
   */
  it("offers the passkey to somebody who only has an authenticator app", () => {
    state = {
      factors: [{ id: "f1", type: "totp", name: null, created_at: null }],
      enrolled: true,
      recovery_codes_remaining: 8,
      aal: "aal2",
    };
    // Through the WebAuthn stub: the passkey option is feature-gated on the
    // browser being able to do it, so without this the card is right to hide
    // it and the test would be asserting the wrong absence.
    const html = withWebAuthn(() => render());
    expect(html).toContain("Add a passkey");
    // And not the one they already hold — an option that does not apply is
    // absent rather than disabled.
    expect(html).not.toContain("Add an authenticator app");
  });

  it("offers the authenticator app to somebody who only has a passkey", () => {
    state = {
      factors: [{ id: "f1", type: "webauthn", name: "Passkey", created_at: null }],
      enrolled: true,
      recovery_codes_remaining: 8,
      aal: "aal2",
    };
    const html = withWebAuthn(() => render());
    expect(html).toContain("Add an authenticator app");
    expect(html).not.toContain("Add a passkey");
  });

  it("offers neither once both are held", () => {
    state = {
      factors: [
        { id: "f1", type: "webauthn", name: "Passkey", created_at: null },
        { id: "f2", type: "totp", name: null, created_at: null },
      ],
      enrolled: true,
      recovery_codes_remaining: 8,
      aal: "aal2",
    };
    const html = withWebAuthn(() => render());
    expect(html).not.toContain("Add a passkey");
    expect(html).not.toContain("Add an authenticator app");
  });

  it("falls back to a true sentence for a factor type it does not name", () => {
    // `phone` is a factor type the platform supports and this card has no copy
    // for. Better to say the true general thing than to guess wrong about which
    // device holds the key.
    state = {
      factors: [{ id: "f1", type: "phone", name: null, created_at: null }],
      enrolled: true,
      recovery_codes_remaining: 3,
      aal: "aal2",
    };
    const html = render();
    expect(html).toContain("Two-factor authentication is on");
    expect(html).not.toContain("Passkey is on");
  });

  it("asks the server to turn everything off, and stays open when it refuses", async () => {
    state = {
      factors: [{ id: "f1", type: "webauthn", name: "Passkey", created_at: null }],
      enrolled: true,
      recovery_codes_remaining: 3,
      aal: "aal2",
    };
    turnOff.mockRejectedValueOnce(new Error("The code wasn't entered.")).mockResolvedValueOnce();
    render();
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    const button = screen.getByRole("button", { name: "Turn it off" });
    fireEvent.click(button);
    expect(button).toHaveProperty("disabled", true);
    await waitFor(() => expect(button).toHaveProperty("disabled", false));

    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(turnOff).toHaveBeenCalledTimes(2);
  });
});
