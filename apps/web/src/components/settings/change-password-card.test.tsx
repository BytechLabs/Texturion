/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthApiError } from "@supabase/supabase-js";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChangePasswordCard } from "./change-password-card";
import { keys } from "@/lib/api/keys";
import type { LinkedAccount } from "@/lib/auth/identities";

const { reauthenticate, updateUser } = vi.hoisted(() => ({
  reauthenticate: vi.fn(),
  updateUser: vi.fn(),
}));

vi.mock("@/lib/supabase/browser", () => ({
  getSupabaseBrowser: () => ({ auth: { reauthenticate, updateUser } }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function open(hasPassword: boolean, linkedAccounts: LinkedAccount[]) {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  render(
    <QueryClientProvider client={client}>
      <ChangePasswordCard hasPassword={hasPassword} linkedAccounts={linkedAccounts} />
    </QueryClientProvider>,
  );
  return invalidate;
}

const refusal = (code: string) => ({ error: new AuthApiError("Refused", 422, code) });

function save(password: string) {
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: password } });
  fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Change password" }));
}

async function saveWithCode(code: string) {
  fireEvent.change(await screen.findByLabelText("Confirmation code"), { target: { value: code } });
  fireEvent.click(screen.getByRole("button", { name: "Change password" }));
}

describe("changing the password from an older session", () => {
  it("emails a code and saves the password with it", async () => {
    updateUser.mockResolvedValueOnce(refusal("reauthentication_needed"));
    reauthenticate.mockResolvedValue({ error: null });
    open(true, []);
    save("ladder-paint-9");
    updateUser.mockResolvedValue({ error: null });
    await saveWithCode("12345678");
    await waitFor(() =>
      expect(updateUser).toHaveBeenLastCalledWith({ password: "ladder-paint-9", nonce: "12345678" }),
    );
    await waitFor(() => expect(screen.queryByLabelText("Confirmation code")).toBeNull());
    expect(reauthenticate).toHaveBeenCalledOnce();
  });

  it("can send another code after one expired", async () => {
    updateUser.mockResolvedValueOnce(refusal("reauthentication_needed"));
    reauthenticate.mockResolvedValue({ error: null });
    open(true, []);
    save("ladder-paint-9");
    updateUser.mockResolvedValue(refusal("reauthentication_not_valid"));
    await saveWithCode("11111111");
    await screen.findByText(/isn't right or has expired/);
    fireEvent.click(screen.getByRole("button", { name: "Send a new code" }));
    await waitFor(() => expect(reauthenticate).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText<HTMLInputElement>("Confirmation code").value).toBe("");
  });

  it("asks for a new code after the current password was typed as the new one", async () => {
    updateUser.mockResolvedValueOnce(refusal("reauthentication_needed"));
    reauthenticate.mockResolvedValue({ error: null });
    open(true, []);
    save("ladder-paint-9");
    updateUser.mockResolvedValue(refusal("same_password"));
    await saveWithCode("12345678");
    await screen.findByText("That's already your password. Pick a new one.");
    expect(screen.queryByLabelText("Confirmation code")).toBeNull();
  });
});

describe("the password card", () => {
  it("explains why a leaked password was refused", async () => {
    updateUser.mockResolvedValue(refusal("weak_password"));
    open(true, []);
    save("password123");
    await expect(screen.findByText(/has leaked online/)).resolves.toBeInstanceOf(Element);
  });

  it("offers a first password to somebody who only signs in with Google", () => {
    open(false, ["google"]);
    expect(screen.getByRole("button", { name: "Set a password" })).toBeInstanceOf(Element);
    expect(screen.getByText("You sign in with Google. A password gives you another way in.")).toBeInstanceOf(Element);
  });

  it("names the other way in for somebody with both", () => {
    open(true, ["google", "apple"]);
    expect(screen.getByRole("button", { name: "Change password" })).toBeInstanceOf(Element);
    expect(screen.getByText("You can also sign in with Google or Apple.")).toBeInstanceOf(Element);
  });

  it("says nothing about accounts to somebody who has none", () => {
    open(true, []);
    expect(screen.queryByText(/sign in with/)).toBeNull();
  });

  it("asks the server again once a password is saved", async () => {
    updateUser.mockResolvedValue({ error: null });
    const invalidate = open(false, ["google"]);
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "ladder-paint-9" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "ladder-paint-9" } });
    fireEvent.click(screen.getByRole("button", { name: "Set a password" }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.me }));
    expect(updateUser).toHaveBeenCalledWith({ password: "ladder-paint-9" });
  });
});
