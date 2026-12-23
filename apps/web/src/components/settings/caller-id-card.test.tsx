/** @vitest-environment happy-dom */
/** #193: the name customers see when the business calls. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CompanyView } from "@/lib/api/types";

import { CallerIdCard } from "./caller-id-card";

const { updateMutate } = vi.hoisted(() => ({ updateMutate: vi.fn() }));

vi.mock("@/lib/api/companies", () => ({
  useUpdateCompany: () => ({ mutate: updateMutate, isPending: false }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const HOUR_MS = 60 * 60 * 1000;
const PENDING = "A new name can take up to 3 days to show.";

function company(over: Partial<CompanyView> = {}) {
  return {
    name: "Ace Plumbing & Heating",
    cnam_display_name: null,
    caller_id_effective: "Ace Plumbing He",
    caller_id_lookup: true,
    cnam_submitted_at: null,
    ...over,
  } as CompanyView;
}

/** Opens the editor, types [name] when given, and saves. */
function change(name?: string) {
  fireEvent.click(screen.getByRole("button", { name: "Change" }));
  const input = screen.getByLabelText<HTMLInputElement>("Name customers see when you call");
  if (name !== undefined) fireEvent.change(input, { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}

beforeEach(() => updateMutate.mockReset());
afterEach(cleanup);

describe(CallerIdCard, () => {
  it("starts from the name customers see today and saves in one step", () => {
    render(<CallerIdCard company={company()} canEdit />);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    const input = screen.getByLabelText<HTMLInputElement>("Name customers see when you call");
    expect(input.value).toBe("Ace Plumbing He");
    fireEvent.change(input, { target: { value: "Ace Plumbers" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(updateMutate).toHaveBeenCalledWith(
      { cnam_display_name: "Ace Plumbers" },
      expect.anything(),
    );
  });

  it("goes back to the business name when the box is cleared", () => {
    render(<CallerIdCard company={company({ cnam_display_name: "ACE" })} canEdit />);
    change("");
    expect(updateMutate).toHaveBeenCalledWith({ cnam_display_name: null }, expect.anything());
  });

  it("sends nothing when the name did not change", () => {
    render(<CallerIdCard company={company()} canEdit />);
    change();
    expect(updateMutate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Change" })).toBeInstanceOf(Element);
  });

  it("refuses characters a carrier cannot show, and says which ones work", () => {
    render(<CallerIdCard company={company()} canEdit />);
    change("Ace & Sons");
    expect(updateMutate).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(/only letters, numbers and spaces/i);
  });

  it("says a new name takes days only while it does", () => {
    const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR_MS).toISOString();
    const { rerender } = render(
      <CallerIdCard company={company({ cnam_submitted_at: hoursAgo(1) })} canEdit />,
    );
    expect(screen.getByText(PENDING)).toBeInstanceOf(Element);
    rerender(<CallerIdCard company={company({ cnam_submitted_at: hoursAgo(100) })} canEdit />);
    expect(screen.queryByText(PENDING)).toBeNull();
  });
});
