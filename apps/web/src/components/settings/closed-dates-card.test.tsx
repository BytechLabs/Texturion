/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CompanyView } from "@/lib/api/types";
import { ClosedDatesCard } from "./closed-dates-card";

const { mutate } = vi.hoisted(() => ({ mutate: vi.fn() }));
vi.mock("@/lib/api/companies", () => ({
  useUpdateCompany: () => ({ isPending: false, mutate }),
}));

const OVER = { from: "2026-07-01", to: "2026-07-01", hours: null };
const NEW_YEAR = { from: "2027-01-01", to: "2027-01-01", hours: null };
const ADD = { name: "Add closed dates" };

function card(closures: CompanyView["business_hours_exceptions"] = [], canEdit = true) {
  const company = {
    timezone: "America/Toronto",
    business_hours_exceptions: closures,
  } as unknown as CompanyView;
  return render(<ClosedDatesCard company={company} canEdit={canEdit} />);
}

const day = (label: string) => screen.getByLabelText<HTMLInputElement>(label);

beforeEach(() => {
  // Still Dec 23 in Toronto, already Dec 24 in UTC.
  vi.setSystemTime(new Date("2026-12-24T03:00:00Z"));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  mutate.mockReset();
});

describe(ClosedDatesCard, () => {
  it("starts from today where the business is, and moves the last day with the first", () => {
    card();
    expect(screen.queryByLabelText("First day")).toBeNull();
    fireEvent.click(screen.getByRole("button", ADD));
    expect(day("First day").value).toBe("2026-12-23");

    fireEvent.change(day("First day"), { target: { value: "2026-12-25" } });
    expect(day("Last day").value).toBe("2026-12-25");
  });

  it("saves the dates and the note beside the ones already there", () => {
    card([OVER]);
    fireEvent.click(screen.getByRole("button", ADD));
    fireEvent.change(day("First day"), { target: { value: "2026-12-25" } });
    fireEvent.change(day("Last day"), { target: { value: "2026-12-27" } });
    fireEvent.change(day("What to tell customers (optional)"), { target: { value: " Back Monday " } });
    fireEvent.click(screen.getByRole("button", ADD));

    expect(mutate.mock.calls[0][0]).toEqual({
      business_hours_exceptions: [
        OVER,
        { from: "2026-12-25", to: "2026-12-27", hours: null, note: "Back Monday" },
      ],
    });
  });

  it("refuses a last day before the first", () => {
    card();
    fireEvent.click(screen.getByRole("button", ADD));
    fireEvent.change(day("Last day"), { target: { value: "2026-12-20" } });
    fireEvent.click(screen.getByRole("button", ADD));
    expect(mutate).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("The last day can't be before the first day.");
  });

  it("lists what is coming, soonest first, and leaves out what is over", () => {
    card([OVER, NEW_YEAR, { from: "2026-12-24", to: "2026-12-26", hours: null }]);
    expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      expect.stringMatching(/Dec 24.*Dec 26, 2026/),
      "Fri, Jan 1, 2027",
    ]);
  });

  it("removes only the one that was pressed", () => {
    card([OVER, NEW_YEAR]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Fri, Jan 1, 2027" }));
    expect(mutate.mock.calls[0][0]).toEqual({ business_hours_exceptions: [OVER] });
  });

  it("tells a member there are none, with nothing to press", () => {
    card([], false);
    expect(screen.queryByText("No closed dates yet.")).not.toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
