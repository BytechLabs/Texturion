// @vitest-environment happy-dom
import { AuthApiError } from "@supabase/supabase-js";
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useChangeSignIn } from "./change-sign-in";

const { prove, updateUser } = vi.hoisted(() => ({ prove: vi.fn(), updateUser: vi.fn() }));
vi.mock("@/lib/api/mfa", () => ({ useProveBeforeChange: () => prove }));
vi.mock("@/lib/supabase/browser", () => ({ getSupabaseBrowser: () => ({ auth: { updateUser } }) }));

const refused = (code: string) => ({ error: new AuthApiError("Refused", 403, code) });
const change = async () => renderHook(() => useChangeSignIn()).result.current({ password: "ladder-paint-9" });

beforeEach(() => {
  prove.mockReset().mockResolvedValue(undefined);
  updateUser.mockReset().mockResolvedValue({ error: null });
});

describe("changing how somebody signs in", () => {
  it("asks nothing when the server doesn't", async () => {
    await expect(change()).resolves.toBeNull();
    expect(prove).not.toHaveBeenCalled();
  });

  it.each(["reauthentication_needed", "mfa_reprove_required", "confirmation_code_required"])(
    "asks for proof at %s, and sends the same change again",
    async (code) => {
      updateUser.mockResolvedValueOnce(refused(code));
      await expect(change()).resolves.toBeNull();
      expect(prove).toHaveBeenCalledOnce();
      expect(updateUser.mock.calls).toEqual([[{ password: "ladder-paint-9" }], [{ password: "ladder-paint-9" }]]);
    },
  );

  it("changes nothing when the question is closed, and says so", async () => {
    updateUser.mockResolvedValue(refused("mfa_reprove_required"));
    prove.mockRejectedValue(new Error("Nothing changed. The code wasn't entered."));
    await expect(change()).resolves.toMatchObject({ message: "Nothing changed. The code wasn't entered." });
    expect(updateUser).toHaveBeenCalledOnce();
  });

  it("asks once, and leaves every other refusal to the form", async () => {
    updateUser.mockResolvedValue(refused("reauthentication_needed"));
    await expect(change()).resolves.toMatchObject({ code: "reauthentication_needed" });
    expect(prove).toHaveBeenCalledOnce();
    updateUser.mockResolvedValue(refused("weak_password"));
    await expect(change()).resolves.toMatchObject({ code: "weak_password" });
    expect(prove).toHaveBeenCalledOnce();
  });
});
