/** @vitest-environment happy-dom */
import { AuthApiError } from "@supabase/supabase-js";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PasswordRow } from "./password-row";
import { keys } from "@/lib/api/keys";
import type { LinkedAccount } from "@/lib/auth/identities";

const { updateUser, reauthenticate } = vi.hoisted(() => ({
  updateUser: vi.fn(),
  reauthenticate: vi.fn(),
}));

vi.mock("@/lib/supabase/browser", () => ({
  getSupabaseBrowser: () => ({ auth: { updateUser, reauthenticate } }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

const NEW_PASSWORD = "ladder-paint-9";

beforeEach(() => {
  updateUser.mockReset().mockResolvedValue({ error: null });
  reauthenticate.mockReset().mockResolvedValue({ error: null });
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

/** Sends a new password from an older session, which asks for an emailed code. */
async function askForCode() {
  updateUser.mockResolvedValueOnce(refusal("reauthentication_needed"));
  show(true, []);
  submitNewPassword("Change password");
  await screen.findByLabelText("Confirmation code");
}

function sendCode(code: string) {
  fireEvent.change(screen.getByLabelText("Confirmation code"), { target: { value: code } });
  fireEvent.click(screen.getByRole("button", { name: "Change password" }));
}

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

  it("emails a code when the sign-in is too old, and sends the password again with it", async () => {
    updateUser.mockResolvedValueOnce({ error: { code: "reauthentication_needed" } });
    show(true, []);
    submitNewPassword("Change password");
    await waitFor(() => expect(screen.queryByLabelText("Confirmation code")).not.toBeNull());
    expect(reauthenticate).toHaveBeenCalledOnce();

    fireEvent.change(screen.getByLabelText("Confirmation code"), { target: { value: "12345678" } });
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    await waitFor(() =>
      expect(updateUser).toHaveBeenLastCalledWith({ password: NEW_PASSWORD, nonce: "12345678" }),
    );
  });

  it("can send another code after one expired", async () => {
    await askForCode();
    updateUser.mockResolvedValue(refusal("reauthentication_not_valid"));
    sendCode("11111111");
    await screen.findByText(/isn't right or has expired/);
    fireEvent.click(screen.getByRole("button", { name: "Send a new code" }));
    await waitFor(() => expect(reauthenticate).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText<HTMLInputElement>("Confirmation code").value).toBe("");
  });

  it("asks for a new code after the current password was typed as the new one", async () => {
    await askForCode();
    updateUser.mockResolvedValue(refusal("same_password"));
    sendCode("12345678");
    await screen.findByText("That's already your password. Pick a new one.");
    expect(screen.queryByLabelText("Confirmation code")).toBeNull();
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
