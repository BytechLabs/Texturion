/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LeadSourcesCard } from "./lead-sources-card";
import { NumberSourceDialog, NumberSourceRow } from "./number-source";
import type * as LeadSources from "@/lib/api/lead-sources";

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

function openList() {
  render(<LeadSourcesCard />);
  fireEvent.click(screen.getByRole("button", { name: /Where customers come from/ }));
}

beforeEach(() => {
  vi.clearAllMocks();
  rows.current = [];
});
afterEach(cleanup);

describe("where customers come from", () => {
  it("adds a usual place in one press and leaves out the ones they have", () => {
    rows.current = [truck, { ...google, archived_at: "2026-11-01T00:00:00Z" }];
    openList();
    expect(screen.queryByRole("button", { name: "Google" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Yard sign" }));
    expect(create.mock.calls[0]?.[0]).toBe("Yard sign");
  });

  it("is one row that names them, and says what they are for while there are none", () => {
    const { rerender } = render(<LeadSourcesCard />);
    expect(screen.getByText(/Add the places you advertise/)).toBeInstanceOf(Element);
    rows.current = [truck, google, homeShow];
    rerender(<LeadSourcesCard />);
    expect(screen.getByText("Truck, Google")).toBeInstanceOf(Element);
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("brings an archived source back", () => {
    rows.current = [truck, homeShow];
    openList();
    expect(screen.queryByText("Home show")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Archived (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "Home show" }));
    fireEvent.click(screen.getByRole("button", { name: "Bring back" }));
    expect(update.mock.calls[0]?.[0]).toEqual({ id: "s3", archived: false });
  });

  it("opens what can be done with a source from its row", () => {
    rows.current = [truck, google];
    openList();
    expect(screen.queryByRole("button", { name: /more actions/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Truck" }));
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    expect(update.mock.calls[0]?.[0]).toEqual({ id: "s1", archived: true });
    expect(screen.getByRole("button", { name: "Google" })).toBeInstanceOf(Element);
  });

  it("renames a source with the cursor in the name", async () => {
    rows.current = [truck];
    openList();
    fireEvent.click(screen.getByRole("button", { name: "Truck" }));
    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    const field = await screen.findByRole("textbox", { name: "Source name" });
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: "Van" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(update.mock.calls[0]?.[0]).toEqual({ id: "s1", name: "Van" }));
  });

  it("keeps a refused name in the field and says why", async () => {
    create.mockRejectedValueOnce(new Error("offline"));
    openList();
    fireEvent.click(screen.getByRole("button", { name: "Other" }));
    const field = screen.getByRole("textbox", { name: "Source name" });
    fireEvent.change(field, { target: { value: "Trade counter" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(field.getAttribute("aria-invalid")).toBe("true"));
    expect((field as HTMLInputElement).value).toBe("Trade counter");
  });
});

describe("where one number's customers come from", () => {
  const row = (numberId: string, isOnlyNumber = false) =>
    render(<NumberSourceRow numberId={numberId} isOnlyNumber={isOnlyNumber} onOpen={vi.fn()} />);

  it("is a figure on the number", () => {
    rows.current = [truck, google];
    row("n2");
    expect(screen.getByRole("button", { name: /Where its customers come from\s*Truck/ })).toBeInstanceOf(
      Element,
    );
    cleanup();
    row("n1");
    expect(screen.getByRole("button").textContent).toContain("Not tracked");
  });

  it("isn't asked about the only number, unless it already has one", () => {
    rows.current = [google];
    row("n1", true);
    expect(screen.queryByRole("button")).toBeNull();
    rows.current = [truck];
    row("n2", true);
    expect(screen.getByRole("button")).toBeInstanceOf(Element);
  });

  it("is chosen from the list, or taken off", () => {
    rows.current = [truck, google];
    render(<NumberSourceDialog numberId="n2" open onOpenChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Google" }));
    fireEvent.click(screen.getByRole("radio", { name: "Not tracked" }));
    expect(setNumberSource.mock.calls.map(([input]) => input)).toEqual([
      { numberId: "n2", sourceId: "s2" },
      { numberId: "n2", sourceId: null },
    ]);
  });

  it("can be a new place, which the number is put on at once", () => {
    create.mockImplementation((_name, options) => options?.onSuccess?.(google));
    render(<NumberSourceDialog numberId="n1" open onOpenChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Google" }));
    expect(setNumberSource.mock.calls[0]?.[0]).toEqual({ numberId: "n1", sourceId: "s2" });
  });
});
