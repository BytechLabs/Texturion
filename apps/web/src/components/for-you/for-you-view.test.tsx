/**
 * @vitest-environment happy-dom
 *
 * D262: For you is one list of what needs this member today, then one line for
 * each thing worth a look, which opens where it stands. The arranged page
 * (#736) still puts a panel where somebody wants it.
 */
import { DEFAULT_DASHBOARD_LAYOUT } from "@loonext/shared";
import type { DashboardLayout } from "@loonext/shared";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dayKey } from "@/components/tasks/day-keys";
import type { CalendarAttentionItem } from "@/lib/api/calendar";
import type { Call, ConversationSnippet, ForYou, ForYouTask, SpamReviewItem } from "@/lib/api/types";
import { ForYouView } from "./for-you-view";
import { forgetPanels } from "./section";

// Hoisted mock state the hooks read; tests seed it before rendering.
const state: {
  forYou: ForYou;
  calls: Call[];
  spamReview: SpamReviewItem[];
  scheduleDecisions: CalendarAttentionItem[];
  /** #540: the panels this member has put away. */
  hidden: string[];
  /** The one answer that gives the response time a line without its whole report. */
  responseFailed?: boolean;
  /** #736: the member's arranged page, or undefined for the default. */
  layout?: DashboardLayout | null;
  /** The page's first request has not answered yet. */
  pending?: boolean;
  /** Wide enough for the lines to stand beside the list. */
  computer?: boolean;
  lines?: { id: string; name: string; number: string }[];
  /** Times customers were texted for a visit. */
  offers?: unknown[];
} = {
  forYou: { waiting_on_you: [], my_tasks: [], triage: null },
  calls: [],
  spamReview: [],
  scheduleDecisions: [],
  hidden: [],
};

/** What was pressed came to this. */
const world = vi.hoisted(() => ({
  went: [] as string[],
  changed: [] as unknown[],
  saved: [] as unknown[],
  asked: [] as (string | undefined)[],
  hasTeammates: true,
}));

// #416: deliberately a plain MEMBER, not an owner. Before #416 this flip
// alone would have hidden the unassigned queue from every test below it — the
// view read the role and gated on it. Nothing here reads the role now, which
// is the fix, and pinning the mock to the LEAST privileged role is what keeps
// a future role gate from being reintroduced unnoticed.
vi.mock("@/lib/company/provider", () => ({
  useActiveCompany: () => ({ companyId: "co-1", role: "member" }),
  // #239: the response-time panel resolves the company for its own query.
  useCompanyId: () => "co-1",
}));
vi.mock("@/lib/api/team", () => ({ useHasTeammates: () => world.hasTeammates }));
vi.mock("@/lib/api/calendar", () => ({
  useCalendarAttention: () => ({ data: { attention: state.scheduleDecisions } }),
  useResolveCalendarAttention: () => ({ isPending: false, mutate: vi.fn() }),
}));
// #239: the panel is part of this surface now, but it is not what these tests
// are about — they assert the queue's anatomy. Stubbed to its "nothing to
// measure yet" state so it renders deterministically and adds no rows that could
// be mistaken for queue items. Its own copy is covered by
// response-time-card.test.ts.
vi.mock("@/lib/api/reports", () => ({
  useResponseTime: () => ({
    data: undefined,
    isPending: !state.responseFailed,
    isError: state.responseFailed === true,
    refetch: vi.fn(),
  }),
  // #354: this view now also mounts the pipeline panel. Loaded-with-no-data,
  // so the panel renders nothing and these assertions stay about the queue.
  usePipelineReport: () => ({ data: undefined, isLoading: false }),
  // #313: and the satisfaction panel. Pending, like the response time above —
  // it renders nothing and these assertions stay about the queue.
  useSatisfaction: () => ({
    data: undefined,
    isPending: true,
    isError: false,
    refetch: vi.fn(),
  }),
  useLeadSourceReport: () => ({ isLoading: false, data: null }),
}));
vi.mock("@/components/blocked/block-number", () => ({
  useBlockedNumber: (e164: string | null) => ({ blocked: e164 === "+14155560188" ? { id: "b1" } : undefined }),
}));
vi.mock("@/lib/api/for-you", () => ({
  useForYou: (lineId?: string) => {
    world.asked.push(lineId);
    return {
      data: state.pending ? undefined : state.forYou,
      isPending: state.pending ?? false,
      isError: false,
      refetch: vi.fn(),
    };
  },
  useCompleteForYouTask: () => ({ isPending: false, mutate: vi.fn() }),
  useFinishReminder: () => ({ mutate: (change: unknown) => world.changed.push(change) }),
  // #342: the spam-review strip. Empty by default so every existing case
  // still describes the queue alone; `state.spamReview` fills it.
  useSpamReview: () => ({ data: { data: state.spamReview } }),
}));
// The strip's two buttons act through the shared conversation mutation. Mocked
// rather than let through, because the real module validates public env at
// import time and this suite has none.
// #310: the waiting-room card reads the company view. Mocked here for the same
// reason the others are — importing the real hook pulls the API client's
// module-level env validation into a test about queue rendering.
vi.mock("@/lib/api/companies", () => ({
  useCompany: () => ({ data: undefined }),
  useUpdateCompany: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/api/me-company", () => ({
  useMeCompany: () => ({ data: undefined }),
  // #540: the customise preference, driven from `state` so the tests below can
  // assert that a panel a member put away actually stays off the screen.
  useHiddenPanels: () => state.hidden,
  useSetHiddenPanels: () => ({ mutate: vi.fn(), isError: false }),
  // #736: the default layout unless a test arranges one.
  useDashboardLayout: () => state.layout ?? null,
  useSetDashboardLayout: () => ({ mutate: (next: DashboardLayout | null) => world.saved.push(next), isError: false }),
}));

