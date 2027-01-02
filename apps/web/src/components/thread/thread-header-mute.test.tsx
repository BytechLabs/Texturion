/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ConversationDetail } from "@/lib/api/types";

import { ThreadHeader } from "./thread-header";

afterEach(cleanup);

const muteMutate = vi.fn();
const unmuteMutate = vi.fn();
const followMutate = vi.fn();

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api/conversations", () => ({
  useUpdateConversation: () => ({ mutate: vi.fn(), isPending: false }),
  useMarkConversationUnread: () => ({ mutate: vi.fn(), isPending: false }),
  useMarkConversationRead: () => ({ mutate: vi.fn(), isPending: false }),
  useSnoozeConversation: () => ({ mutate: vi.fn(), isPending: false }),
  useUnsnoozeConversation: () => ({ mutate: vi.fn(), isPending: false }),
  useMuteConversation: () => ({ mutateAsync: muteMutate, isPending: false }),
  useUnmuteConversation: () => ({ mutateAsync: unmuteMutate, isPending: false }),
  useFollowConversation: () => ({ mutateAsync: followMutate, isPending: false }),
  useChangeConversationOptOut: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/api/team", () => ({
  useMembers: () => ({ data: { data: [] } }),
  useWorkers: () => [],
  useHasTeammates: () => true,
}));
vi.mock("@/lib/api/blocked-senders", () => ({
  useBlockedSenders: () => ({ data: { data: [] } }),
  useBlockSender: () => ({ mutate: vi.fn(), isPending: false }),
  useUnblockSender: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ companyId: "co-1", userId: "u-1", role: "member" }),
}));


function conversation(extra: Record<string, unknown> = {}) {
  return {
    id: "conv-1",
    company_id: "co-1",
    contact_id: "ct-1",
    phone_number_id: "num-1",
    status: "open",
    is_spam: false,
    assigned_user_id: null,
    pinned_at: null,
    snoozed_until: null,
    snooze_kind: null,
    viewer_level: "text",
    contact: {
      id: "ct-1",
      name: "Dana Rivera",
      phone_e164: "+12125550123",
      address: null,
      notes: null,
      consent_source: null,
      consent_at: null,
      deleted_at: null,
    },
    tags: [],
    messages: { data: [], next_cursor: null },
    destination_clock: null,
    ...extra,
  } as unknown as ConversationDetail;
}

function renderHeader(extra: Record<string, unknown> = {}) {
  return render(
    <ThreadHeader
      conversation={conversation(extra)}
      contact={undefined}
      onOpenPanel={vi.fn()}
      onAddName={vi.fn()}
    />,
  );
}

function openOverflow() {
  fireEvent.pointerDown(screen.getByLabelText("More actions"), {
    button: 0,
    ctrlKey: false,
  });
}

beforeEach(() => {
  muteMutate.mockReset().mockResolvedValue({});
  unmuteMutate.mockReset().mockResolvedValue({});
  followMutate.mockReset().mockResolvedValue({});
});

describe("ThreadHeader mute and follow", () => {
  it("offers Follow on a colleague's thread, and follows it", () => {
    renderHeader({ assigned_user_id: "u-2" });
    openOverflow();
    fireEvent.click(screen.getByText("Follow conversation"));
    expect(followMutate.mock.calls[0][0]).toEqual({
      conversationId: "conv-1",
      follow: true,
    });
  });

  it("says a followed thread is followed, and offers Stop following", () => {
    renderHeader({ followed: true });
    expect(screen.queryByText("Following")).not.toBeNull();
    openOverflow();
    fireEvent.keyDown(screen.getByText("Mute notifications"), { key: "ArrowRight" });
    fireEvent.click(screen.getByText("Stop following"));
    expect(followMutate.mock.calls[0][0]).toEqual({
      conversationId: "conv-1",
      follow: false,
    });
  });

  it("leaves out Following where it changes nothing", () => {
    renderHeader({ followed: true, muted: true });
    expect(screen.queryByText("Following")).toBeNull();
    expect(screen.queryByText("Muted")).not.toBeNull();
  });

  it("shows no muted mark on an ordinary thread", () => {
    renderHeader();
    expect(screen.queryByTitle("Muted")).toBeNull();
  });

  it("marks a muted thread and offers Unmute instead of the durations", () => {
    renderHeader({ muted: true, muted_until: null });
    expect(screen.getByText("Muted")).toBeInstanceOf(Element);
    openOverflow();
    expect(screen.queryByText("Mute notifications")).toBeNull();
    fireEvent.click(screen.getByText("Unmute notifications"));
    expect(unmuteMutate.mock.calls[0][0]).toEqual({ conversationId: "conv-1" });
  });

  it("offers the Mute submenu on an unmuted thread", () => {
    renderHeader();
    openOverflow();
    expect(screen.getByText("Mute notifications")).toBeInstanceOf(Element);
    expect(screen.queryByText("Unmute notifications")).toBeNull();
    expect(screen.queryByText("Follow conversation")).toBeNull();
  });
});
