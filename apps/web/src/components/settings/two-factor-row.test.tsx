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

const { turnOff } = vi.hoisted(() => ({ turnOff: vi.fn<() => Promise<void>>() }));

vi.mock("@/lib/api/mfa", () => ({
  useMfa: () => ({ isPending: false, data: state, refetch: vi.fn() }),
  useProveBeforeChange: () => vi.fn(),
  useTurnOffTwoFactor: () => ({ mutateAsync: turnOff }),
  useIssueRecoveryCodes: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));

vi.mock("@/lib/supabase/browser", () => ({
  getSupabaseBrowser: () => ({ auth: { mfa: {} } }),
}));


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

/** D306: a passkey isn't offered, and one that is on is still named and can be turned off. */
describe("passkeys (#473)", () => {
  it("offers only the authenticator app, also in a browser that knows passkeys", () => {
    vi.stubGlobal("PublicKeyCredential", vi.fn());
    try {
      state = { factors: [], enrolled: false, recovery_codes_remaining: 0, aal: "aal1" };
      render();
      const rows = within(screen.getByRole("dialog")).getAllByRole("button", { name: /^Use/ });
      expect(rows.map((option) => option.textContent)).toEqual(["Use an authenticator app"]);
    } finally {
      vi.unstubAllGlobals();
    }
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

  it("offers the authenticator app to somebody who only has a passkey", () => {
    state = {
      factors: [{ id: "f1", type: "webauthn", name: "Passkey", created_at: null }],
      enrolled: true,
      recovery_codes_remaining: 8,
      aal: "aal2",
    };
    const html = render();
    expect(html).toContain("Add an authenticator app");
    expect(html).not.toContain("Add a passkey");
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
