/** @vitest-environment happy-dom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChangePasswordCard } from "./change-password-card";
import { keys } from "@/lib/api/keys";
import type { LinkedAccount } from "@/lib/auth/identities";

const { updateUser } = vi.hoisted(() => ({ updateUser: vi.fn() }));

vi.mock("@/lib/supabase/browser", () => ({
  getSupabaseBrowser: () => ({ auth: { updateUser } }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

afterEach(cleanup);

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

describe("the password card", () => {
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
