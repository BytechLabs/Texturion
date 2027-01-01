/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FilterBar } from "./filter-bar";
import type { InboxUrlFilters } from "./filter-url";
import { urlFiltersToView } from "./saved-view-filters";

afterEach(cleanup);

const views = vi.hoisted(() => ({ saved: [] as object[] }));
vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({ data: { numbers: [] } }),
}));
vi.mock("@/lib/api/tags", () => ({
  useTags: () => ({ data: { data: [{ id: "t1", name: "Quote sent" }] } }),
}));
const roster = vi.hoisted(() => ({ hasTeammates: true }));
vi.mock("@/lib/api/team", () => ({
  useHasTeammates: () => roster.hasTeammates,
  useMembers: () => ({
    data: {
      data: [
        { user_id: "u1", display_name: "Sam Lee", deactivated_at: null },
        { user_id: "u2", display_name: "Dana Ortiz", deactivated_at: null },
      ],
    },
  }),
}));
vi.mock("@/lib/api/saved-views", () => ({
  useSavedViews: () => ({
    data: { data: views.saved, defaults: { conversations: null, tasks: null } },
  }),
  useSavedViewCounts: () => ({ data: undefined }),
  useCreateSavedView: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useUpdateSavedView: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useDeleteSavedView: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useSetDefaultSavedView: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ role: "owner", userId: "u1" }),
}));

function mountBar(
  filters: InboxUrlFilters,
  props: {
    onChange?: (next: InboxUrlFilters) => void;
    searchOpen?: boolean;
    searchFocusNonce?: number;
    onCloseSearch?: () => void;
  } = {},
) {
  const onChange = props.onChange ?? vi.fn();
  render(
    <FilterBar
      filters={filters}
      onChange={onChange}
      searchOpen={props.searchOpen}
      searchFocusNonce={props.searchFocusNonce}
      onCloseSearch={props.onCloseSearch}
    />,
  );
  return { onChange };
}

describe("FilterBar (#1264 compact top section)", () => {
  it("says what the list shows as its title, with one filter beside it", () => {
    mountBar({ status: "open" });

    expect(screen.getByRole("button", { name: "Conversation status: Open" }).textContent).toBe("Open");
    expect(screen.getByRole("heading", { level: 1, name: "Inbox" })).toBeInstanceOf(Element);
    expect(screen.getByRole("button", { name: "Filter" })).toBeInstanceOf(Element);

    expect(screen.queryByRole("button", { name: "Assignee" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tag" })).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Clear all" })).toBeNull();
  });

  it("exposes assignee, tag, and more filters in one unified popover", () => {
    const { onChange } = mountBar({ status: "open" });

    fireEvent.click(screen.getByRole("button", { name: "Filter" }));

    expect(screen.getByText("Unassigned")).toBeInstanceOf(Element);
    expect(screen.getByText("Dana Ortiz")).toBeInstanceOf(Element);
    expect(screen.getByText("Quote sent")).toBeInstanceOf(Element);
    expect(screen.getByText("Unanswered")).toBeInstanceOf(Element);
    expect(screen.getByText("Unread")).toBeInstanceOf(Element);

    fireEvent.click(screen.getByText("Quote sent"));
    expect(onChange).toHaveBeenCalledWith({ status: "open", tag: "t1" });
  });

  it("renders removable chips and Clear all only when secondary filters are active", () => {
    const { onChange } = mountBar({ status: "open", tag: "t1", unread: true });

    expect(screen.getByRole("button", { name: "Filters: 2 on" })).toBeInstanceOf(Element);
    expect(screen.getByRole("button", { name: "Remove Quote sent filter" })).toBeInstanceOf(Element);
    expect(screen.getByRole("button", { name: "Remove Unread filter" })).toBeInstanceOf(Element);

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(onChange).toHaveBeenCalledWith({});
  });

  it("lets a saved view's name say what is filtered", () => {
    views.saved = [{ id: "v1", name: "Quotes", shared: false, filters: urlFiltersToView({ status: "open", tag: "t1" }) }];
    mountBar({ status: "open", tag: "t1" });
    views.saved = [];

    expect(screen.getByRole("button", { name: "Conversation status: Quotes" }).textContent).toBe("Quotes");
    expect(screen.getByRole("button", { name: "Filter" })).toBeInstanceOf(Element);
    expect(screen.queryByRole("button", { name: "Clear all" })).toBeNull();
  });

  it("offers no assignee to somebody who works alone", () => {
    roster.hasTeammates = false;
    try {
      mountBar({ status: "open" });
      fireEvent.click(screen.getByRole("button", { name: "Filter" }));
      expect(screen.queryByText("Unassigned")).toBeNull();
      expect(screen.getByText("Quote sent")).toBeInstanceOf(Element);
    } finally {
      roster.hasTeammates = true;
    }
  });

  it("omits Mine from the status selector and shows assignee=me as an assignee filter", () => {
    const { onChange } = mountBar({ status: "open", assignee: "me" });

    expect(screen.getByRole("button", { name: "Filters: 1 on" })).toBeInstanceOf(Element);
    const removeChip = screen.getByRole("button", { name: "Remove Sam Lee filter" });
    fireEvent.click(removeChip);
    expect(onChange).toHaveBeenCalledWith({ status: "open" });

    fireEvent.keyDown(screen.getByRole("button", { name: "Conversation status: Open" }), { key: "Enter" });
    expect(screen.getAllByRole("menuitemradio").map((item) => item.textContent)).toEqual(["Open", "All", "Closed"]);
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Closed" }));
    expect(onChange).toHaveBeenLastCalledWith({ status: "closed", assignee: "me" });
  });

  it("shows and focuses search when opened, closes on Escape, and leaves filters out during a search", () => {
    const onCloseSearch = vi.fn();
    mountBar({ status: "open" }, { searchOpen: true, searchFocusNonce: 1, onCloseSearch });

    const input = screen.getByRole("searchbox", { name: "Search conversations and contacts" });
    expect(document.activeElement).toBe(input);

    fireEvent.keyDown(input, { key: "Escape" });
    expect(onCloseSearch).toHaveBeenCalledOnce();

    cleanup();
    mountBar({ status: "open", unread: true, q: "heater" });
    expect(screen.getByRole("searchbox")).toHaveProperty("value", "heater");
    expect(screen.getByRole("heading", { name: "Search" })).toBeInstanceOf(Element);
    expect(screen.queryByRole("button", { name: /Conversation status/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Filter" })).toBeNull();
    expect(screen.queryByText("Unread")).toBeNull();
    expect(screen.queryByRole("button", { name: "Clear all" })).toBeNull();
  });
});
