/**
 * @vitest-environment happy-dom
 *
 * What a list shows, as its title: its queues, then the saved views. Saving is
 * offered only when the filters on screen match no saved view and something is
 * filtered.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ListShownPicker } from "./list-shown-picker";

const { rows, useSavedViewCounts } = vi.hoisted(() => ({
  rows: { current: [] as { id: string; name: string; shared: boolean; filters: object }[] },
  useSavedViewCounts: vi.fn<
    (surface: string, ids: string[], enabled: boolean) => { data: undefined }
  >(() => ({ data: undefined })),
}));

const roster = vi.hoisted(() => ({ hasTeammates: true }));
vi.mock("@/lib/api/team", () => ({ useHasTeammates: () => roster.hasTeammates }));
vi.mock("@/lib/api/saved-views", () => ({
  useSavedViews: () => ({
    data: { data: rows.current, defaults: { conversations: null, tasks: null } },
  }),
  useSavedViewCounts,
  useCreateSavedView: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useUpdateSavedView: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useDeleteSavedView: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useSetDefaultSavedView: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: "owner", userId: "u1" }),
}));


beforeEach(() => {
  rows.current = [];
  useSavedViewCounts.mockClear();
});
afterEach(cleanup);

function mountMenu(props: { current?: string; hasFilters?: boolean; onApply?: () => void; onQueue?: () => void } = {}) {
  render(
    <ListShownPicker
      surface="conversations"
      name="Conversation status"
      queues={[{ id: "open", label: "Open" }, { id: "all", label: "All" }]}
      queue="open"
      onQueue={props.onQueue ?? (() => {})}
      isCurrent={(filters) => (filters as { id?: string }).id === props.current}
      onApply={props.onApply ?? (() => {})}
      currentFilters={() => ({})}
      suggestName={() => "Open"}
      hasFilters={props.hasFilters ?? true}
      saveDescription=""
      shareNote="Everyone on the crew can apply this view."
    />,
  );
}

function open(props: Parameters<typeof mountMenu>[0] = {}) {
  mountMenu(props);
  fireEvent.keyDown(screen.getByRole("button"), { key: "ArrowDown" });
}

/** Whether the latest render asked for the badges. */
const countsWanted = () => useSavedViewCounts.mock.lastCall?.[2];

describe(ListShownPicker, () => {
  it("SV-1: filters that match no view can be saved", () => {
    open();
    expect(screen.getByRole("menuitem", { name: "Save these filters" })).toBeInstanceOf(Element);
  });

  it("associates the share checkbox with its label and note", async () => {
    open();
    fireEvent.click(screen.getByRole("menuitem", { name: "Save these filters" }));
    const checkbox = await screen.findByRole("checkbox", {
      name: "Share it with the crew",
      description: "Everyone on the crew can apply this view.",
    });
    expect(screen.getByText("Share it with the crew").closest("label")).toHaveProperty(
      "control",
      checkbox,
    );
    fireEvent.click(checkbox);
    expect(checkbox.getAttribute("aria-checked")).toBe("true");
  });

  it("has nobody to share with for somebody who works alone", async () => {
    roster.hasTeammates = false;
    try {
      open();
      fireEvent.click(screen.getByRole("menuitem", { name: "Save these filters" }));
      await screen.findByRole("dialog");
      expect(screen.queryByRole("checkbox")).toBeNull();
    } finally {
      roster.hasTeammates = true;
    }
  });

  it("SV-2: filters that are already a view are not saved twice", () => {
    rows.current = [{ id: "v1", name: "Quote sent", shared: false, filters: { id: "v1" } }];
    open({ current: "v1" });
    expect(screen.queryByRole("menuitem", { name: "Save these filters" })).toBeNull();
    expect(screen.getByRole("menuitem", { name: "Manage views" })).toBeInstanceOf(Element);
  });

  it("SV-3: nothing filtered means nothing to save", () => {
    open({ hasFilters: false });
    expect(screen.queryByRole("menuitem", { name: "Save these filters" })).toBeNull();
    expect(screen.queryByRole("menuitem")).toBeNull();
    expect(screen.getAllByRole("menuitemradio").map((item) => item.textContent)).toEqual(["Open", "All"]);
  });

  it("is titled by the view that is on, and says so when a queue takes its place", () => {
    rows.current = [{ id: "v1", name: "Quote sent", shared: false, filters: { id: "v1" } }];
    const onQueue = vi.fn();
    open({ current: "v1", onQueue });
    expect(screen.getByText("Quote sent", { selector: "button *" })).toBeInstanceOf(Element);
    expect(screen.getByRole("menuitemradio", { name: "Quote sent" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("menuitemradio", { name: "Open" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByRole("menuitemradio", { name: "All" }));
    expect(onQueue).toHaveBeenCalledWith("all", true);
  });

  it("SV-4: one click applies a view", () => {
    rows.current = [{ id: "v1", name: "Quote sent", shared: false, filters: { id: "v1" } }];
    const onApply = vi.fn();
    open({ onApply });
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Quote sent/ }));
    expect(onApply).toHaveBeenCalledWith({ id: "v1" });
  });

  it("SV-5: a closed menu nobody is reaching for asks for no badges", () => {
    rows.current = [{ id: "v1", name: "Quote sent", shared: false, filters: { id: "v1" } }];
    mountMenu();
    expect(useSavedViewCounts).toHaveBeenCalled();
    for (const { 2: enabled } of useSavedViewCounts.mock.calls) {
      expect(enabled).toBe(false);
    }
  });

  it("SV-6: pointing at the trigger asks for the badges, leaving stops asking", () => {
    rows.current = [{ id: "v1", name: "Quote sent", shared: false, filters: { id: "v1" } }];
    mountMenu();
    const trigger = screen.getByRole("button");
    fireEvent.pointerEnter(trigger);
    expect(countsWanted()).toBe(true);
    fireEvent.pointerLeave(trigger);
    expect(countsWanted()).toBe(false);
  });

  it("SV-7: focusing the trigger asks for the badges", () => {
    rows.current = [{ id: "v1", name: "Quote sent", shared: false, filters: { id: "v1" } }];
    mountMenu();
    fireEvent.focus(screen.getByRole("button"));
    expect(countsWanted()).toBe(true);
  });

  it("SV-8: an open menu asks for the badges", () => {
    rows.current = [{ id: "v1", name: "Quote sent", shared: false, filters: { id: "v1" } }];
    open();
    expect(screen.getByRole("menuitemradio", { name: /Quote sent/ })).toBeInstanceOf(Element);
    expect(countsWanted()).toBe(true);
  });
});