vi.mock("@/lib/use-is-xl", () => ({ useIsXl: () => state.computer ?? false }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: (path: string) => world.went.push(path) }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/components/shell/phone-line", () => ({ usePhoneLine: () => ({ lines: state.lines ?? [] }) }));
vi.mock("@/lib/api/conversations", () => ({
  useUpdateConversation: () => ({ isPending: false, mutate: (change: unknown) => world.changed.push(change) }),
}));
// #287: the landing screen now carries the outstanding-quotes queue, which
// reads through react-query like every other list here. Empty for this suite —
// what it asserts is the follow-up section, and a second live query would only
// add a QueryClient this file has never needed.
vi.mock("@/lib/api/payments", () => ({
  useMoneyOwed: () => ({ data: { data: [], total: 0, totals: [] } }),
  useChangePayment: () => ({ mutate: vi.fn(), isPending: false }),
  useRecordPayment: () => ({ mutate: vi.fn(), isPending: false }),
  useStripeDashboardLink: () => ({ mutateAsync: vi.fn(), isPending: false }),
  usePayoutAccount: () => ({ data: undefined }),
}));
vi.mock("@/lib/api/quotes", () => ({
  useOutstandingQuotes: () => ({ data: { data: [] } }),
  useRemindAboutQuote: () => ({ mutate: vi.fn(), isPending: false }),
  useQuoteDecision: () => ({ mutate: vi.fn(), isPending: false }),
  useSettleQuote: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/lib/api/messages", () => ({ useRetryMessage: () => ({ mutate: vi.fn(), isPending: false }) }));

vi.mock("@/lib/api/visit-offers", async (actual) => ({ ...(await actual<object>()), useVisitOffers: () => state.offers ?? [] }));
vi.mock("@/lib/api/calls", () => ({
  useCalls: () => ({
    data: { pages: [{ data: state.calls, next_cursor: null }] },
    isPending: false,
    isError: false,
  }),
}));
// #288: the referral ask reads a moment the server decides. Stubbed to "not
// now" for the whole suite — this file is about the queue, and a card that only
// appears for a workspace with a month of real traffic behind it has nothing to
// say about any of these cases. The one test that cares asserts it directly, in
// referral-ask.test.tsx.
vi.mock("@/lib/api/billing", () => ({
  useReferralMoment: () => ({ data: { ask: false, refusal: "too_new" } }),
  useReferrals: () => ({ data: undefined }),
  useDismissReferralAsk: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/components/notifications/notification-bell", () => ({
  NotificationBell: () => null,
}));
vi.mock("@/components/tasks/use-task-drawer", () => ({
  useTaskDrawer: () => ({ openTask: (id: string) => world.went.push(`task ${id}`) }),
}));


function call(overrides: Partial<Call> = {}): Call {
  return {
    id: "call-1",
    call_session_id: "sess-call-1",
    direction: "inbound",
    caller_e164: "+16135551000",
    contact_id: "ct-1",
    contact_name: "Dana Roofer",
    caller_name: null,
    phone_number_id: "pn-1",
    conversation_id: "conv-1",
    outcome: "missed",
    forward_seconds: 0,
    screening_result: null,
    stir_attestation: null,
    voicemail_seconds: null,
    voicemail_transcript: null,
    voicemail_intake: null,
    answered_by_user_id: null,
    answered_by_name: null,
    started_at: new Date().toISOString(),
    ...overrides,
  };
}

function queue(overrides: Partial<ForYou> = {}): ForYou {
  return { waiting_on_you: [], my_tasks: [], triage: null, ...overrides };
}

const said = (over: Partial<ConversationSnippet> = {}): ConversationSnippet => ({
  id: "m-1",
  direction: "inbound",
  body: "Water is coming through the ceiling",
  created_at: new Date().toISOString(),
  has_attachments: false,
  attachment_count: 0,
  attachment_kind: null,
  ...over,
});

const waitingItem = {
  conversation_id: "conv-w",
  status: "open",
  contact: { id: "ct-w", name: "Wendy Lead", phone_e164: "+16135550111" },
  assigned_user_id: null,
  last_message_at: new Date().toISOString(),
  unread: true,
  has_overdue_task: false,
  urgency: 1,
} as ForYou["waiting_on_you"][number];

const followUpItem = {
  conversation_id: "conv-f",
  status: "waiting",
  contact: { id: "ct-f", name: "Frank Quote", phone_e164: "+16135550222" },
  last_message_at: new Date().toISOString(),
  unread: false,
  due_at: new Date(Date.now() - 3_600_000).toISOString(),
  note: "chase the quote",
} as NonNullable<ForYou["follow_ups"]>[number];

function task(over: Partial<ForYouTask> = {}): ForYouTask {
  return {
    task_id: "t1",
    title: "Paint the hallway",
    conversation_id: null,
    message_id: null,
    assigned_user_id: "me",
    due_at: null,
    due_on: dayKey(new Date()),
    overdue: false,
    ...over,
  };
}

const show = () => render(<ForYouView />).container;
const text = (container: HTMLElement) => container.textContent ?? "";
const line = (name: RegExp) => screen.getByRole("button", { name });
const link = (name: RegExp) => screen.getByRole("link", { name }).getAttribute("href");

beforeEach(() => {
  Object.assign(state, {
    forYou: queue(),
    calls: [],
    spamReview: [],
    scheduleDecisions: [],
    hidden: [],
    layout: undefined,
    pending: false,
    computer: false,
    lines: [],
    offers: [],
  });
  for (const list of [world.went, world.changed, world.saved, world.asked]) list.length = 0;
  window.location.hash = "";
});
afterEach(() => {
  cleanup();
  forgetPanels();
});

describe("the list of what needs this member", () => {
  it("says which time a customer picked in place of the number they texted", () => {
    const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
    const offers = ["conv-w", "conv-x"].map((id) => ({
      id, conversation_id: id, picked: 1, clash: false, times: [{ starts_at: at(48), ends_at: at(50) }],
    }));
    state.offers = [...offers, { ...offers[0], conversation_id: "conv-y", picked: null }];
    const answer = { body: "2", direction: "inbound", has_attachments: false, attachment_count: 0, attachment_kind: null };
    const asks = { ...waitingItem, last_message: answer } as typeof waitingItem;
    state.forYou = queue({ has_teammates: true, triage: { tasks: [], conversations: [
      asks,
      { ...asks, conversation_id: "conv-x", contact: { id: "x", name: "Xen", phone_e164: "+16135550112" }, missed_call: { at: waitingItem.last_message_at, voicemail: false } },
      { ...asks, conversation_id: "conv-y", contact: { id: "y", name: "Yan", phone_e164: "+16135550113" } },
    ] } });
    show();
    expect(screen.getAllByText(/^They picked .*, not booked yet$/)).toHaveLength(1);
    expect(link(/Wendy Lead.*They picked/)).toBe("/inbox/conv-w");
    expect(link(/Xen.*Missed call/)).toBe("/inbox/conv-x");
    // Whose conversation it is reads as whose visit it is, so it isn't said beside the time.
    expect(screen.queryByRole("link", { name: /Wendy Lead.*Unassigned/ })).toBeNull();
    expect(link(/Xen.*Unassigned/)).toBe("/inbox/conv-x");
  });

  it("holds every kind, in the order to deal with them, with no headings", () => {
    state.forYou = queue({
      text_alerts: [{ conversation_id: "conv-a", kind: "text_failed", contact: { id: "a", name: "Al Failed", phone_e164: "+14155550100" } }],
      my_tasks: [task()],
      follow_ups: [followUpItem],
      waiting_on_you: [waitingItem],
    });
    const page = text(show());
    const at = ["Al Failed", "Paint the hallway", "Frank Quote", "Wendy Lead"].map((name) => page.indexOf(name));
    expect(at).toEqual(at.toSorted((a, b) => a - b));
    expect(at).not.toContain(-1);
    expect(screen.queryAllByRole("heading", { level: 2 })).toHaveLength(0);
  });

  it("says why each one is there, once", () => {
    state.forYou = queue({
      text_alerts: [
        { conversation_id: "conv-a", kind: "opt_out_hint", contact: { id: "a", name: "Al", phone_e164: "+14155550100" } },
        { conversation_id: "conv-b", kind: "text_failed", contact: { id: "b", name: "Bea", phone_e164: "+14155550101" } },
      ],
      follow_ups: [followUpItem, { ...followUpItem, conversation_id: "conv-g", note: null }],
    });
    show();
    expect(link(/Al.*May want to stop getting texts/)).toBe("/inbox/conv-a");
    expect(link(/Bea.*Text not delivered/)).toBe("/inbox/conv-b");
    expect(link(/Frank Quote.*chase the quote/)).toBe("/inbox/conv-f");
    expect(link(/Frank Quote.*No reply since/)).toBe("/inbox/conv-g");
  });

  it("ticks off a reminder that is dealt with (#293)", async () => {
    state.forYou = queue({ follow_ups: [followUpItem] });
    show();
    fireEvent.click(screen.getByRole("button", { name: "Clear the reminder about Frank Quote" }));
    await waitFor(() => expect(world.changed).toEqual([{ reminder: followUpItem, done: true }]));
  });

  it("says what a waiting customer wants, and what the crew said last", () => {
    state.forYou = queue({
      waiting_on_you: [
        { ...waitingItem, last_message: said() },
        { ...waitingItem, conversation_id: "conv-2", last_message: said({ direction: "outbound", body: "On my way", sent_by_name: "Sam Rivera" }) },
        { ...waitingItem, conversation_id: "conv-3", last_message: said({ body: "", has_attachments: true, attachment_count: 1, attachment_kind: "audio" }) },
        { ...waitingItem, conversation_id: "conv-4" },
      ],
    });
    const page = text(show());
    expect(page).toContain("Water is coming through the ceiling");
    expect(page).toContain("Sam: On my way");
    expect(page).toContain("Audio message");
    expect(screen.getAllByText("Wendy Lead")).toHaveLength(4);
  });

  it("says when the last text to a waiting customer never arrived", () => {
    state.forYou = queue({ waiting_on_you: [{ ...waitingItem, last_message: said({ direction: "outbound", body: "On my way", failed: true }) }] });
    show();
    const row = screen.getByRole("link", { name: /Wendy Lead/ }).textContent;
    expect(row).toContain("Text not delivered");
    expect(row).not.toContain("On my way");
  });

  it("says when somebody waits because nobody took their call, by when they called", () => {
    const at = (hour: number) => new Date(2026, 6, 2, hour).toISOString();
    const texted = { ...waitingItem, last_message_at: at(9), last_message: said() };
    state.forYou = queue({
      waiting_on_you: [
        texted,
        { ...texted, conversation_id: "conv-2", missed_call: { at: at(11), voicemail: false } },
        { ...texted, conversation_id: "conv-3", missed_call: { at: at(10), voicemail: true } },
      ],
    });
    show();
    const rows = screen.getAllByRole("link", { name: /Wendy Lead/ }).map((row) => row.textContent);
    expect(rows[0]).toContain("Missed call");
    expect(rows[1]).toContain("Left a voicemail");
    expect(rows[2]).toContain("Water is coming through the ceiling");
  });

  it("gives a new lead nobody has to everybody (#416)", () => {
    const { has_overdue_task: _late, urgency: _urgency, assigned_user_id: _who, ...unassigned } = waitingItem;
    state.forYou = queue({ triage: { conversations: [{ ...unassigned, status: "new" }], tasks: [] } });
    show();
    expect(link(/Wendy Lead.*New lead/)).toBe("/inbox/conv-w");
  });

  it("says nobody has a customer yet, once there is a crew to take them", () => {
    const { has_overdue_task: _late, urgency: _urgency, assigned_user_id: _who, ...unassigned } = waitingItem;
    const triage = { conversations: [unassigned], tasks: [] };
    state.forYou = queue({ triage, has_teammates: true });
    show();
    expect(link(/Wendy Lead.*Unassigned/)).toBe("/inbox/conv-w");
    cleanup();
    state.forYou = queue({ triage, has_teammates: false });
    show();
    expect(screen.queryByText("Unassigned")).toBeNull();
    cleanup();
    state.forYou = queue({ waiting_on_you: [waitingItem], has_teammates: true });
    show();
    expect(screen.queryByText("Unassigned")).toBeNull();
  });

  it("says whose customer it is when that person is off today", () => {
    state.forYou = queue({
      covering: [{ ...waitingItem, status: "new", assigned_user_id: "sam", assignee_name: "Sam Rivera" }],
      has_teammates: true,
    });
    show();
    expect(link(/Wendy Lead.*Sam is off/)).toBe("/inbox/conv-w");
  });

  it("shows five and then the rest, and more to begin with on a computer", () => {
    const waiting = Array.from({ length: 14 }, (_, i) => ({ ...waitingItem, conversation_id: `c${i}` }));
    state.forYou = queue({ waiting_on_you: waiting });
    show();
    expect(screen.getAllByText("Wendy Lead")).toHaveLength(5);
    fireEvent.click(line(/^Show all 14$/));
    expect(screen.getAllByText("Wendy Lead")).toHaveLength(14);
    expect(screen.queryByRole("button", { name: /^Show all/ })).toBeNull();
    cleanup();
    forgetPanels();
    state.computer = true;
    show();
    expect(screen.getAllByText("Wendy Lead")).toHaveLength(10);
  });

  it("counts the customers the server didn't send, and says where they are (#306)", () => {
    state.forYou = queue({
      waiting_on_you: Array.from({ length: 20 }, (_, i) => ({ ...waitingItem, conversation_id: `c${i}` })),
      totals: { waiting_on_you: 60, my_tasks: 0, triage_conversations: 3, triage_tasks: 0, distinct_work: 63 },
    });
    show();
    fireEvent.click(line(/^Show all 63$/));
    expect(link(/^43 more in your inbox$/)).toBe("/inbox");
  });

  it("holds its place while it loads, and says when nothing needs anybody", () => {
    state.pending = true;
    expect(text(show())).not.toContain("caught up");
    cleanup();
    state.pending = false;
    expect(text(show())).toContain("No texts or tasks waiting for you");
  });
});

describe("a task's row", () => {
  const showing = (over: Partial<ForYouTask>) => {
    state.forYou = queue({ my_tasks: [task(over)] });
    return text(show());
  };
  const soon = new Date();
  soon.setHours(23, 0, 0, 0);

  it("says when to be there, or since when it is late", () => {
    expect(showing({ scheduled_at: soon.toISOString() })).toMatch(/Booked today/);
    cleanup();
    expect(showing({ due_on: "2026-01-05", overdue: true })).toContain("Overdue since Jan 5");
    cleanup();
    expect(showing({ due_on: dayKey(new Date()) })).toContain("Due today");
  });

  it("says who and where", () => {
    expect(showing({ customer: "Maria Alvarez", address: "14 Birch Lane" })).toContain("Maria Alvarez, 14 Birch Lane");
    cleanup();
    expect(showing({ address: "14 Birch Lane" })).toContain("14 Birch Lane");
  });

  it("opens the task, and is ticked off beside it", () => {
    showing({});
    fireEvent.click(line(/^Paint the hallway/));
    expect(world.went).toEqual(["task t1"]);
    expect(line(/^Complete task: Paint the hallway$/)).toBeInstanceOf(Element);
  });
});

describe("the lines under the list", () => {
  it("are shut until they are pressed", () => {
    state.calls = [call()];
    show();
    expect(screen.queryByText("Dana Roofer")).toBeNull();
    fireEvent.click(line(/^Recent calls/));
    expect(link(/Dana Roofer.*Missed/)).toBe("/inbox/conv-1");
    expect(link(/View all calls/)).toBe("/calls");
    fireEvent.click(line(/^Recent calls/));
    expect(screen.queryByText("Dana Roofer")).toBeNull();
  });

  it("leave out a call that is already in the list", () => {
    const at = "2026-01-08T11:00:00Z";
    state.forYou = queue({
      waiting_on_you: [{ ...waitingItem, conversation_id: "conv-1", missed_call: { at, voicemail: true } }],
    });
    state.calls = [
      call(),
      call({ id: "message", outcome: "voicemail", started_at: at, contact_name: "Dana Voicemail" }),
      call({ id: "theirs", conversation_id: "conv-2", contact_name: "Sam Ortiz" }),
      call({ id: "before", outcome: "answered", contact_name: "Dana Before" }),
    ];
    show();
    fireEvent.click(line(/^Recent calls/));
    expect(screen.queryByText("Dana Roofer")).toBeNull();
    expect(screen.queryByText("Dana Voicemail")).toBeNull();
    expect(link(/Sam Ortiz.*Missed/)).toBe("/inbox/conv-2");
    expect(link(/Dana Before/)).toBe("/inbox/conv-1");
  });

  it("read like Calls, one row for a caller who kept ringing", () => {
    state.calls = [
      call(),
      call({ id: "earlier" }),
      call({ id: "voicemail", contact_id: "p2", outcome: "voicemail", voicemail_heard: false, contact_name: "Sam Ortiz" }),
      call({ id: "out", contact_id: "p3", outcome: "answered", opted_out: true, contact_name: "Ana Reyes" }),
    ];
    show();
    fireEvent.click(line(/^Recent calls/));
    expect(screen.getAllByRole("link", { name: /Dana Roofer/ })).toHaveLength(1);
    expect(link(/Dana Roofer.*Missed 2 times/)).toBe("/inbox/conv-1");
    expect(link(/Sam Ortiz.*New voicemail/)).toBe("/inbox/conv-1");
    expect(link(/Ana Reyes.*Opted out/)).toBe("/inbox/conv-1");
  });

  it("name a blocked caller as blocked, and their voicemail isn't news", () => {
    state.calls = [
      call({ caller_e164: "+14155560188", outcome: "voicemail", voicemail_heard: false, contact_name: "Rude Caller" }),
    ];
    show();
    fireEvent.click(line(/^Recent calls/));
    expect(link(/Rude Caller.*Blocked.*Voicemail/)).toBe("/inbox/conv-1");
    expect(screen.queryByText("New voicemail")).toBeNull();
  });

  it("are only there for something that holds anything", () => {
    show();
    expect(screen.queryAllByRole("heading", { level: 2 })).toHaveLength(0);
  });

  it("keep my tasks for another day apart from today's", () => {
    state.forYou = queue({
      my_tasks: [task(), task({ task_id: "t2", title: "Order the tiles", due_on: null })],
      totals: { waiting_on_you: 0, my_tasks: 25, triage_conversations: 0, triage_tasks: 0, distinct_work: 25 },
    });
    show();
    expect(screen.queryByText("Order the tiles")).toBeNull();
    fireEvent.click(line(/^My other tasks\s*24$/));
    expect(screen.getByText("Order the tiles")).toBeInstanceOf(Element);
    expect(link(/^Show all 24$/)).toBe("/tasks?assignee=me");
  });

  it("say how many tasks nobody has, and that one is overdue", () => {
    const late = { ...task({ task_id: "t3", title: "Swap the faucet", due_on: "2026-01-05", overdue: true }) };
    state.forYou = queue({ triage: { conversations: [], tasks: [late] } });
    show();
    fireEvent.click(line(/^Unassigned tasks\s*1 overdue\s*1$/));
    fireEvent.click(line(/^Swap the faucet/));
    expect(world.went).toEqual(["task t3"]);
    // Nobody has it, so there is nobody to tick it off.
    expect(screen.queryByRole("button", { name: /^Complete task/ })).toBeNull();
  });

  it("speak from the crew's side about a call they made", () => {
    state.calls = [
      call({ id: "anon", caller_e164: null, contact_name: null, contact_id: null, conversation_id: null, outcome: "answered", forward_seconds: 45 }),
      call({ id: "out", direction: "outbound", conversation_id: "conv-out", outcome: "answered", forward_seconds: 192 }),
    ];
    show();
    fireEvent.click(line(/^Recent calls/));
    expect(link(/Unknown caller/)).toBe("/calls");
    expect(link(/You called, 3 min/)).toBe("/inbox/conv-out");
  });
});

describe("a conversation marked as spam that doesn't look like it (#342)", () => {
  const flagged = (over: Partial<SpamReviewItem> = {}): SpamReviewItem => ({
    conversation_id: "conv-spam-1",
    contact: { id: "c1", name: "Real Customer", phone_e164: "+16135551000" },
    marked_at: "2026-06-26T12:00:00Z",
    marked_by_user_id: "u1",
    inbound_since: 4,
    last_inbound_at: "2026-07-25T09:00:00Z",
    we_texted_them: true,
    sustained: false,
    high_volume: false,
    ...over,
  });

  it("is a line even when nothing else needs anybody", () => {
    state.spamReview = [flagged()];
    const page = text(show());
    expect(page).toContain("No texts or tasks waiting for you");
    expect(page).toContain("Marked spam, still texting");
  });

  it("says which signal raised it, or how many texts since", () => {
    state.spamReview = [flagged(), flagged({ conversation_id: "conv-spam-2", we_texted_them: false, inbound_since: 12 })];
    show();
    fireEvent.click(line(/^Marked spam/));
    expect(screen.getByText("You texted them before this was marked")).toBeInstanceOf(Element);
    expect(screen.getByText("12 messages since it was marked")).toBeInstanceOf(Element);
  });

  it("can be answered either way from its row", () => {
    state.spamReview = [flagged()];
    show();
    fireEvent.click(line(/^Marked spam/));
    for (const answer of ["Not spam", "Still spam", "Open the conversation"]) {
      fireEvent.keyDown(line(/^Real Customer/), { key: "Enter" });
      fireEvent.click(screen.getByRole("menuitem", { name: answer }));
    }
    expect(world.changed).toEqual([{ is_spam: false }, { spam_reviewed: true }]);
    expect(world.went).toEqual(["/inbox/conv-spam-1"]);
  });
});

describe("visits a calendar changed", () => {
  beforeEach(() => {
    state.scheduleDecisions = [{
      id: "link",
      state: "event_removed",
      provider_condition: "event_removed",
      allowed_actions: ["resolve_event_removed"],
      task: { id: "job", title: "Fit the new pump", due_at: null },
      connection: { id: "calendar", provider: "google", calendar_label: "Crew", time_zone: "America/Edmonton" },
      ours: null,
      theirs: null,
      differences: { start: false, end: false, time_zone: false, title: false, description: false },
      display_timestamps: { ours_changed_at: null, provider_observed_at: null, attention_at: "2026-11-19T17:00:00Z" },
      ours_changed_by: null,
      refusal: null,
    }];
  });

  it("are a line that opens to the choices", () => {
    show();
    expect(screen.queryByText("Fit the new pump")).toBeNull();
    expect(line(/^Changed in your calendar/).textContent).toContain("Reminders stopped");
    fireEvent.click(line(/^Changed in your calendar/));
    expect(screen.getByText("Fit the new pump")).toBeInstanceOf(Element);
    expect(line(/^It moved$/)).toBeInstanceOf(Element);
  });

  it("are open when their notification brought somebody here", () => {
    window.location.hash = "#schedule-decisions";
    show();
    expect(screen.getByText("Fit the new pump")).toBeInstanceOf(Element);
  });
});

describe("one phone number's work", () => {
  const LINES = [
    { id: "l1", name: "Main office", number: "(415) 555-0100" },
    { id: "l2", name: "(415) 555-0101", number: "(415) 555-0101" },
  ];
  const choose = (name: string) => {
    fireEvent.keyDown(line(/^Page options$/), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemradio", { name }));
  };

  it("is chosen behind the page's options, said while it holds, and taken off", () => {
    state.lines = LINES;
    show();
    choose("Main office, (415) 555-0100");
    expect(world.asked.at(-1)).toBe("l1");
    expect(screen.getByText("No work on this phone number.")).toBeInstanceOf(Element);
    fireEvent.click(line(/^Showing Main office/));
    expect(world.asked.at(-1)).toBeUndefined();
  });

  it("isn't offered with a single number", () => {
    state.lines = [LINES[0]];
    show();
    expect(screen.queryByRole("button", { name: /^Page options$/ })).toBeNull();
    expect(line(/^Arrange this page$/)).toBeInstanceOf(Element);
  });
});

describe("a page the member arranged (#736)", () => {
  const seeded = () => {
    state.calls = [call()];
    state.forYou = queue({ my_tasks: [task({ title: "Order the tiles", due_on: null })] });
  };

  it("keeps a panel open where they put it", () => {
    seeded();
    state.layout = { panels: [{ id: "recent_calls", size: "third" }, { id: "tasks", size: "line" }] };
    show();
    expect(screen.getByRole("heading", { name: "Recent calls" })).toBeInstanceOf(Element);
    expect(screen.getByText("Dana Roofer")).toBeInstanceOf(Element);
    expect(screen.queryByText("Order the tiles")).toBeNull();
  });

  it("leaves off what they took off, on either setting", () => {
    seeded();
    state.layout = { panels: [{ id: "tasks", size: "line" }] };
    expect(text(show())).not.toContain("Recent calls");
    cleanup();
    state.layout = undefined;
    state.hidden = ["recent_calls"];
    expect(text(show())).not.toContain("Recent calls");
  });

  it("shows the response time to somebody who took it off and followed the monthly email to it", () => {
    seeded();
    state.layout = { panels: [{ id: "tasks", size: "line" }] };
    state.responseFailed = true;
    show();
    expect(screen.queryByText("Response time")).toBeNull();
    cleanup();
    window.history.replaceState(null, "", "/?panel=response_time");
    show();
    window.history.replaceState(null, "", "/");
    state.responseFailed = false;
    expect(screen.getByText("Response time")).toBeInstanceOf(Element);
  });

  it("never takes away what needs somebody", () => {
    state.forYou = queue({ waiting_on_you: [waitingItem] });
    state.hidden = ["waiting", "unassigned", "tasks"];
    state.layout = { panels: [] };
    expect(text(show())).toContain("Wendy Lead");
  });

  const howItShows = (panel: string) => screen.getByRole("button", { name: new RegExp(`^How ${panel} shows, `) });
  const choose = (panel: string, item: string) => {
    fireEvent.keyDown(howItShows(panel), { key: "Enter" });
    fireEvent.click(screen.getByText(item, { selector: "[role^=menuitem]" }));
  };
  const lastSaved = () => (world.saved.at(-1) as DashboardLayout).panels;

  it("changes how one shows, and takes one off, from one list", () => {
    seeded();
    show();
    fireEvent.click(line(/^Arrange this page$/));
    expect(screen.getAllByRole("button", { name: /^How .* shows, / })).toHaveLength(DEFAULT_DASHBOARD_LAYOUT.panels.length);
    choose("Recent calls", "Open");
    expect(lastSaved().find(({ id }) => id === "recent_calls")?.size).toBe("third");
    choose("My other tasks", "Hidden");
    expect(lastSaved()).toHaveLength(DEFAULT_DASHBOARD_LAYOUT.panels.length - 1);
  });

  it("puts one that is hidden back, at the end", () => {
    seeded();
    state.layout = { panels: [{ id: "tasks", size: "line" }] };
    show();
    fireEvent.click(line(/^Arrange this page$/));
    expect(howItShows("Recent calls").textContent).toBe("Hidden");
    choose("Recent calls", "One line");
    expect(lastSaved()).toEqual([{ id: "tasks", size: "line" }, { id: "recent_calls", size: "line" }]);
  });

  it("offers widths only where there is room for them, and keeps one a computer chose", () => {
    seeded();
    state.layout = { panels: [{ id: "recent_calls", size: "full" }] };
    show();
    fireEvent.click(line(/^Arrange this page$/));
    expect(howItShows("Recent calls").textContent).toBe("Open");
    cleanup();
    forgetPanels();
    state.computer = true;
    show();
    fireEvent.click(line(/^Arrange this page$/));
    expect(howItShows("Recent calls").textContent).toBe("Open, wide");
  });

  it("has no unassigned tasks to arrange for somebody who works alone", () => {
    seeded();
    world.hasTeammates = false;
    try {
      show();
      fireEvent.click(line(/^Arrange this page$/));
      expect(screen.queryByRole("button", { name: /^How Unassigned tasks shows/ })).toBeNull();
      expect(howItShows("My other tasks")).toBeInstanceOf(Element);
    } finally {
      world.hasTeammates = true;
    }
  });

  it("moves one without dragging it", () => {
    seeded();
    state.layout = { panels: [{ id: "tasks", size: "line" }, { id: "recent_calls", size: "line" }] };
    show();
    fireEvent.click(line(/^Arrange this page$/));
    fireEvent.keyDown(howItShows("Recent calls"), { key: "Enter" });
    expect(screen.queryByRole("menuitem", { name: "Move down" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Move up" }));
    expect(lastSaved().map(({ id }) => id)).toEqual(["recent_calls", "tasks"]);
  });
});
