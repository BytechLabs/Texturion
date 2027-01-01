/** @vitest-environment happy-dom */
import { AuthApiError } from "@supabase/supabase-js";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PasswordRow } from "./password-row";
import { keys } from "@/lib/api/keys";
import type { LinkedAccount } from "@/lib/auth/identities";

const { updateUser, prove } = vi.hoisted(() => ({ updateUser: vi.fn(), prove: vi.fn() }));

vi.mock("@/lib/supabase/browser", () => ({
  getSupabaseBrowser: () => ({ auth: { updateUser } }),
}));
vi.mock("@/lib/api/mfa", () => ({ useProveBeforeChange: () => prove }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

const NEW_PASSWORD = "ladder-paint-9";

beforeEach(() => {
  updateUser.mockReset().mockResolvedValue({ error: null });
  prove.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

function show(hasPassword: boolean, linkedAccounts: LinkedAccount[]) {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  render(
    <QueryClientProvider client={client}>
      <PasswordRow
        email="sam@example.test"
        hasPassword={hasPassword}
        linkedAccounts={linkedAccounts}
      />
    </QueryClientProvider>,
  );
  return invalidate;
}

/** Presses the row, types the password and presses the form's button. */
function submitNewPassword(buttonName: string) {
  fireEvent.click(screen.getByRole("button", { name: /^Password/ }));
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: NEW_PASSWORD } });
  fireEvent.click(screen.getByRole("button", { name: buttonName }));
}

const refusal = (code: string) => ({ error: new AuthApiError("Refused", 422, code) });

describe("the password row", () => {
  it("offers a first password to somebody who only signs in with Google", () => {
    show(false, ["google"]);
    expect(screen.getByText("You sign in with Google.")).toBeInstanceOf(Element);
    fireEvent.click(screen.getByRole("button", { name: /^Password/ }));
    expect(screen.getByRole("dialog", { name: "Add a password" })).toBeInstanceOf(Element);
  });

  it("names the other way in for somebody with both", () => {
    show(true, ["google", "apple"]);
    expect(screen.getByText("You can also sign in with Google or Apple.")).toBeInstanceOf(Element);
  });

  it("says nothing about accounts to somebody who has none", () => {
    show(true, []);
    expect(screen.queryByText(/sign in with/)).toBeNull();
  });

  it("asks for the new password once, and only after the row is pressed", () => {
    show(true, []);
    expect(screen.queryByLabelText("New password")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Password/ }));
    expect(screen.getByRole("dialog", { name: "Change password" })).toBeInstanceOf(Element);
    expect(document.querySelectorAll('input[type="password"]')).toHaveLength(1);
  });

  it("closes the form and asks the server again once a password is saved", async () => {
    const invalidate = show(false, ["google"]);
    submitNewPassword("Add a password");
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.me }));
    expect(updateUser).toHaveBeenCalledWith({ password: NEW_PASSWORD });
    expect(screen.queryByLabelText("New password")).toBeNull();
  });

  it("proves who is asking when the server wants it, and saves the password they typed", async () => {
    updateUser.mockResolvedValueOnce(refusal("reauthentication_needed"));
    show(true, []);
    submitNewPassword("Change password");
    await waitFor(() => expect(screen.queryByLabelText("New password")).toBeNull());
    expect(prove).toHaveBeenCalledOnce();
    expect(updateUser.mock.calls).toEqual([[{ password: NEW_PASSWORD }], [{ password: NEW_PASSWORD }]]);
  });

  it("keeps what they typed when they close the question", async () => {
    updateUser.mockResolvedValueOnce(refusal("mfa_reprove_required"));
    prove.mockRejectedValue(new Error("Nothing changed. The code wasn't entered."));
    show(true, []);
    submitNewPassword("Change password");
    await screen.findByText("Nothing changed. The code wasn't entered.");
    expect(screen.getByLabelText<HTMLInputElement>("New password").value).toBe(NEW_PASSWORD);
  });

  it("explains why a leaked password was refused", async () => {
    updateUser.mockResolvedValue(refusal("weak_password"));
    show(true, []);
    submitNewPassword("Change password");
    await expect(screen.findByText(/has leaked online/)).resolves.toBeInstanceOf(Element);
  });

  it("keeps the form open with the reason when the password is refused", async () => {
    updateUser.mockResolvedValueOnce({
      error: { code: "same_password", message: "New password should be different" },
    });
    show(true, []);
    submitNewPassword("Change password");
    await waitFor(() =>
      expect(screen.getByLabelText("New password").getAttribute("aria-invalid")).toBe("true"),
    );
  });
});
