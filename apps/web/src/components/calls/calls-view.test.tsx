/**
 * @vitest-environment happy-dom
 *
 * #129 /calls surface: rows with honest outcomes, threaded rows link into
 * the inbox, unthreaded rows never dead-link, and the empty states speak the
 * feature's language.
 */
import { cleanup, fireEvent, render as mount, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Call } from "@/lib/api/types";
import { CallsView } from "./calls-view";

// Hoisted mock state the hooks read; tests seed it before rendering.
const state: {
  rows: Call[];
  isPending: boolean;
  isError: boolean;
  hasNextPage: boolean;
  isPlaceholderData: boolean;
  search: string;
  softphoneReady: boolean;
  role: string;
} = {
  rows: [],
  isPending: false,
  isError: false,
  hasNextPage: false,
  isPlaceholderData: false,
  search: "",
  softphoneReady: false,
  role: "owner",
};

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const callQueries = vi.hoisted(() => vi.fn());
const ringMe = vi.hoisted(() => vi.fn());

afterEach(() => {
  cleanup();
  state.isPlaceholderData = false;
  state.search = "";
  callQueries.mockClear();
  window.history.replaceState(null, "", "/");
  state.softphoneReady = false;
  state.role = "owner";
  ringMe.mockReset();
  vi.useRealTimers();
});

// #691: the delete menu is its own surface (call-actions.test.tsx); these tests
// are about the row, so a member who cannot delete keeps the row as it was.
vi.mock("@/components/blocked/block-number", () => ({
  useBlockedNumber: () => ({ blocked: undefined, canManage: true, unblock: vi.fn(), unblocking: false }),
  BlockNumberDialog: () => null,
}));
// The offer to text missed callers back has its own test (text-back-offer.test.tsx).
vi.mock("@/components/calls/text-back-offer", () => ({ TextBackOffer: () => null }));
vi.mock("@/lib/api/trash", () => ({
  useDeleteCall: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteVoicemail: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/hooks/use-records-delete", () => ({
  useCanDeleteRecords: () => false,
  useDeletedToast: () => () => undefined,
}));
vi.mock("@/lib/company/provider", () => ({ useCompanyId: () => "co-1", useActiveCompany: () => ({ role: state.role }) }));
vi.mock("@/lib/api/calls", () => ({
  useCalls: (outcome?: string, reason?: string) => {
    callQueries(outcome, reason);
    return {
      data: { pages: [{ data: state.rows, next_cursor: null }] },
      isPending: state.isPending,
      isError: state.isError,
      hasNextPage: state.hasNextPage,
      isPlaceholderData: state.isPlaceholderData,
      isFetchingNextPage: false,
      fetchNextPage: vi.fn(),
      refetch: vi.fn(),
    };
  },
  // Push-to-wake re-ring mutation (fired only when ?call is present + ready).
  useRingMe: () => ({ mutateAsync: ringMe }),
}));

// The Dialer (in the Calls header) reaches for the company's numbers and the
// softphone; the push-to-wake effect reads the URL; the #210 Ongoing card
// reads the member roster. Stub them all so this render test needs no live
// env/client/router.
// The dialer correlates the typed number against contacts; the real module
// pulls in the API client, whose env validates NEXT_PUBLIC_* at import time.
const dialerLookups = vi.hoisted(() => [] as { enabled?: boolean }[]);
vi.mock("@/lib/api/contacts", () => ({
  useContacts: (_q: string, options: { enabled?: boolean }) => {
    dialerLookups.push(options);
    return { data: { pages: [] } };
  },
}));

