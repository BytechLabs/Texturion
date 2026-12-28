/**
 * @vitest-environment happy-dom
 *
 * Picking conversations starts from the header's menu, a press on a row then picks
 * it, and the X ends it.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { InboxDisplayItems } from "./display-menu";
import { InboxPane } from "./inbox-pane";

const state = vi.hoisted(() => ({ names: ["Dana", "Sam"] }));
const nav = vi.hoisted(() => ({ search: "", push: vi.fn(), replace: vi.fn() }));
const onCompactChange = vi.fn();

vi.mock("next/navigation", () => ({
  useParams: () => ({}),
  usePathname: () => "/inbox",
  useRouter: () => nav,
  useSearchParams: () => new URLSearchParams(nav.search),
}));
// happy-dom gives the list no height, so the real one draws no rows.
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count, getItemKey }: { count: number; getItemKey: (index: number) => React.Key }) => ({
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({ index, key: getItemKey(index), start: index * 80 })),
    getTotalSize: () => count * 80,
    measureElement: () => undefined,
    scrollToIndex: () => undefined,
  }),
}));
vi.mock("@/lib/api/client", () => ({
  apiFetch: async (path: string, options?: unknown) => ({
    data:
      path === "/v1/conversations" && !JSON.stringify(options ?? {}).includes("pinned")
        ? state.names.map((name) => ({
            id: `c-${name}`,
            contact_id: `p-${name}`,
            status: "open",
            pinned_at: null,
            assigned_user_id: null,
            last_message_at: "2026-11-17T20:00:00.000Z",
            contact: { id: `p-${name}`, name, phone_e164: "+16135550100" },
            tags: [],
            unread: false,
            last_message: null,
          }))
        : [],
    next_cursor: null,
    defaults: {},
  }),
}));
vi.mock("@/lib/company/provider", () => ({
  useCompanyId: () => "c-1",
  useActiveCompany: () => ({ companyId: "c-1", role: "owner", userId: "u1" }),
}));
vi.mock("@/components/shell/phone-line", () => ({ usePhoneLine: () => ({ selected: null, select: vi.fn() }) }));
vi.mock("@/components/shell/conversations-navigation", () => ({ ConversationsNavigation: () => null }));
vi.mock("@/components/thread/conversation-actions", () => ({
  useConversationActions: () => ({ actions: [], dialogs: null }),
}));
// The header's own controls have a test of their own.
vi.mock("./filter-bar", () => ({
  FilterBar: ({ menu, primary, picking }: { menu: React.ReactNode; primary: React.ReactNode; picking: boolean }) => (
    <div style={picking ? { visibility: "hidden" } : undefined}>{menu}{primary}</div>
  ),
}));
vi.mock("./getting-started-card", () => ({ GettingStartedCard: () => null }));
vi.mock("./search-results", () => ({ SearchResults: () => <p>Results</p> }));
vi.mock("./empty-states", () => ({
  ActivationEmptyState: () => <p>No conversations</p>,
  FilteredEmptyState: () => null,
  InboxListSkeleton: () => null,
}));

const client = new QueryClient();

beforeEach(() => {
  client.clear();
  state.names = ["Dana", "Sam"];
  nav.search = "";
  nav.push.mockReset();
  onCompactChange.mockReset();
});
afterEach(cleanup);

const page = () => (
  <QueryClientProvider client={client}>
    <InboxPane
      compact={false}
      displayItems={
        <InboxDisplayItems compact={false} onCompactChange={onCompactChange} fullList={false} onFullListChange={vi.fn()} />
      }
    />
  </QueryClientProvider>
);

const openMenu = (name = "More actions for Inbox") =>
  fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
const box = (name: string) => screen.getByRole("checkbox", { name: `Select conversation with ${name}` });
const isPicked = (name: string) => box(name).getAttribute("aria-checked") === "true";

async function startPicking() {
  await screen.findByRole("link", { name: /Dana/ });
  openMenu();
  fireEvent.click(await screen.findByRole("menuitem", { name: "Select conversations" }));
  return screen.findByRole("button", { name: "Clear selection" });
}

it("starts from the header's menu with nothing picked, and the X gives the header back", async () => {
  render(page());
  const leave = await startPicking();
  await waitFor(() => expect(document.activeElement).toBe(leave));
  const bar = within(leave.closest<HTMLElement>("[data-slot=selection-bar]")!);
  expect(bar.getByText("0 selected")).toBeDefined();
  expect(bar.getByRole<HTMLButtonElement>("button", { name: "Close" }).disabled).toBe(true);
  expect(screen.queryByRole("link", { name: "New text" })).toBeNull();

  openMenu("More actions");
  const items = await screen.findAllByRole("menuitem");
  expect(items.map((item) => item.textContent)).toEqual(["Select all 2 loaded"]);
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });

  fireEvent.click(leave);
  expect(screen.queryByText("0 selected")).toBeNull();
  expect(screen.getByRole("link", { name: "New text" })).toBeDefined();
});

it("a press on a row picks it and lets it go, and picking goes on", async () => {
  render(page());
  await startPicking();
  const dana = screen.getByRole("link", { name: /Dana/ });
  expect(fireEvent.click(dana)).toBe(false);
  expect(isPicked("Dana")).toBe(true);
  expect(isPicked("Sam")).toBe(false);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Close" }).disabled).toBe(false);
  fireEvent.click(dana);
  expect(screen.getByText("0 selected")).toBeDefined();
  expect(nav.push).not.toHaveBeenCalled();
});

it("a tick on one row still starts picking", async () => {
  render(page());
  await screen.findByRole("link", { name: /Dana/ });
  fireEvent.click(box("Dana"));
  expect(screen.getByText("1 selected")).toBeDefined();
});

it("a search ends picking, and its results can't be picked", async () => {
  const view = render(page());
  await startPicking();
  nav.search = "q=faucet";
  view.rerender(page());
  expect(screen.getByText("Results")).toBeDefined();
  openMenu();
  expect((await screen.findByRole("menuitem", { name: "Select conversations" })).getAttribute("aria-disabled")).toBe("true");
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  nav.search = "";
  view.rerender(page());
  await screen.findByRole("link", { name: /Dana/ });
  expect(screen.queryByText("0 selected")).toBeNull();
});

it("another list starts with nothing picked", async () => {
  const view = render(page());
  await screen.findByRole("link", { name: /Dana/ });
  fireEvent.click(box("Dana"));
  nav.search = "status=closed";
  view.rerender(page());
  await screen.findByRole("link", { name: /Dana/ });
  expect(screen.queryByText("1 selected")).toBeNull();
  expect(isPicked("Dana")).toBe(false);
});

it("has nothing to pick in an empty inbox, and still changes how the list is drawn", async () => {
  state.names = [];
  render(page());
  await screen.findByText("No conversations");
  openMenu();
  expect((await screen.findByRole("menuitem", { name: "Select conversations" })).getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(screen.getByRole("menuitemradio", { name: "Compact" }));
  expect(onCompactChange).toHaveBeenCalledWith(true);
});
