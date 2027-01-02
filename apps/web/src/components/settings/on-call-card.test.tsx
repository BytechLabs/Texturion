/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CompanyView } from "@/lib/api/types";

import { OnCallCard } from "./on-call-card";

const said = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { success: said, error: vi.fn() } }));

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
  useWorkers: () => crew.members.filter((member) => member !== PAT),
}));

const DANA = { user_id: "u-1", display_name: "Dana" };
const SAM = { user_id: "u-2", display_name: "Sam" };
const PAT = { user_id: "u-3", display_name: "Pat", role: "read_only" };
const HOUR = 3_600_000;
const at = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
const COMPANY = {
  business_hours: { mon: { open: "08:00", close: "17:00" } },
  after_hours_calls: "ring_everyone",
} as unknown as CompanyView;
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
    render(<OnCallCard company={COMPANY} canEdit />);
    expect(screen.queryByText("It's only you here, so every call comes to you.")).not.toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says nobody is on call, with one button", () => {
    crew.members = [DANA, SAM];
    render(<OnCallCard company={COMPANY} canEdit />);
    expect(screen.queryByText(/Nobody is on call/)).not.toBeNull();
    expect(buttons()).toEqual(["Put somebody on call"]);
  });

  it("says what after-hours calls do under the current setting", () => {
    crew.members = [DANA, SAM];
    const card = render(<OnCallCard company={{ ...COMPANY, after_hours_calls: "on_call_only" }} canEdit />);
    const line = () => screen.getByText(/Nobody is on call/).textContent;
    expect(line()).toBe("Nobody is on call, so after-hours calls ring everyone.");
    card.rerender(
      <OnCallCard company={{ ...COMPANY, after_hours_calls: "voicemail" }} canEdit />,
    );
    expect(line()).toBe("Nobody is on call, so after-hours calls go to voicemail.");
    card.rerender(<OnCallCard company={{ ...COMPANY, business_hours: {} }} canEdit />);
    expect(line()).toBe("Nobody is on call.");
    card.rerender(<OnCallCard company={COMPANY} canEdit />);
    expect(line()).toBe("Nobody is on call.");
  });

  it("keeps a shift that has not started apart from the one that is on", () => {
    crew.members = [DANA, SAM];
    crew.shifts = [
      { id: "s-1", user_id: "u-2", starts_at: at(-1), ends_at: at(5) },
      { id: "s-2", user_id: "u-1", starts_at: at(48), ends_at: at(60) },
    ];
    render(<OnCallCard company={COMPANY} canEdit />);
    const now = screen.getByRole("button", { name: /^Sam is on call until/ });
    const later = screen.getByRole("button", { name: /^Dana, / });
    const heading = screen.getByRole("heading", { name: "Coming up" });
    expect(now.compareDocumentPosition(heading)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(heading.compareDocumentPosition(later)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it.each([
    ["ring_everyone", /^After-hours calls ring everyone\. If one is missed, the person on call/],
    ["on_call_only", /^After-hours calls ring only them\./],
    ["voicemail", /^After-hours calls ring only them\./],
  ] as const)("says what being on call does under %s", (after_hours_calls, words) => {
    crew.members = [DANA, SAM];
    render(<OnCallCard company={{ ...COMPANY, after_hours_calls }} canEdit />);
    fireEvent.click(screen.getByRole("button", { name: "Put somebody on call" }));
    expect(screen.queryByText(words)).not.toBeNull();
  });

  it("asks for the person and the time once the button is pressed", async () => {
    crew.members = [DANA, SAM];
    create.mockImplementation(async (body: object) => ({ data: { id: "s-9", ...body } }));
    render(<OnCallCard company={COMPANY} canEdit />);
    fireEvent.click(screen.getByRole("button", { name: "Put somebody on call" }));
    expect(
      screen.getByRole("radio", { name: /^Tonight (Until|.+ to) .*8 AM$/ }).getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: /^The next 7 days Until / }));
    fireEvent.click(screen.getByRole("button", { name: "Put on call" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const [[shift]] = create.mock.calls;
    expect(shift.user_id).toBe("u-1");
    expect(said.mock.calls).toEqual([[expect.stringMatching(/^Dana is on call until /)]]);
    expect(Date.parse(shift.ends_at) - Date.parse(shift.starts_at)).toBe(7 * 24 * HOUR);
  });

  it("says when it starts, when that is later", async () => {
    crew.members = [DANA, SAM];
    create.mockResolvedValue({ data: { id: "s-9", user_id: "u-1", starts_at: at(5), ends_at: at(19) } });
    render(<OnCallCard company={COMPANY} canEdit />);
    fireEvent.click(screen.getByRole("button", { name: "Put somebody on call" }));
    fireEvent.click(screen.getByRole("button", { name: "Put on call" }));
    await waitFor(() => expect(said.mock.calls).toEqual([[expect.stringMatching(/^Dana, .+ to /)]]));
  });

  it("offers only people who answer customers", () => {
    crew.members = [PAT, DANA, SAM];
    render(<OnCallCard company={COMPANY} canEdit />);
    fireEvent.click(screen.getByRole("button", { name: "Put somebody on call" }));
    const person = screen.getByRole("combobox");
    expect(person.textContent).toBe("Dana");
    fireEvent.keyDown(person, { key: "ArrowDown" });
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Dana", "Sam"]);
  });

  it("ends a shift from its row", () => {
    crew.members = [DANA, SAM];
    crew.shifts = [{ id: "s-1", user_id: "u-2", starts_at: at(-1), ends_at: at(5) }];
    render(<OnCallCard company={COMPANY} canEdit />);
    expect(screen.queryByText(/Nobody is on call/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Sam is on call until/ }));
    fireEvent.click(screen.getByRole("button", { name: "End shift" }));
    expect(end.mock.calls[0][0]).toBe("s-1");
  });

  it("removes a shift that has not started, and keeps it on Keep it", () => {
    crew.members = [DANA, SAM];
    crew.shifts = [{ id: "s-2", user_id: "u-1", starts_at: at(48), ends_at: at(60) }];
    render(<OnCallCard company={COMPANY} canEdit />);
    fireEvent.click(screen.getByRole("button", { name: /^Dana, / }));
    expect(screen.queryByText("End shift")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(end).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Dana, / }));
    fireEvent.click(screen.getByRole("button", { name: "Remove shift" }));
    expect(end.mock.calls[0][0]).toBe("s-2");
  });

  it("shows a member who is on call, with nothing to press", () => {
    crew.members = [DANA, SAM];
    crew.shifts = [{ id: "s-1", user_id: "u-2", starts_at: at(-1), ends_at: at(5) }];
    render(<OnCallCard company={COMPANY} canEdit={false} />);
    expect(screen.queryByText(/^Sam is on call until/)).not.toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows only the retry line when the shifts can't load", () => {
    crew.members = [DANA, SAM];
    crew.failed = true;
    render(<OnCallCard company={COMPANY} canEdit />);
    expect(buttons()).toEqual(["Try again"]);
    expect(screen.queryByText(/Nobody is on call/)).toBeNull();
  });
});
