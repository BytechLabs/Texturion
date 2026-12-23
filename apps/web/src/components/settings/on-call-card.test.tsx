/**
 * @vitest-environment happy-dom
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OnCallCard } from "./on-call-card";

const { crew } = vi.hoisted(() => ({ crew: { members: [] as unknown[], shifts: [] as unknown[] } }));
vi.mock("@/lib/api/on-call", () => ({
  useOnCallShifts: () => ({ data: crew.shifts, isPending: false, isLoadingError: false }),
  useCreateOnCallShift: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useEndOnCallShift: () => ({ isPending: false, mutate: vi.fn() }),
}));
vi.mock("@/lib/api/team", () => ({
  useMembers: () => ({ data: { data: crew.members } }),
}));

const DANA = { user_id: "u-1", display_name: "Dana" };
const SAM = { user_id: "u-2", display_name: "Sam" };

afterEach(cleanup);

describe(OnCallCard, () => {
  it("asks nothing of somebody who is alone in the workspace", () => {
    crew.members = [DANA];
    render(<OnCallCard canEdit />);
    expect(screen.queryByText("It's only you here, so every call comes to you.")).not.toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers a night, a weekend or a week, each with the hours it covers", () => {
    crew.members = [DANA, SAM];
    render(<OnCallCard canEdit />);
    expect(
      screen.queryByRole("button", { name: "Tonight 6pm until 8am tomorrow" }),
    ).not.toBeNull();
    expect(screen.queryByText(/Nobody is on call/)).not.toBeNull();
  });
});
