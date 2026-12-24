/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Member, MemberHoldings } from "@/lib/api/types";

import { RemoveMemberDialog } from "./remove-member-dialog";

const { remove, holdings } = vi.hoisted(() => ({
  remove: vi.fn(),
  holdings: { data: undefined as MemberHoldings | undefined, isPending: false },
}));
vi.mock("@/lib/api/team", () => ({
  useMemberHoldings: () => holdings,
  useDeactivateMember: () => ({ mutate: remove, isPending: false }),
}));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ userId: "ana" }) }));

const member = (userId: string, name: string, role: Member["role"]) =>
  ({ id: `m-${userId}`, user_id: userId, display_name: name, role, deactivated_at: null }) as Member;
const sam = member("sam", "Sam", "member");

function open(work: MemberHoldings) {
  holdings.data = work;
  render(<RemoveMemberDialog member={sam} name="Sam" open onOpenChange={vi.fn()} teammates={[
    member("dana", "Dana", "owner"), member("ana", "Ana", "admin"), member("kit", "Kit", "bookkeeper"),
  ]} />);
}

async function choose(name: string) {
  fireEvent.click(screen.getByRole("combobox"));
  fireEvent.click(await screen.findByRole("option", { name }));
}

const confirm = () => {
  fireEvent.click(screen.getByRole("button", { name: "Remove" }));
  return remove.mock.lastCall?.[0];
};

afterEach(() => { cleanup(); remove.mockClear(); });

describe(RemoveMemberDialog, () => {
  it("hands the work to whoever removes them unless they pick somebody else", async () => {
    open({ conversations: 1, tasks: 3, bookings: 2 });
    expect(screen.getByLabelText("Who takes over 1 conversation and 3 tasks?").textContent).toContain("Ana (you)");
    expect(confirm()).toEqual({ memberId: "m-sam", reassignTo: "ana" });

    await choose("Dana");
    expect(confirm()).toEqual({ memberId: "m-sam", reassignTo: "dana" });
  });

  it("offers only people who can do the work", async () => {
    open({ conversations: 0, tasks: 1, bookings: 0 });
    fireEvent.click(screen.getByRole("combobox"));
    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["Dana", "Ana (you)", "Nobody yet"]);
  });

  it("says who gets booked visits when nobody takes over", async () => {
    open({ conversations: 0, tasks: 1, bookings: 1 });
    expect(screen.queryByText("Booked visits go to Dana.")).toBeNull();
    await choose("Nobody yet");
    expect(screen.getByText("Booked visits go to Dana.")).toBeDefined();
    expect(confirm()).toEqual({ memberId: "m-sam", reassignTo: null });
  });

  it("asks nothing about somebody with no open work", () => {
    open({ conversations: 0, tasks: 0, bookings: 0 });
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(confirm()).toEqual({ memberId: "m-sam", reassignTo: "ana" });
  });
});
