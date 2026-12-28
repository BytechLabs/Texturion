// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const REPLY = "Flagged as urgent - the whole team has been alerted now. Do not wait on us. If anyone is in danger, call 911.";

const state = vi.hoisted(() => ({
  role: "owner",
  company: undefined as Record<string, unknown> | undefined,
  save: vi.fn<(patch: unknown) => Promise<unknown>>(),
  success: vi.fn<(said: string) => void>(),
  error: vi.fn<(said: string) => void>(),
}));

vi.mock("sonner", () => ({ toast: { success: state.success, error: state.error } }));
vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({ data: state.company }),
  useUpdateCompany: () => ({ mutateAsync: state.save, isPending: false }),
}));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ role: state.role }) }));

const { EmergencyReplyOff } = await import("./emergency-reply-off");

const shown = () => render(<EmergencyReplyOff />).container.textContent ?? "";

beforeEach(() => {
  state.role = "owner";
  state.company = { emergency_reply_went_off: true, emergency_effective_message: REPLY };
  state.save.mockResolvedValue({});
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("EmergencyReplyOff", () => {
  it("shows the text customers no longer get to whoever can bring it back", () => {
    expect(shown()).toContain(REPLY);
    cleanup();
    state.role = "admin";
    expect(shown()).toContain(REPLY);
  });

  it("says nothing to a member, to a workspace that wasn't touched, or before it is known", () => {
    state.role = "member";
    expect(shown()).toBe("");
    state.role = "owner";
    state.company = { emergency_reply_went_off: false, emergency_effective_message: REPLY };
    expect(shown()).toBe("");
    state.company = undefined;
    expect(shown()).toBe("");
  });

  it.each([
    ["Turn on", true, "Customers get the emergency reply again."],
    ["Leave it off", false, "The reply stays off. You can turn it on in Settings, under Automatic texts."],
  ])("%s saves the answer and says so", async (name, on, said) => {
    shown();
    fireEvent.click(screen.getByRole("button", { name }));
    await waitFor(() => expect(state.success).toHaveBeenCalledWith(said));
    expect(state.save.mock.calls).toEqual([[{ emergency_reply_enabled: on }]]);
  });

  it("stays, and says so, when the answer wasn't saved", async () => {
    state.save.mockRejectedValue(new Error("offline"));
    shown();
    fireEvent.click(screen.getByRole("button", { name: "Leave it off" }));
    await waitFor(() => expect(state.error).toHaveBeenCalled());
    expect(state.success).not.toHaveBeenCalled();
    expect(screen.queryByText(REPLY)).not.toBeNull();
  });
});
