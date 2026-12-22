/**
 * @vitest-environment happy-dom
 *
 * A complete area code is already an answer. It used to empty the list until
 * its own suggestion was tapped as well.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NumberPicker } from "./number-picker";

const { search } = vi.hoisted(() => ({ search: vi.fn() }));

vi.mock("@/lib/api/numbers", () => ({
  useAvailableNumbers: (filters: { areaCode: string | null }) => {
    search(filters.areaCode);
    return {
      data: {
        data: [{ phone_number: "+14155550123", region: "San Francisco", features: ["sms"] }],
        masked: false,
        best_effort_exhausted: false,
      },
      isPending: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    };
  },
}));

function type(code: string) {
  fireEvent.change(screen.getByLabelText("Area code (optional)"), { target: { value: code } });
}

describe("typing an area code", () => {
  beforeEach(() => {
    search.mockReset();
    render(<NumberPicker country="US" onSelect={vi.fn()} />);
  });
  afterEach(cleanup);

  it("searches as soon as the code is complete, and keeps the field", () => {
    type("41");
    expect(screen.queryByText("San Francisco")).toBeNull();

    type("415");
    expect(search).toHaveBeenLastCalledWith("415");
    expect(screen.getByRole("status").textContent).toBe("(415) · California");
    expect(screen.queryByText("San Francisco")).not.toBeNull();
    expect((screen.getByLabelText("Area code (optional)") as HTMLInputElement).value).toBe("415");
  });

  it("searches everywhere again once the field is cleared", () => {
    type("415");
    type("");
    expect(search).toHaveBeenLastCalledWith(null);
  });

  it("says so when the code is not in this country", () => {
    type("416");
    expect(search).toHaveBeenLastCalledWith(null);
    expect(screen.queryByText("San Francisco")).toBeNull();
  });
});
