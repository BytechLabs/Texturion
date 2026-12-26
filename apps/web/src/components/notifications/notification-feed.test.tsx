/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { NotificationItem } from "@/lib/api/types";
import { NotificationFeed } from "./notification-bell";

const state = vi.hoisted(() => ({
  items: [] as unknown[],
  count: 0,
  markRead: vi.fn(),
  push: vi.fn(),
}));

vi.mock("@/lib/push/use-push-subscription", () => ({
  usePushSubscription: () => ({ phase: "subscribed" }),
}));
vi.mock("@/lib/api/notifications", () => ({
  useNotificationsFeed: () => ({
    isPending: false,
    isError: false,
    data: { pages: [{ data: state.items, next_cursor: null }], pageParams: [undefined] },
  }),
  useNotificationsUnreadCount: () => ({ data: { count: state.count } }),
  useMarkAllNotificationsRead: () => ({ mutate: vi.fn(), isPending: false }),
  useMarkNotificationsRead: () => ({ mutate: state.markRead, isPending: false }),
}));
vi.mock("@/lib/realtime/for-you-notifications", () => ({
  useForYouNotificationsRealtime: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: state.push }) }));

function text(id: string, unread: boolean): NotificationItem {
  return {
    id,
    type: "inbound_message",
    conversation_id: "thread-1",
    message_id: `m-${id}`,
    task_id: null,
    contact: { id: "c", name: "Aaron Whitfield", phone_e164: "+14155550101" },
    created_at: "2026-03-10T15:00:00Z",
    unread,
  };
}

beforeEach(() => {
  state.items = [];
  state.count = 0;
  state.markRead.mockReset();
  state.push.mockReset();
});
afterEach(cleanup);

const show = () => render(<NotificationFeed active onNavigate={vi.fn()} />);

describe(NotificationFeed, () => {
  it("shows a conversation's texts as one row, and reads the unread ones when it opens", () => {
    state.items = [text("1", true), text("2", true), text("3", false)];
    show();
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /3 new messages from Aaron Whitfield/ }));
    expect(state.markRead.mock.calls[0][0].map(({ id }: { id: string }) => id)).toEqual(["1", "2"]);
    expect(state.push).toHaveBeenCalledWith(expect.stringContaining("thread-1"));
  });

  it("keeps today's words for one text", () => {
    state.items = [text("1", false)];
    show();
    expect(screen.getByText("New message from Aaron Whitfield")).toBeDefined();
  });

  it("offers Mark all read only while something is unread, and keeps its space", () => {
    show();
    expect(screen.getByText("Mark all read").className).toContain("invisible");
    cleanup();
    state.count = 2;
    show();
    expect(screen.getByText("Mark all read").className).not.toContain("invisible");
  });

  it("leaves out its title, and an empty line with it, where the page has it already", () => {
    const { rerender } = render(<NotificationFeed active hasTitle={false} onNavigate={vi.fn()} />);
    expect(screen.queryByText("Notifications")).toBeNull();
    expect(screen.queryByText("Mark all read")).toBeNull();

    state.count = 1;
    rerender(<NotificationFeed active hasTitle={false} onNavigate={vi.fn()} />);
    expect(screen.getByText("Mark all read").className).not.toContain("invisible");
    state.count = 0;
    rerender(<NotificationFeed active hasTitle={false} onNavigate={vi.fn()} />);
    expect(screen.getByText("Mark all read").className).toContain("invisible");
  });
});
