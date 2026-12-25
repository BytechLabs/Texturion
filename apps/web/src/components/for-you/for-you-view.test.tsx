/**
 * #133 For You "Recent calls": ambient call history renders BELOW the queue
 * (and below the caught-up card), never feeds the header count, links
 * threaded rows into the inbox and everything else at /calls, and stays
 * absent while there are no calls.
 */
import type { DashboardLayout } from "@loonext/shared";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { dayKey } from "@/components/tasks/day-keys";
import type { CalendarAttentionItem } from "@/lib/api/calendar";
import type { Call, ConversationSnippet, ForYou, SpamReviewItem } from "@/lib/api/types";
import { countDistinctWork, ForYouView } from "./for-you-view";

// Hoisted mock state the hooks read; tests seed it before rendering.
const state: {
  forYou: ForYou;
  calls: Call[];
  spamReview: SpamReviewItem[];
  scheduleDecisions: CalendarAttentionItem[];
  /** #540: the panels this member has put away. */
  hidden: string[];
  /** #736: the member's arranged page, or undefined for the default. */
  layout?: DashboardLayout | null;
  /** The queue's first request has not answered yet. */
  pending?: boolean;
} = {
  forYou: { waiting_on_you: [], my_tasks: [], triage: null },
  calls: [],
  spamReview: [],
  scheduleDecisions: [],
  hidden: [],
};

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
    isPending: true,
    isError: false,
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
vi.mock("@/lib/api/for-you", () => ({
  useForYou: () => ({
    data: state.pending ? undefined : state.forYou,
    isPending: state.pending ?? false,
    isError: false,
    refetch: vi.fn(),
  }),
  useCompleteForYouTask: () => ({ isPending: false, mutate: vi.fn() }),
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
vi.mock("@/lib/api/me-company", () => ({
  useMeCompany: () => ({ data: undefined }),
  // #540: the customise preference, driven from `state` so the tests below can
  // assert that a panel a member put away actually stays off the screen.
  useHiddenPanels: () => state.hidden,
  useSetHiddenPanels: () => ({ mutate: vi.fn(), isError: false }),
  // #736: the default layout unless a test arranges one.
  useDashboardLayout: () => state.layout ?? null,
  useSetDashboardLayout: () => ({ mutate: vi.fn(), isError: false }),
}));

vi.mock("@/lib/api/conversations", () => ({
  useUpdateConversation: () => ({ isPending: false, mutate: vi.fn() }),
  // #287: the outstanding queue's Chase button schedules a follow-up. What it
  // sends is pinned in outstanding-quotes-chase.test.tsx; here it only has to
  // exist, because the section renders on this screen.
  useSnoozeConversation: () => ({
    mutate: vi.fn(),
    isPending: false,
    variables: undefined,
  }),
}));
// #287: the landing screen now carries the outstanding-quotes queue, which
// reads through react-query like every other list here. Empty for this suite —
// what it asserts is the follow-up section, and a second live query would only
// add a QueryClient this file has never needed.
vi.mock("@/lib/api/quotes", () => ({
  useOutstandingQuotes: () => ({ data: { data: [] } }),
}));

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
  useTaskDrawer: () => ({ openTask: vi.fn() }),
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
  return {
    waiting_on_you: [],
    my_tasks: [],
    triage: null,
    ...overrides,
  };
}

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

function render(): string {
  return renderToStaticMarkup(<ForYouView />);
}

// #540: nothing put away unless a test says so. Without this, one test hiding a
// panel silently changes every test written after it, and the failure surfaces
// somewhere unrelated.
beforeEach(() => {
  state.hidden = [];
  state.layout = undefined;
  state.pending = false;
  state.scheduleDecisions = [];
});

it("shows schedule decisions on For You with the reported actions", () => {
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
  const html = render();
  expect(html).toContain('id="schedule-decisions"');
  expect(html).toContain("Fit the new pump");
  expect(html).toContain("The task was moved");
});

describe("ForYouView while the queue loads", () => {
  it("holds the header line as a skeleton instead of saying all caught up", () => {
    state.pending = true;
    const html = render();
    expect(html).not.toContain("all caught up");
    expect(html).toMatch(/<p[^>]*><span[^>]*data-slot="skeleton"/);
  });
});

describe("ForYouView follow-up reminders (#293)", () => {
  it("leads with the reason, above everything else in the queue", () => {
    state.forYou = queue({
      follow_ups: [followUpItem],
      waiting_on_you: [waitingItem],
    });
    const html = render();
    expect(html).toContain("Chase these");
    expect(html).toContain("Frank Quote");
    // The REASON, not the last-message time: "chase the quote" is a job,
    // "Chase this" is a chore, and three days later only one of them is
    // actionable.
    expect(html).toContain("chase the quote");
    expect(html).toContain('href="/inbox/conv-f"');
    // A quote nobody answered is the most valuable thing to be reminded about,
    // and unlike every section below it this one only exists because the member
    // asked for it.
    expect(html.indexOf("Frank Quote")).toBeLessThan(
      html.indexOf("Wendy Lead"),
    );
  });

  it("falls back to naming the silence when no reason was given", () => {
    state.forYou = queue({ follow_ups: [{ ...followUpItem, note: null }] });
    const html = render();
    expect(html).toContain("No reply since");
  });

  it("keeps the caught-up card honest — a due reminder is not caught up", () => {
    state.forYou = queue({ follow_ups: [followUpItem] });
    const html = render();
    expect(html).not.toContain("You&#x27;re all caught up.");
    expect(html).toContain("Chase these");
  });

  it("renders nothing when an older Worker omits the section entirely", () => {
    // The field is optional on purpose: a client running ahead of the Worker
    // gets the pre-#293 behaviour, not a crash.
    state.forYou = queue({ waiting_on_you: [waitingItem] });
    const html = render();
    expect(html).not.toContain("Chase these");
  });
});

it("links text alerts to their conversations and keeps the caught-up state hidden", () => {
  const contact = { id: "contact", name: "Dana Fields", phone_e164: "+14155550100" };
  state.forYou = queue({
    text_alerts: [
      { conversation_id: "conv-hint", kind: "opt_out_hint", contact },
      { conversation_id: "conv-failed", kind: "text_failed", contact },
    ],
  });
  const html = render();
  expect(html).toContain("Review opt-out request");
  expect(html).toContain("Didn&#x27;t go through");
  expect(html).toContain('href="/inbox/conv-hint"');
  expect(html).toContain('href="/inbox/conv-failed"');
  expect(html).not.toContain("You&#x27;re all caught up.");
});

describe("ForYouView Recent calls (#133)", () => {
  it("renders the section below the queue with row anatomy and the /calls jump", () => {
    state.forYou = queue({ waiting_on_you: [waitingItem] });
    state.calls = [call()];
    const html = render();
    expect(html).toContain("Recent calls");
    expect(html).toContain("Dana Roofer");
    expect(html).toContain("Missed");
    expect(html).toContain('href="/inbox/conv-1"');
    expect(html).toContain("View all calls");
    expect(html).toContain('href="/calls"');
    // Ambient history sits AFTER the actionable sections.
    expect(html.indexOf("Waiting on you")).toBeLessThan(html.indexOf("Recent calls"));
  });

  it("shows at most three calls from the first page", () => {
    state.forYou = queue({ waiting_on_you: [waitingItem] });
    state.calls = [
      call({ id: "c1", contact_name: "Caller One" }),
      call({ id: "c2", contact_name: "Caller Two" }),
      call({ id: "c3", contact_name: "Caller Three" }),
      call({ id: "c4", contact_name: "Caller Four" }),
    ];
    const html = render();
    expect(html).toContain("Caller One");
    expect(html).toContain("Caller Three");
    expect(html).not.toContain("Caller Four");
  });

  it("renders nothing call-shaped when the log is empty", () => {
    state.forYou = queue({ waiting_on_you: [waitingItem] });
    state.calls = [];
    const html = render();
    expect(html).not.toContain("Recent calls");
    expect(html).not.toContain("View all calls");
  });

  it("keeps the caught-up card AND renders calls below it when the queue is clear", () => {
    state.forYou = queue();
    state.calls = [call()];
    const html = render();
    expect(html).toContain("You&#x27;re all caught up.");
    expect(html).toContain("Recent calls");
    expect(html.indexOf("caught up")).toBeLessThan(
      html.indexOf("Recent calls"),
    );
  });

  it("never counts calls in the header — history is not workload", () => {
    // Queue empty + calls present: the header still says caught up.
    state.forYou = queue();
    state.calls = [call()];
    let html = render();
    expect(html).not.toContain("need");

    // One queue item + three calls: the count stays 1.
    state.forYou = queue({ waiting_on_you: [waitingItem] });
    state.calls = [call({ id: "c1" }), call({ id: "c2" }), call({ id: "c3" })];
    html = render();
    expect(html).toContain("1 thing needs you");
  });

  it("routes unthreaded rows to /calls and speaks from the crew's side outbound", () => {
    state.forYou = queue({ waiting_on_you: [waitingItem] });
    state.calls = [
      call({
        id: "anon",
        caller_e164: null,
        contact_name: null,
        contact_id: null,
        conversation_id: null,
        outcome: "answered",
        forward_seconds: 45,
      }),
      call({
        id: "out",
        direction: "outbound",
        conversation_id: "conv-out",
        outcome: "answered",
        forward_seconds: 192,
      }),
    ];
    const html = render();
    expect(html).toContain("Unknown caller");
    expect(html).toContain(">?</span>");
    expect(html).toContain('href="/calls"');
    expect(html).toContain("You called · 3m 12s");
    expect(html).toContain('href="/inbox/conv-out"');
  });

  it("keeps the warning tint for inbound misses only (accent budget #64)", () => {
    state.forYou = queue({ waiting_on_you: [waitingItem] });
    state.calls = [call({ id: "m", outcome: "missed" })];
    let html = render();
    expect(html).toContain("bg-warning/10");

    state.calls = [
      call({ id: "a", outcome: "answered", forward_seconds: 30 }),
      call({ id: "no", direction: "outbound", outcome: "missed" }),
    ];
    html = render();
    expect(html).not.toContain("bg-warning/10");
  });
});

describe(countDistinctWork, () => {
  const conv = (id: string) => ({ conversation_id: id }) as never;
  const task = (id: string) => ({ task_id: id }) as never;

  it("counts a thread once however many sections carry it", () => {
    // A customer can be both waiting and due a reminder, and that is one thing to
    // do. Adding the sections up reported more work than there was.
    expect(
      countDistinctWork({
        waiting_on_you: [conv("a"), conv("b")],
        my_tasks: [],
        follow_ups: [conv("a")],
        triage: null,
      }),
    ).toBe(2);
  });

  it("counts tasks and conversations together", () => {
    expect(
      countDistinctWork({
        waiting_on_you: [conv("a")],
        my_tasks: [task("t1")],
        triage: { conversations: [conv("c")], tasks: [task("t2")] },
      }),
    ).toBe(4);
  });

  it("counts a task once when triage and my tasks both carry it", () => {
    expect(
      countDistinctWork({
        waiting_on_you: [],
        my_tasks: [task("t1")],
        triage: { conversations: [], tasks: [task("t1")] },
      }),
    ).toBe(1);
  });

  it("reads an empty queue as nothing to do", () => {
    expect(
      countDistinctWork({
        waiting_on_you: [],
        my_tasks: [],
        triage: null,
      }),
    ).toBe(0);
  });
});

describe("a task I am booked on", () => {
  const booked = {
    task_id: "t-1",
    title: "Paint the hallway",
    conversation_id: null,
    message_id: null,
    assigned_user_id: "me",
    due_at: "2026-01-05T15:00:00Z",
    overdue: true,
  } as ForYou["my_tasks"][number];

  const showing = (task: Partial<ForYou["my_tasks"][number]>) => {
    state.forYou = { waiting_on_you: [], my_tasks: [{ ...booked, ...task }], triage: null };
    return render();
  };
  const undated = { due_at: null, overdue: false };
  const nextYear = `${new Date().getFullYear() + 1}`;

  it("says when to be there instead of how late it is", () => {
    const html = showing({ scheduled_at: `${nextYear}-12-02T18:00:00Z` });
    expect(html).toMatch(new RegExp(`Booked Dec 2, ${nextYear}`));
    expect(html).not.toContain("Overdue since");
  });

  it("keeps the due date when nobody is booked", () => {
    expect(showing({ scheduled_at: null })).toContain("Overdue since");
  });

  it("names a teammate who is going, so I don't go too", () => {
    const visit = { name: "Sam", starts_at: `${nextYear}-12-02T18:00:00Z` };
    expect(showing({ teammate_visit: visit })).toMatch(/Sam is booked Dec 2/);
    expect(showing({ teammate_visit: { ...visit, name: null } })).toMatch(/Teammate is booked Dec 2/);
  });

  it("says a day with no time", () => {
    expect(showing({ ...undated, due_on: dayKey(new Date()) })).toContain("Due today");
    expect(showing({ ...undated, due_on: "2026-01-05", overdue: true })).toContain("Overdue since Jan 5");
  });

  it("says who and where", () => {
    expect(showing({ customer: "Maria Alvarez", address: "14 Birch Lane" })).toContain("Maria Alvarez, 14 Birch Lane");
    expect(showing({ customer: null, address: "14 Birch Lane" })).toContain(">14 Birch Lane<");
  });

  it("is only its title when nothing is planned", () => {
    const row = showing({ ...undated }).split("Paint the hallway").at(-1) ?? "";
    expect(row.slice(0, row.indexOf("</button>"))).toBe("</span>");
  });
});

describe("a waiting customer's row says what they want", () => {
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

  it("shows the message in every queue", () => {
    state.calls = [];
    state.forYou = queue({
      waiting_on_you: [{ ...waitingItem, last_message: said() }],
      triage: {
        conversations: [
          { ...waitingItem, conversation_id: "conv-t", last_message: said({ body: "Need a quote" }) },
        ],
        tasks: [],
      },
    });
    const html = render();
    expect(html).toContain("Water is coming through the ceiling");
    expect(html).toContain("Need a quote");
  });

  it("marks the crew's own last word, and names a message with no words by what it carries", () => {
    state.forYou = queue({
      waiting_on_you: [
        { ...waitingItem, last_message: said({ direction: "outbound", body: "On my way" }) },
        {
          ...waitingItem,
          conversation_id: "conv-v",
          last_message: said({
            body: "",
            has_attachments: true,
            attachment_count: 1,
            attachment_kind: "audio",
          }),
        },
      ],
    });
    const html = render();
    expect(html).toContain("You: On my way");
    expect(html).toContain("Audio message");
  });

  it("keeps the overdue task and the follow-up note, which the message cannot say", () => {
    state.forYou = queue({
      waiting_on_you: [{ ...waitingItem, has_overdue_task: true, last_message: said() }],
      follow_ups: [{ ...followUpItem, last_message: said({ body: "Let me think about it" }) }],
    });
    const html = render();
    expect(html).toContain("Overdue task");
    expect(html).toContain("chase the quote");
    expect(html).toContain("Let me think about it");
  });

  it("still names the customer when the server sends no message", () => {
    state.forYou = queue({ waiting_on_you: [waitingItem] });
    expect(render()).toContain("Wendy Lead");
  });
});

describe("the unassigned queue reaches the crew, not just the office (#416)", () => {
  it("renders the section for a plain member", () => {
    // The company texts every active member when a lead lands unclaimed. If
    // the queue is owner-only, that notification points at a screen its own
    // audience cannot open — which is the whole of #416.
    state.calls = [];
    state.forYou = queue({
      triage: {
        conversations: [
          {
            conversation_id: "conv-t",
            status: "new",
            contact: { id: "ct-t", name: "Unclaimed Caller", phone_e164: "+16135550199" },
            last_message_at: new Date().toISOString(),
            unread: true,
          },
        ],
        tasks: [],
      },
    });

    const html = render();
    expect(html).toContain("Unassigned");
    expect(html).toContain("Unclaimed Caller");
  });

  it("says unassigned rather than triage, the word the rest of the app uses", () => {
    // "Triage" was written for a dispatcher screen. The crew reading it now
    // are the field staff, and every other surface calls this unassigned.
    state.calls = [];
    state.forYou = queue({
      triage: { conversations: [], tasks: [] },
      totals: {
        waiting_on_you: 0,
        my_tasks: 0,
        triage_conversations: 3,
        triage_tasks: 0,
        distinct_work: 3,
      },
    });

    const html = render();
    expect(html).not.toContain("Triage");
  });
});

describe("marked spam, still texting (#342)", () => {
  function flagged(overrides: Partial<SpamReviewItem> = {}): SpamReviewItem {
    return {
      conversation_id: "conv-spam-1",
      contact: { id: "c1", name: "Real Customer", phone_e164: "+16135551000" },
      marked_at: "2026-06-26T12:00:00Z",
      marked_by_user_id: "u1",
      inbound_since: 4,
      last_inbound_at: "2026-07-25T09:00:00Z",
      we_texted_them: true,
      sustained: false,
      high_volume: false,
      ...overrides,
    };
  }

  it("renders nothing when nothing is flagged", () => {
    // Every ordinary day. A strip that lists robotexters is the noise the
    // silent-append rule exists to remove, put back.
    state.forYou = queue({ waiting_on_you: [waitingItem] });
    state.spamReview = [];
    expect(render()).not.toContain("Marked spam, still texting");
  });

  it("shows up even when the queue says you are all caught up", () => {
    // The failure this exists for: "you're all caught up" is a lie if somebody
    // has been texting a thread nobody can see.
    state.forYou = queue({});
    state.spamReview = [flagged()];
    const html = render();

    expect(html).toContain("Marked spam, still texting");
    expect(html).toContain("Real Customer");
    expect(html).toContain('href="/inbox/conv-spam-1"');
    expect(html).toContain("You&#x27;re all caught up.");
  });

  it("says which signal raised it rather than just a count", () => {
    state.forYou = queue({});
    state.spamReview = [flagged()];
    // "4 messages since" is a counter. "You texted them" is the mistake.
    expect(render()).toContain("You texted them before this was marked");
  });

  it("falls back to the count when there is no stronger signal", () => {
    state.forYou = queue({});
    state.spamReview = [
      flagged({ we_texted_them: false, sustained: false, inbound_since: 12 }),
    ];
    expect(render()).toContain("12 messages since it was marked");
  });

  it("offers both answers, so the prompt can be ended either way", () => {
    state.forYou = queue({});
    state.spamReview = [flagged()];
    const html = render();
    expect(html).toContain("Not spam");
    expect(html).toContain("Still spam");
  });
});

describe("the headline is the work, not the page (#306)", () => {
  const totals = {
    waiting_on_you: 63,
    my_tasks: 4,
    triage_conversations: 0,
    triage_tasks: 0,
    distinct_work: 67,
  };

  it("reports the server's number, not the number of rows on screen", () => {
    // The defect: twenty rows came back, so the busiest crew was told
    // "20 things need you" and the queue looked finished.
    state.forYou = queue({
      waiting_on_you: Array.from({ length: 20 }, (_, i) => ({
        ...waitingItem,
        conversation_id: `c${i}`,
      })),
      totals,
    });
    state.spamReview = [];
    const html = render();

    expect(html).toContain("67 things need you");
    expect(html).not.toContain("20 things need you");
  });

  it("says a section is a page of something bigger, and where the rest is", () => {
    state.forYou = queue({
      waiting_on_you: Array.from({ length: 20 }, (_, i) => ({
        ...waitingItem,
        conversation_id: `c${i}`,
      })),
      totals,
    });
    const html = render();

    expect(html).toContain("Showing 20 of");
    expect(html).toContain("63");
    expect(html).toContain('href="/inbox?assignee=me"');
  });

  it("sends the my-tasks overflow to the open list, not one that includes done", () => {
    // `/tasks?tab=mine` drops the status filter, so it lists completed tasks
    // too — the wrong place to send someone looking for the work they are
    // behind on. Bare /tasks is List · Open · Mine.
    state.forYou = queue({
      my_tasks: Array.from({ length: 20 }, (_, i) => ({
        task_id: `t${i}`,
        title: "Call back about the quote",
        conversation_id: "conv-w",
        message_id: `m${i}`,
        assigned_user_id: null,
        due_at: null,
        overdue: false,
      })) as ForYou["my_tasks"],
      totals: { ...totals, waiting_on_you: 0, my_tasks: 44 },
    });
    const html = render();

    expect(html).toContain('href="/tasks"');
    expect(html).not.toContain("tab=mine");
  });

  it("shows no overflow when the section fits", () => {
    state.forYou = queue({
      waiting_on_you: [waitingItem],
      totals: { ...totals, waiting_on_you: 1, my_tasks: 0, distinct_work: 1 },
    });
    expect(render()).not.toContain("Showing 1 of");
  });

  it("falls back to counting rows when the server sends no totals", () => {
    // A client running ahead of the Worker keeps today's behaviour — an
    // undercount — rather than rendering a new wrong number or nothing.
    state.forYou = queue({
      waiting_on_you: [waitingItem],
    });
    const html = render();

    expect(html).toContain("1 thing needs you");
    expect(html).not.toContain("Showing 1 of");
  });
});

describe("#540 the page leads with the queue to act on first", () => {
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  const newLead = {
    conversation_id: "conv-t",
    status: "new",
    contact: { id: "ct-t", name: "Ada Lead", phone_e164: "+16135550100" },
    last_message_at: hoursAgo(1),
    unread: false,
  } as const;

  it("puts a late task ahead of unassigned work, and says since when it is late", () => {
    state.forYou = queue({
      my_tasks: [
        {
          task_id: "t1",
          title: "Send the quote",
          conversation_id: "c1",
          message_id: "m1",
          assigned_user_id: "u1",
          due_at: hoursAgo(30),
          overdue: true,
        },
      ],
      triage: { conversations: [newLead], tasks: [] },
    });
    const html = render();
    expect(html.indexOf("Send the quote")).toBeLessThan(html.indexOf("Ada Lead"));
    expect(html).toContain("Overdue since");
  });

  it("puts a customer waiting since yesterday ahead of a fresh lead", () => {
    state.forYou = queue({
      waiting_on_you: [{ ...waitingItem, unread: false, last_message_at: hoursAgo(26) }],
      triage: { conversations: [newLead], tasks: [] },
    });
    const html = render();
    expect(html.indexOf("Wendy Lead")).toBeLessThan(html.indexOf("Ada Lead"));
  });

  it("does not repeat the queues as a row of numbers above them", () => {
    state.forYou = queue({ waiting_on_you: [waitingItem], triage: { conversations: [newLead], tasks: [] } });
    const html = render();
    expect(html.match(/Waiting on you/g)).toHaveLength(1);
    expect(html.match(/Unassigned/g)).toHaveLength(1);
  });
});

/**
 * #540 — the layout, asserted where a class name can be read.
 *
 * These are deliberately narrow: a server-rendered string can prove which element
 * carries which responsive class, and cannot prove the result looks right at
 * 1440px. What they protect is the part that silently rots — the widest slot going
 * to the first queue that has work rather than to whichever one happens to be
 * declared first, which is exactly what breaks if somebody later reorders the
 * record instead of the array.
 */
describe("#736 the page follows the member's layout", () => {
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  const overdueTask = {
    task_id: "t1",
    title: "Send the quote",
    conversation_id: "c1",
    message_id: "m1",
    assigned_user_id: "u1",
    due_at: hoursAgo(30),
    overdue: true,
  };
  const TASK_ROW = "Send the quote";
  const WAITING_ROW = "Wendy Lead";

  it("draws the queues in the urgency order when nothing is arranged", () => {
    state.forYou = queue({ waiting_on_you: [waitingItem], my_tasks: [overdueTask] });
    const html = render();
    // My tasks is overdue, so the urgency rule puts it first.
    expect(html.indexOf(TASK_ROW)).toBeGreaterThan(-1);
    expect(html.indexOf(TASK_ROW)).toBeLessThan(html.indexOf(WAITING_ROW));
  });

  it("draws a member's own order instead", () => {
    state.forYou = queue({ waiting_on_you: [waitingItem], my_tasks: [overdueTask] });
    state.layout = {
      panels: [
        { id: "waiting", size: "full" },
        { id: "tasks", size: "third" },
      ],
    };
    const html = render();
    expect(html.indexOf(WAITING_ROW)).toBeLessThan(html.indexOf(TASK_ROW));
  });

  it("keeps a removed queue's work on the page as a line that puts it back", () => {
    state.forYou = queue({ waiting_on_you: [waitingItem] });
    state.layout = { panels: [{ id: "tasks", size: "third" }] };
    const html = render();
    expect(html).not.toContain(WAITING_ROW);
    expect(html).toContain("Waiting on you: 1 waiting, not on your page");
    expect(html).toContain("Put it back");
  });

  it("says nothing about a removed queue with nothing in it", () => {
    state.forYou = queue({ waiting_on_you: [waitingItem] });
    state.layout = { panels: [{ id: "waiting", size: "third" }] };
    expect(render()).not.toContain("not on your page");
  });

  it("offers to arrange the page from its header", () => {
    state.forYou = queue({ waiting_on_you: [waitingItem] });
    expect(render()).toContain("Edit layout");
  });
});

describe("ForYouView customising (#540)", () => {
  it("keeps a panel off the screen when the member has put it away", () => {
    state.forYou = queue({ waiting_on_you: [waitingItem] });
    state.calls = [call()];
    expect(render()).toContain("Recent calls");

    state.hidden = ["recent_calls"];
    expect(render()).not.toContain("Recent calls");
  });

  it("honours the same preference on a caught-up morning", () => {
    // TWO STATES, ONE PREFERENCE. The dashboard renders the measures in a
    // working queue AND under the caught-up card, and the second one is exactly
    // where a preference gets forgotten — it is the branch nobody looks at while
    // building the busy one.
    state.forYou = queue();
    state.calls = [call()];
    const busy = render();
    expect(busy).toContain("You&#x27;re all caught up.");
    expect(busy).toContain("Recent calls");

    state.hidden = ["recent_calls"];
    expect(render()).not.toContain("Recent calls");
  });

  it("offers no way to hide the queue", () => {
    // THE LINE. Hiding unclaimed work is not a preference — it is a way to stop
    // seeing customers nobody answered. Sending a queue id must change nothing,
    // and the shared module plus the API both refuse it; this is the third place,
    // asserting the SCREEN does not honour it either.
    state.forYou = queue({ waiting_on_you: [waitingItem] });
    state.hidden = ["waiting", "unassigned", "tasks"];
    const html = render();
    expect(html).toContain("Waiting on you");
    expect(html).toContain("Wendy Lead");
  });

  it("draws no empty grid when every measure is off", () => {
    // An empty grid still carries its gap, so the screen keeps a band of space
    // that reads as four panels failing to load.
    state.forYou = queue({ waiting_on_you: [waitingItem] });
    state.hidden = [
      "response_time",
      "pipeline",
      "satisfaction",
      "lead_sources",
    ];
    expect(render()).not.toContain("repeat(auto-fit,minmax(15rem,1fr))");
  });
});
