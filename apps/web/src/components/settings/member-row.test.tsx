/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Member, MemberHoldings } from "@/lib/api/types";

import { MemberRow } from "./member-row";

const { change, holdings } = vi.hoisted(() => ({
  change: vi.fn(),
  holdings: { data: undefined as MemberHoldings | undefined, isPending: false },
}));
vi.mock("@/lib/api/team", () => ({
  useMemberHoldings: () => holdings,
  useUpdateMemberRole: () => ({ mutate: change, isPending: false }),
  useDeactivateMember: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/company/provider", () => ({ useActiveCompany: () => ({ userId: "ana" }) }));
vi.mock("@/components/settings/person-numbers", () => ({ MemberNumbers: () => null }));

const member = (userId: string, name: string, role: Member["role"]) =>
  ({ id: `m-${userId}`, user_id: userId, display_name: name, role, deactivated_at: null }) as Member;
const dana = member("dana", "Dana", "owner");
const ana = member("ana", "Ana", "admin");
const sam = member("sam", "Sam", "member");

async function pick(who: Member, role: RegExp, work: MemberHoldings) {
  holdings.data = work;
  render(<MemberRow member={who} canManage isSelf={who === ana} teammates={[dana, ana, sam].filter((mate) => mate !== who)} />);
  fireEvent.click(screen.getByRole("button", { name: new RegExp(who.display_name) }));
  fireEvent.click(screen.getByRole("combobox", { name: "Role" }));
  fireEvent.click(await screen.findByRole("option", { name: role }));
}
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const sent = () => change.mock.lastCall?.[0];

afterEach(() => { cleanup(); change.mockClear(); });

describe(MemberRow, () => {
  it("asks who takes over from somebody who won't answer customers any more", async () => {
    await pick(sam, /^View only/, { conversations: 2, tasks: 0 });
    expect(change).not.toHaveBeenCalled();
    expect(screen.getByRole("heading").textContent).toBe("Change Sam to View only?");
    expect(screen.getByLabelText("Who takes over 2 conversations?").textContent).toContain("Ana (you)");
    press("Change role");
    expect(sent()).toEqual({ memberId: "m-sam", role: "read_only", reassignTo: "ana" });
  });

  it("asks nothing when there is no open work, or the new role still answers customers", async () => {
    await pick(sam, /^Bookkeeper/, { conversations: 0, tasks: 0 });
    expect(sent()).toMatchObject({ role: "bookkeeper" });
    cleanup();
    await pick(sam, /^Admin/, { conversations: 2, tasks: 1 });
    expect(sent()).toEqual({ memberId: "m-sam", role: "admin" });
  });

  it("asks an admin both things at once when it is their own role", async () => {
    await pick(ana, /^Bookkeeper/, { conversations: 0, tasks: 1 });
    expect(screen.getByRole("heading").textContent).toBe("Give up your own access?");
    expect(screen.getByLabelText("Who takes over 1 task?").textContent).toBe("Nobody yet");
    press("Change to Bookkeeper");
    expect(sent()).toMatchObject({ role: "bookkeeper", reassignTo: null, confirm_losing_access: true });
  });
});
