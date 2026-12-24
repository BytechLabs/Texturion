/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LeadSourcesCard } from "./lead-sources-card";
import type * as LeadSources from "@/lib/api/lead-sources";
import type { PhoneNumberSummary } from "@/lib/api/types";

const { create, update, setNumberSource, rows } = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  setNumberSource: vi.fn(),
  rows: { current: [] as Record<string, unknown>[] },
}));

vi.mock("@/lib/api/lead-sources", async () => {
  const actual = await vi.importActual<typeof LeadSources>("@/lib/api/lead-sources");
  return {
    ...actual,
    useLeadSources: () => ({ data: { data: rows.current } }),
    useCreateLeadSource: () => ({ isPending: false, mutate: create, mutateAsync: create }),
    useUpdateLeadSource: () => ({ mutate: update, mutateAsync: update }),
    useSetNumberLeadSource: () => ({ mutate: setNumberSource }),
  };
});
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const truck = { id: "s1", name: "Truck", archived_at: null, number_ids: ["n2"] };
const google = { id: "s2", name: "Google", archived_at: null, number_ids: [] };
const homeShow = { id: "s3", name: "Home show", archived_at: "2026-11-01T00:00:00Z", number_ids: [] };

function number(id: string, label: string) {
  return { id, label, number_e164: "+14155550100", status: "active" } as PhoneNumberSummary;
}
const twoNumbers = [number("n1", "Main line"), number("n2", "Truck line")];

beforeEach(() => {
  vi.clearAllMocks();
  rows.current = [];
});
afterEach(cleanup);

describe("where customers come from", () => {
  it("adds a usual place in one press and leaves out the ones they have", () => {
    rows.current = [truck, { ...google, archived_at: "2026-11-01T00:00:00Z" }];
    render(<LeadSourcesCard numbers={twoNumbers} canEdit />);
    expect(screen.queryByRole("button", { name: "Google" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Yard sign" }));
    expect(create.mock.calls[0]?.[0]).toBe("Yard sign");
  });

  it("asks which source each number is on once there is one to choose", () => {
    const { rerender } = render(<LeadSourcesCard numbers={twoNumbers} canEdit />);
    expect(screen.queryByRole("combobox")).toBeNull();
    rows.current = [truck, google];
    rerender(<LeadSourcesCard numbers={twoNumbers} canEdit />);
    expect(screen.getAllByRole("combobox").map((field) => field.textContent)).toEqual([
      "Not tracked",
      "Truck",
    ]);
  });

  it("asks nothing about the only number a business has", () => {
    rows.current = [{ ...truck, number_ids: [] }];
    render(<LeadSourcesCard numbers={[number("n1", "Main line")]} canEdit />);
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("brings an archived source back", () => {
    rows.current = [truck, homeShow];
    render(<LeadSourcesCard numbers={twoNumbers} canEdit />);
    expect(screen.queryByText("Home show")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Archived (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "Bring back" }));
    expect(update.mock.calls[0]?.[0]).toEqual({ id: "s3", archived: false });
  });

  it("keeps a refused name in the field and says why", async () => {
    create.mockRejectedValueOnce(new Error("offline"));
    render(<LeadSourcesCard numbers={twoNumbers} canEdit />);
    fireEvent.click(screen.getByRole("button", { name: "Other" }));
    const field = screen.getByRole("textbox", { name: "Source name" });
    fireEvent.change(field, { target: { value: "Trade counter" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(field.getAttribute("aria-invalid")).toBe("true"));
    expect((field as HTMLInputElement).value).toBe("Trade counter");
  });

  it("shows a member the list and nothing to change", () => {
    rows.current = [truck];
    render(<LeadSourcesCard numbers={twoNumbers} canEdit={false} />);
    expect(screen.getByText("Truck")).toBeInstanceOf(Element);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});
