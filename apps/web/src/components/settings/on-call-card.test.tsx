/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OnCallCard } from "./on-call-card";

const { crew, create, end, refetch } = vi.hoisted(() => ({
  crew: { members: [] as unknown[], shifts: [] as unknown[], failed: false },
  create: vi.fn(),
  end: vi.fn(),
  refetch: vi.fn(),
}));
vi.mock("@/lib/api/on-call", () => ({
  useOnCallShifts: () => ({
    data: crew.failed ? undefined : crew.shifts,
    isPending: false,
    isLoadingError: crew.failed,
    refetch,
  }),
  useCreateOnCallShift: () => ({ isPending: false, mutateAsync: create }),
  useEndOnCallShift: () => ({ isPending: false, mutate: end }),
}));
vi.mock("@/lib/api/team", () => ({
  useMembers: () => ({ data: { data: crew.members } }),
}));

const DANA = { user_id: "u-1", display_name: "Dana" };
const SAM = { user_id: "u-2", display_name: "Sam" };
const HOUR = 3_600_000;
const at = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
const buttons = () => screen.queryAllByRole("button").map((button) => button.textContent);

afterEach(() => {
  cleanup();
  crew.shifts = [];
  crew.failed = false;
  vi.clearAllMocks();
});

describe(OnCallCard, () => {
  it("asks nothing of somebody who is alone in the workspace", () => {
    crew.members = [DANA];
    render(<OnCallCard canEdit />);
    expect(screen.queryByText("It's only you here, so every call comes to you.")).not.toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says nobody is on call, with one button", () => {
    crew.members = [DANA, SAM];
    render(<OnCallCard canEdit />);
    expect(screen.queryByText(/Nobody is on call/)).not.toBeNull();
    expect(buttons()).toEqual(["Put somebody on call"]);
  });

  it("asks for the person and the time once the button is pressed", async () => {
    crew.members = [DANA, SAM];
    create.mockResolvedValue({});
    render(<OnCallCard canEdit />);
    fireEvent.click(screen.getByRole("button", { name: "Put somebody on call" }));
    expect(
      screen.getByRole("radio", { name: "Tonight 6pm until 8am tomorrow" }).getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: /The next 7 days/ }));
    fireEvent.click(screen.getByRole("button", { name: "Put on call" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const [[shift]] = create.mock.calls;
    expect(shift.user_id).toBe("u-1");
    expect(Date.parse(shift.ends_at) - Date.parse(shift.starts_at)).toBe(7 * 24 * HOUR);
  });

  it("ends a shift from its row", () => {
    crew.members = [DANA, SAM];
    crew.shifts = [{ id: "s-1", user_id: "u-2", starts_at: at(-1), ends_at: at(5) }];
    render(<OnCallCard canEdit />);
    expect(screen.queryByText(/Nobody is on call/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Sam is on call until/ }));
    fireEvent.click(screen.getByRole("button", { name: "End shift" }));
    expect(end.mock.calls[0][0]).toBe("s-1");
  });

  it("shows a member who is on call, with nothing to press", () => {
    crew.members = [DANA, SAM];
    crew.shifts = [{ id: "s-1", user_id: "u-2", starts_at: at(-1), ends_at: at(5) }];
    render(<OnCallCard canEdit={false} />);
    expect(screen.queryByText(/^Sam is on call until/)).not.toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows only the retry line when the shifts can't load", () => {
    crew.members = [DANA, SAM];
    crew.failed = true;
    render(<OnCallCard canEdit />);
    expect(buttons()).toEqual(["Try again"]);
    expect(screen.queryByText(/Nobody is on call/)).toBeNull();
  });
});
