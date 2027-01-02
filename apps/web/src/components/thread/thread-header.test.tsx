/** @vitest-environment happy-dom */
import * as dom from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ConversationDetail } from "@/lib/api/types";

import { ThreadHeader } from "./thread-header";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api/conversations", () => ({
  useUpdateConversation: () => ({ mutate: vi.fn(), isPending: false }),
  useMarkConversationUnread: () => ({ mutate: vi.fn(), isPending: false }),
  useMarkConversationRead: () => ({ mutate: vi.fn(), isPending: false }),
  useSnoozeConversation: () => ({ mutate: vi.fn(), isPending: false }),
  useUnsnoozeConversation: () => ({ mutate: vi.fn(), isPending: false }),
  useMuteConversation: () => ({ mutate: vi.fn(), isPending: false }),
  useUnmuteConversation: () => ({ mutate: vi.fn(), isPending: false }),
  useFollowConversation: () => ({ mutate: vi.fn(), isPending: false }),
  useChangeConversationOptOut: () => ({ mutate: vi.fn(), isPending: false }),
}));
const roster = vi.hoisted(() => ({ hasTeammates: true }));
vi.mock("@/lib/api/team", () => ({
  useHasTeammates: () => roster.hasTeammates,
  useMembers: () => ({ data: { data: [{ user_id: "u-2", display_name: "Sam Rivera", role: "member" }] } }),
  useWorkers: () => [{ user_id: "u-2", display_name: "Sam Rivera", role: "member" }],
}));
vi.mock("@/lib/api/blocked-senders", () => ({
  useBlockedSenders: () => ({ data: { data: [] } }),
  useBlockSender: () => ({ mutate: vi.fn(), isPending: false }),
  useUnblockSender: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ companyId: "co-1", userId: "u-1", role: "owner" }),
}));


const CONVERSATION = {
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
} as unknown as ConversationDetail;

function header(conversation: Partial<ConversationDetail> = {}, props: Partial<Parameters<typeof ThreadHeader>[0]> = {}) {
  return (
    <ThreadHeader
      conversation={{ ...CONVERSATION, ...conversation }}
      contact={undefined}
      onOpenPanel={vi.fn()}
      onAddName={vi.fn()}
      {...props}
    />
  );
}

/** The quiet words under the name, without the number a wide screen has room for. */
function underTheName(conversation: Partial<ConversationDetail>) {
  dom.render(header(conversation));
  return dom.screen.getByRole("banner").querySelector("p")?.textContent ?? null;
}

afterEach(() => dom.cleanup());

describe("the conversation's header", () => {
  it("is the name, a way to call, and the menu", () => {
    dom.render(header());
    expect(dom.screen.getByRole("heading", { level: 1, name: "Dana Rivera" })).toBeInstanceOf(Element);
    // The buttons sit together after the name.
    const names = dom.screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"));
    expect(names.slice(-2)).toEqual(["Call Dana Rivera from your business number", "More actions"]);
  });

  it("says nothing under the name when nothing is out of the ordinary", () => {
    expect(underTheName({})).toBeNull();
  });

  it("says whose it is, and nothing when it is nobody's", () => {
    expect(underTheName({})).toBeNull();
    dom.cleanup();
    expect(underTheName({ assigned_user_id: "u-1" })).toBe("Assigned to you");
    dom.cleanup();
    expect(underTheName({ assigned_user_id: "u-2" })).toBe("Assigned to Sam Rivera");
  });

  it("says nothing about whose it is to somebody who works alone", () => {
    roster.hasTeammates = false;
    try {
      expect(underTheName({ assigned_user_id: "u-1" })).toBeNull();
    } finally {
      roster.hasTeammates = true;
    }
  });

  it("says it is closed", () => {
    expect(underTheName({ status: "closed" })).toBe("Closed");
  });

  it("opens what is behind the name, and closes it with the same arrow that leaves", () => {
    const onOpenPanel = vi.fn();
    dom.render(header({}, { onOpenPanel }));
    dom.fireEvent.click(dom.screen.getByRole("button", { name: /^Open Dana Rivera/ }));
    expect(onOpenPanel).toHaveBeenCalledOnce();
    expect(dom.screen.getByRole("link", { name: "Back to inbox" })).toBeInstanceOf(Element);
    dom.cleanup();

    const onBack = vi.fn();
    dom.render(header({}, { onBack }));
    dom.fireEvent.click(dom.screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("asks for a name only when there is none", () => {
    const onAddName = vi.fn();
    dom.render(header({ contact: { ...CONVERSATION.contact, name: null } }, { onAddName }));
    dom.fireEvent.click(dom.screen.getByRole("button", { name: "Add a name" }));
    expect(onAddName).toHaveBeenCalledOnce();
    dom.cleanup();
    dom.render(header({ contact: { ...CONVERSATION.contact, name: null } }, { onAddName: undefined }));
    expect(dom.screen.queryByRole("button", { name: "Add a name" })).toBeNull();
  });

  it("marks an urgent conversation until it is closed", () => {
    const urgent = { emergency_at: "2026-11-01T12:00:00Z", closed_at: null };
    dom.render(header(urgent));
    expect(dom.screen.getByText("Urgent")).toBeInstanceOf(Element);
    dom.cleanup();
    dom.render(header({ ...urgent, closed_at: "2026-11-01T13:00:00Z" }));
    expect(dom.screen.queryByText("Urgent")).toBeNull();
  });
});
