// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { NumberAccess } from "@/lib/api/types";

import { NumberAccessDialog } from "./number-access-dialog";

const { save, access } = vi.hoisted(() => {
  const saved: { now: unknown } = { now: null };
  return { save: vi.fn(), access: saved };
});
vi.mock("@/lib/api/numbers", () => ({
  useNumberAccess: () => ({ data: access.now, isPending: false }),
  useSetNumberAccess: () => ({ mutate: save, isPending: false }),
}));
vi.mock("@/lib/api/team", () => ({
  useMembers: () => ({ data: { data: [{ user_id: "u2", display_name: "Sam", deactivated_at: null }] } }),
}));

beforeEach(() => save.mockReset());
afterEach(cleanup);

function show(now: NumberAccess, onOpenChange = vi.fn()) {
  access.now = now;
  render(<NumberAccessDialog numberId="n1" number="+14155550100" open onOpenChange={onOpenChange} />);
  return onOpenChange;
}

it("says who has a level of their own, and saving it unchanged leaves them alone", () => {
  const close = show({ access: "everyone", people: [{ user_id: "u2", level: "none" }] });
  expect(screen.getByText(/Different for Sam\./).isConnected).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(close).toHaveBeenCalledWith(false);
  expect(save).not.toHaveBeenCalled();
});

it("saves a new answer for everybody", () => {
  show({ access: "everyone" });
  fireEvent.click(screen.getByRole("radio", { name: /Admins only/ }));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(save.mock.calls[0][0]).toEqual({ access: "role", role: "admin", level: "text" });
});