vi.mock("@/lib/api/numbers", () => ({
  useNumbers: () => ({ data: { data: [] } }),
}));
vi.mock("@/lib/api/team", () => ({
  useMembers: () => ({
    data: { data: [{ user_id: "u-sam", display_name: "Sam Mason" }] },
  }),
}));
vi.mock("@/lib/softphone/provider", () => ({
  useSoftphone: () => state.softphoneReady ? { ready: true, calls: [] } : null,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(state.search),
  // #459: the dialer routes to compose and to /contacts, so the view now pulls
  // a router in through it.
  useRouter: () => router,
  usePathname: () => "/calls",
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

function render(): string {
  return renderToStaticMarkup(<CallsView />);
}

describe("CallsView (#129)", () => {
  it("restores the call outcome and keeps other parameters when it changes", () => {
    window.history.replaceState(null, "", "/calls?outcome=voicemail&view=compact");
    state.search = window.location.search;
    const view = mount(<CallsView />);
    expect(callQueries).toHaveBeenCalledWith("voicemail", undefined);

    fireEvent.click(screen.getByRole("radio", { name: "Missed" }));
    expect(window.location.search).toBe("?outcome=missed&view=compact");

    state.search = "?outcome=unknown&view=compact";
    view.rerender(<CallsView />);
    expect(callQueries.mock.calls.at(-2)).toEqual([undefined, undefined]);
  });

  it("renders contact name, the missed pill, and a call back (#734)", () => {
    state.rows = [call()];
    state.isPending = false;
    state.isError = false;
    const html = render();
    expect(html).toContain("Dana Roofer");
    expect(html).toContain("Missed");
    expect(html).toContain('aria-label="Call back Dana Roofer"');
    expect(html).toContain('href="/calls/');
    expect(html).not.toContain('href="/inbox/conv-1"');
  });

  it("shows answered talk time and formats an unknown caller's number", () => {
    state.rows = [
      call({
        id: "call-2",
        contact_name: null,
        contact_id: null,
        outcome: "answered",
        forward_seconds: 272,
      }),
    ];
    const html = render();
    expect(html).toContain("Answered, 4 min");
    expect(html).toContain("(613) 555-1000");
  });

  it("never dead-links an unthreaded call (anonymous caller)", () => {
    state.rows = [
      call({
        id: "call-3",
        caller_e164: null,
        contact_name: null,
        contact_id: null,
        conversation_id: null,
        outcome: "answered",
        forward_seconds: 60,
      }),
    ];
    const html = render();
    expect(html).toContain("Unknown caller");
    // The avatar has nobody to picture, so it is not "UC".
    expect(html).toContain(">?</span>");
    // Scheduled is a tab above the log, not a link from the call.
    expect(html.replaceAll('href="/inbox/scheduled"', "")).not.toContain('href="/inbox/');
  });

  it("D38: outbound rows speak from the crew's side and a no-answer is never a warning pill", () => {
    state.rows = [
      call({
        id: "call-out-1",
        direction: "outbound",
        outcome: "answered",
        forward_seconds: 192,
      }),
      call({
        id: "call-out-2",
        direction: "outbound",
        outcome: "missed",
        forward_seconds: 0,
      }),
    ];
    mount(<CallsView />);
    const recent = screen.getByRole("region", { name: "Recent calls" });
    expect(within(recent).getByText("You called, 3 min")).toBeInstanceOf(Element);
    expect(within(recent).getByText("Called, no answer")).toBeInstanceOf(Element);
    expect(within(recent).queryByText("Missed")).toBeNull();
    // The warning tint is reserved for inbound misses (accent budget).
    expect(recent.innerHTML).not.toContain("bg-warning/10");
  });

  it("D42: empty state says calls will land here and points at the missed-calls settings, never billing", () => {
    state.rows = [];
    const html = render();
    expect(html).toContain("Calls to your business number will show up here.");
    expect(html).toContain("Ones nobody answers go to your voicemail.");
    expect(html).not.toContain("Calling add-on");
    expect(html).toContain('href="/settings/missed-calls"');
    expect(html).not.toContain('href="/settings/billing"');
  });

  it("offers no keypad and no settings to somebody who can only look", () => {
    state.rows = [];
    state.role = "read_only";
    const html = render();
    expect(html).not.toContain("Dial");
    expect(html).not.toContain('href="/settings/missed-calls"');
  });

  it("#133: each row carries a muted direction glyph next to the outcome", () => {
    state.rows = [
      call({ id: "in-missed", outcome: "missed" }),
      call({ id: "in-answered", outcome: "answered", forward_seconds: 30 }),
      call({
        id: "out-answered",
        direction: "outbound",
        outcome: "answered",
        forward_seconds: 30,
      }),
    ];
    const html = render();
    expect(html).toContain("lucide-phone-missed");
    expect(html).toContain("lucide-phone-incoming");
    expect(html).toContain("lucide-phone-outgoing");
  });

  it("#734: an anonymous call offers no text to a number it does not have", () => {
    state.rows = [
      call({
        id: "unthreaded",
        conversation_id: null,
        caller_e164: null,
        contact_name: null,
        contact_id: null,
        outcome: "answered",
        forward_seconds: 60,
      }),
    ];
    let html = render();
    expect(html).not.toContain("/inbox/new");
    expect(html).not.toContain("Not linked to a conversation");

    state.rows = [call()];
    html = render();
    expect(html).not.toContain("Not linked to a conversation");
  });
});

/**
 * #210: the Ongoing card — a live (outcome-null) row pins above the log with
 * the caller and whoever holds the line; it leaves the log below (never
 * rendered twice) and the card is absent when nothing is live.
 */
describe("CallsView Ongoing card (#210)", () => {
  it("pins a ringing live call above the log and out of it", () => {
    state.rows = [
      call({
        id: "call-live",
        outcome: null,
        state: "ringing",
        answered_at: null,
      }),
      call({ id: "call-done", contact_name: "Old Caller", contact_id: "ct-2" }),
    ];
    const html = render();
    expect(html).toContain("Ongoing");
    expect(html).toContain("Ringing…");
    expect(html).toContain("Old Caller");
    // The live row left the log: CallRow's null-outcome label never renders.
    expect(html).not.toContain("In progress");
  });

  it("names the member on an answered live call", () => {
    state.rows = [
      call({
        id: "call-live",
        outcome: null,
        state: "answered",
        answered_by_user_id: "u-sam",
        answered_at: new Date(Date.now() - 30_500).toISOString(),
      }),
    ];
    const html = render();
    expect(html).toContain("With Sam Mason");
    expect(html).not.toContain("Ringing…");
  });

  it("renders no Ongoing section when every row is resolved", () => {
    state.rows = [call()];
    const html = render();
    expect(html).not.toContain("Ongoing");
  });
});

describe("CallsView filters", () => {
  it("#725: removing the reason chip rewrites the URL without a router navigation", () => {
    state.rows = [call()];
    state.search = "reason=after_hours";
    window.history.replaceState(null, "", "/calls?reason=after_hours");
    const replace = vi.spyOn(window.history, "replaceState");
    mount(<CallsView />);
    fireEvent.click(screen.getByRole("button", { name: /^Remove .* filter$/ }));
    expect(replace).toHaveBeenCalledWith(null, "", "/calls");
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("the closed dialer looks up no contacts", () => {
    dialerLookups.length = 0;
    state.rows = [call()];
    render();
    expect(dialerLookups.length).toBeGreaterThan(0);
    expect(dialerLookups.every((options) => options.enabled === false)).toBe(true);
  });

  it("dims a filter's borrowed rows until its own land", () => {
    state.rows = [call()];
    state.isPlaceholderData = true;
    let html = render();
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("opacity-60");
    state.isPlaceholderData = false;
    html = render();
    expect(html).not.toContain("opacity-60");
  });
});

it("retries a transfer wake once when the initial leg is recent", async () => {
  vi.useFakeTimers();
  const transferId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const sessionId = "428c31b6-7af4-4bcb-b7f5-5013ef9657c1";
  state.search = `call=${sessionId}&transfer=${transferId}`;
  state.softphoneReady = true;
  ringMe.mockResolvedValue({ rang: false, reason: "recent_leg" });
  mount(<CallsView />);

  expect(ringMe).toHaveBeenCalledExactlyOnceWith({ sessionId, transferId });
  await vi.advanceTimersByTimeAsync(12_000);
  expect(ringMe).toHaveBeenCalledTimes(2);
});

it("asks for no ring when the link carries something other than a call id", () => {
  state.search = "call=..%2F..%2Fsettings&transfer=x";
  state.softphoneReady = true;
  mount(<CallsView />);
  expect(ringMe).not.toHaveBeenCalled();
});

/**
 * #134/D42: calling is included on every plan — the #133 module-off banner
 * retired with the module. The log renders no module state at all.
 */
describe("CallsView after the voice-module retirement (#134/D42)", () => {
  it("never renders the old module-off banner or a billing pointer", () => {
    state.rows = [call()];
    const html = render();
    expect(html).not.toContain("Calls land here, but calling is off");
    expect(html).not.toContain("Calling add-on");
    expect(html).not.toContain('href="/settings/billing"');
  });
});
