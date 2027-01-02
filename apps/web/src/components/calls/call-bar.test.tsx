// @vitest-environment happy-dom

/**
 * @vitest-environment happy-dom
 *
 * #211 outbound parity: call bar gating. The transfer/consult affordance
 * lights on a SERVER-ADDRESSABLE signal (a successful GET /v1/calls/live/:session
 * read), never on mere sessionId presence (C1): a 4-part outbound call that fell
 * to the legacy webhook path (kill switch or a pre-#211 worker rollback) still
 * carries a sessionId but has no DO to address, so /live 404s and the transfer
 * button never acts. #516 changed HOW that is expressed — disabled rather than
 * absent, matching both phones — because an absent control reads as a missing
 * feature; the requirement that it cannot act is unchanged.
 * Placement/dialing UX stays SDK-driven ("Calling…").
 */
import { cleanup, fireEvent, render as mount, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CallInfo } from "@/lib/softphone/state";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { CallBar } from "./call-bar";
import type { CallWork } from "./call-work";

// Hoisted mock state the hooks read; each test seeds it before rendering.
const state: {
  calls: CallInfo[];
  activeId: string | null;
  alertsPaused: boolean;
  live: { isSuccess: boolean; data?: { conversation_id: string | null } };
  work: CallWork | null;
  canWrite: boolean;
  consultation: { sessionId: string; originalCallId: string; targetName: string; senderLegId: string } | null;
} = {
  calls: [],
  activeId: null,
  alertsPaused: true,
  live: { isSuccess: false, data: undefined },
  work: null,
  canWrite: true,
  consultation: null,
};

const actions = vi.hoisted(() => ({ startConsult: vi.fn(), endConsult: vi.fn() }));
const openNewTask = vi.hoisted(() => vi.fn());

vi.mock("@/components/tasks/new-task", () => ({ openNewTask }));
vi.mock("@/lib/hooks/use-may", () => ({ useCanWrite: () => state.canWrite }));
// What a conversation has open is call-work.test.tsx's business.
vi.mock("./call-work", () => ({ useCallWork: (conversationId: string | null) => (conversationId ? state.work : null) }));

// The live-call read is the serverAddressable probe; the targets/transfer hooks
// and the member roster are only reached once the menu opens, so plain stubs.
vi.mock("@/lib/api/calls", () => ({
  useLiveCall: () => ({
    isSuccess: state.live.isSuccess,
    data: state.live.data,
    isError: false,
  }),
  // #516: the card reads these to size its own "still looking" window, so the
  // mock has to carry them — a mocked-away constant becomes NaN in the timeout
  // and the give-up would fire on the first tick.
  LIVE_NOTE_LOOKUP_ATTEMPTS: 4,
  LIVE_NOTE_LOOKUP_INTERVAL_MS: 1200,
  useTransferTargets: () => ({
    isPending: false,
    data: { targets: [{ user_id: "sam", busy: false, has_push_channel: true }] },
  }),
  useTransferCall: () => ({ isPending: false, mutate: vi.fn() }),
}));
vi.mock("@/lib/api/team", () => ({
  useMembers: () => ({ data: { data: [{ user_id: "sam", display_name: "Sam" }] } }),
}));
vi.mock("@/lib/api/notifications", () => ({
  useNotificationsUnreadCount: () => ({ data: { alert_pause: { push_paused: state.alertsPaused } }, isPending: false }),
}));
vi.mock("@/lib/softphone/provider", () => ({
  useSoftphone: () => ({
    ready: true,
    error: null,
    calls: state.calls,
    activeId: state.activeId,
    activeCall: state.calls.find((c) => c.id === state.activeId) ?? null,
    placeCall: vi.fn(),
    answer: vi.fn(),
    hangup: vi.fn(),
    toggleHold: (id: string) => {
      const call = state.calls.find((item) => item.id === id)!;
      call.phase = call.phase === "active" ? "held" : "active";
      state.activeId = call.phase === "active" ? id : null;
    },
    toggleMute: vi.fn(),
    sendDtmf: vi.fn(),
    dismiss: vi.fn(),
    consultation: state.consultation,
    ...actions,
  }),
}));


function outboundCall(overrides: Partial<CallInfo> = {}): CallInfo {
  return {
    id: "c1",
    sessionId: "sess-out-1",
    peer: { name: "Dana Roofer", number: "+16135551000" },
    direction: "outbound",
    phase: "active",
    muted: false,
    activeSince: Date.now() - 5000,
    ...overrides,
  };
}

function render(): string {
  mount(<CallBar />);
  return document.querySelector("[data-call-bar]")?.outerHTML ?? "";
}

/**
 * The markup of ONE button, by its aria-label.
 *
 * #516 turned "is the control there" into "is the control enabled", and
 * asserting `disabled` against the whole card would pass on any disabled
 * button in the row — the notes button sits right next to transfer and is
 * disabled in most of these cases, so a card-wide check would have been green
 * for the wrong reason in exactly the tests that matter.
 */
function buttonByLabel(html: string, label: string): string {
  const start = html.lastIndexOf("<button", html.indexOf(`aria-label="${label}"`));
  if (start === -1) return "";
  return html.slice(start, html.indexOf("</button>", start));
}

/**
 * The ATTRIBUTE, not the substring. Every button in this card carries
 * `disabled:pointer-events-none disabled:opacity-50` in its Tailwind class
 * list, so a `toContain("disabled")` check reads true for an enabled button —
 * it passed the two negative cases and failed the positive one, which is the
 * useful direction for a mistake to fail in.
 */
function isDisabled(buttonHtml: string): boolean {
  return / disabled(=""|[ >])/.test(buttonHtml);
}

const transferButton = (html: string) =>
  buttonByLabel(html, "Transfer this call");
const notesButton = (html: string) =>
  buttonByLabel(html, "Finding this call's conversation…");

afterEach(() => {
  cleanup();
  state.calls = [];
  state.activeId = null;
  state.alertsPaused = true;
  state.live = { isSuccess: false, data: undefined };
  state.consultation = null;
  state.work = null;
  state.canWrite = true;
  openNewTask.mockReset();
  actions.startConsult.mockReset();
  actions.endConsult.mockReset();
  vi.unstubAllGlobals();
});

it("offers a separate talk-first action and controls for a connected consult", async () => {
  state.calls = [outboundCall()];
  state.activeId = "c1";
  state.live = { isSuccess: true };
  actions.startConsult.mockResolvedValue(undefined);
  actions.endConsult.mockResolvedValue(undefined);
  const view = mount(<CallBar />);
  fireEvent.click(screen.getByRole("button", { name: "Transfer this call" }));
  expect(screen.getByRole("button", { name: "Transfer to Sam" })).toBeInstanceOf(Element);
  expect(screen.getByText("Push alerts set up")).toBeInstanceOf(Element);
  fireEvent.click(screen.getByRole("button", { name: "Talk first with Sam" }));
  await waitFor(() => expect(actions.startConsult).toHaveBeenCalledWith("sess-out-1", "sam", "Sam"));

  state.consultation = { sessionId: "sess-out-1", originalCallId: "c1", targetName: "Sam", senderLegId: "consult-leg" };
  state.calls = [outboundCall({ phase: "held" }), outboundCall({ id: "consult-leg", sessionId: null })];
  state.activeId = "consult-leg";
  view.rerender(<CallBar />);
  fireEvent.click(screen.getByRole("button", { name: "Hand over" }));
  await waitFor(() => expect(actions.endConsult).toHaveBeenCalledWith("complete"));
  await waitFor(() =>
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Back to caller" }).disabled,
    ).toBe(false),
  );
  fireEvent.click(screen.getByRole("button", { name: "Back to caller" }));
  await waitFor(() => expect(actions.endConsult).toHaveBeenCalledWith("cancel"));
});

it("keeps teammate details above the wrapping transfer actions", () => {
  state.calls = [outboundCall()];
  state.activeId = "c1";
  state.live = { isSuccess: true };
  mount(<CallBar />);
  fireEvent.click(screen.getByRole("button", { name: "Transfer this call" }));
  const name = screen.getByText("Sam");
  const actionRow = screen.getByRole("button", { name: "Transfer to Sam" }).parentElement;
  expect(name.classList.contains("truncate")).toBe(false);
  expect(name.parentElement?.nextElementSibling).toBe(actionRow);
  expect(actionRow?.classList.contains("flex-wrap")).toBe(true);
  expect(actionRow?.contains(screen.getByRole("button", { name: "Talk first with Sam" }))).toBe(true);
});

it("moves the focused hold button to Resume and back", () => {
  state.calls = [outboundCall()];
  state.activeId = "c1";
  const view = mount(<CallBar />);
  const hold = screen.getByRole("button", { name: "Put on hold" });
  expect(screen.getByText("On a call").closest<HTMLElement>("[data-phase]")?.dataset.phase).toBe("active");
  hold.focus();
  fireEvent.click(hold);
  view.rerender(<CallBar />);
  const resume = screen.getByRole("button", { name: /Resume/ });
  expect(screen.getByText("On hold").closest<HTMLElement>("[data-phase]")?.dataset.phase).toBe("held");
  expect(document.activeElement).toBe(resume);
  fireEvent.click(resume);
  view.rerender(<CallBar />);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Put on hold" }));
});

it("retries a blocked ringtone on interaction and stops it when ringing ends", async () => {
  const play = vi.fn()
    .mockRejectedValueOnce(new DOMException("Autoplay blocked", "NotAllowedError"))
    .mockResolvedValue(undefined);
  const pause = vi.fn();
  vi.stubGlobal("Audio", class {
    play = play;
    pause = pause;
  });
  state.alertsPaused = false;
  state.calls = [outboundCall({ direction: "inbound", phase: "ringing" })];
  const view = mount(<CallBar />);
  expect(screen.getByRole("alert").textContent).toContain("Incoming call");
  expect(play).toHaveBeenCalledOnce();
  fireEvent.click(document.body);
  await waitFor(() => expect(play).toHaveBeenCalledTimes(2));

  state.activeId = "c1";
  state.calls = [outboundCall({ direction: "inbound" })];
  view.rerender(<CallBar />);
  expect(pause).toHaveBeenCalledOnce();
  fireEvent.keyDown(document.body, { key: "Enter" });
  expect(play).toHaveBeenCalledTimes(2);
});

it("keeps Answer exposed when New task opens over an existing ring", () => {
  state.calls = [outboundCall({ direction: "inbound", phase: "ringing" })];
  const onOpenChange = vi.fn();
  function tree(open: boolean) {
    return <>
      <CallBar />
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogTitle>New task</DialogTitle>
          <DialogDescription>Enter the task details.</DialogDescription>
          <input aria-label="Task name" defaultValue="Unsaved task" />
        </DialogContent>
      </Dialog>
    </>;
  }
  const view = mount(tree(false));
  view.rerender(tree(true));
  const answer = screen.getByRole("button", { name: "Answer" });
  expect(answer.closest("[data-call-bar]")?.parentElement?.parentElement).toBe(document.body);
  expect(answer.closest("[aria-hidden='true']")).toBeNull();
  expect(answer.getAttribute("aria-keyshortcuts")).toBe("Alt+Shift+A");
  fireEvent.pointerDown(answer, { button: 0, pointerType: "mouse" });
  fireEvent.click(answer);
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox", { name: "Task name" })).toHaveProperty("value", "Unsaved task");
});

describe("CallBar transfer gating (#211 C1)", () => {
  it("shows the transfer affordance on an active outbound call the server can address", () => {
    state.calls = [outboundCall()];
    state.activeId = "c1";
    state.live = { isSuccess: true, data: { conversation_id: null } };
    expect(render()).toContain("Transfer this call");
  });

  /**
   * #516 CHANGED WHAT "not addressable" LOOKS LIKE, and deliberately.
   *
   * #211 C1's requirement was that a call the server cannot address must not
   * offer a transfer that would fail — and it met it by REMOVING the button.
   * That is still met by disabling it, and removing it cost more than it
   * bought: the founder took a transferred call, saw no Messages and no
   * Transfer, and concluded the feature was missing. An absent control cannot
   * distinguish "not yet" from "not ever" from "not built".
   *
   * Both phones had already settled this the other way — InCallScreen.kt and
   * InCallView.swift each keep the control mounted and gate `enabled` — so the
   * web client was the odd one out, and these two tests were pinning the odd
   * one out in place.
   */
  it("disables, rather than removes, transfer when the live read has NOT succeeded", () => {
    // A 4-part call that fell to legacy carries a sessionId but is not
    // serverAddressable: /live never resolves, so the button must never act.
    state.calls = [outboundCall()];
    state.activeId = "c1";
    state.live = { isSuccess: false, data: undefined };
    const html = render();
    expect(html).toContain("Transfer this call");
    // The #211 requirement, still met: present, and inert.
    expect(isDisabled(transferButton(html))).toBe(true);
    // The rest of the card is still there; the member is on a live call.
    expect(html).toContain("Dana Roofer");
  });

  it("disables transfer when there is no sessionId at all", () => {
    state.calls = [outboundCall({ sessionId: null })];
    state.activeId = "c1";
    // A null sessionId disables useLiveCall, so it can never be successful.
    state.live = { isSuccess: false, data: undefined };
    expect(isDisabled(transferButton(render()))).toBe(true);
  });

  it("enables transfer once the server can address the session", () => {
    // The negative control for the two above: without this, disabling
    // everything forever would pass them both.
    state.calls = [outboundCall()];
    state.activeId = "c1";
    state.live = { isSuccess: true, data: { conversation_id: null } };
    expect(isDisabled(transferButton(render()))).toBe(false);
  });
});

describe("CallBar notes affordance (#516)", () => {
  it("keeps the notes button mounted while the thread is still being found", () => {
    // The reported bug: on a transferred call the conversation link can land a
    // beat after answer, and the button used to be absent until it did — which
    // on a failed resolve was forever. Mounted and honest instead.
    state.calls = [outboundCall()];
    state.activeId = "c1";
    state.live = { isSuccess: true, data: { conversation_id: null } };
    const html = render();
    expect(html).toContain("Finding this call's conversation…");
    expect(isDisabled(notesButton(html))).toBe(true);
  });

  it("links to the thread once it is known", () => {
    state.calls = [outboundCall()];
    state.activeId = "c1";
    state.live = { isSuccess: true, data: { conversation_id: "conv-7" } };
    const html = render();
    expect(html).toContain("/inbox/conv-7");
    expect(html).toContain("Open the conversation to take notes");
    // No stale pending copy left behind next to a working link.
    expect(html).not.toContain("Finding this call");
  });
});

describe("CallBar outbound placement UX (#211, SDK-driven)", () => {
  it("a placed-but-not-yet-answered outbound call reads 'Calling…' and offers no transfer", () => {
    state.calls = [outboundCall({ phase: "connecting", activeSince: null })];
    state.activeId = "c1";
    // Even a serverAddressable live read must not surface transfer before the
    // call is 'active'; dialing UX stays driven by the SDK phase.
    state.live = { isSuccess: true, data: { conversation_id: null } };
    const html = render();
    expect(html).toContain("Calling");
    expect(html).not.toContain("Transfer this call");
  });

  it("is absent entirely when no calls are live", () => {
    expect(render()).toBe("");
  });
});

describe("the customer's work during a call (D366)", () => {
  const onLine = () => {
    state.calls = [outboundCall()];
    state.activeId = "c1";
    state.live = { isSuccess: true, data: { conversation_id: "cv1" } };
  };

  it("says what is booked where their number stood, and opens it", () => {
    onLine();
    const handleOpen = vi.fn();
    state.work = { words: "Booked today 1 PM, Sam", detail: "Install the dishwasher", more: ", and 2 more", isVisit: true, isLate: false, handleOpen };
    mount(<CallBar />);
    expect(screen.queryByText("(613) 555-1000")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Booked today 1 PM, Sam\s*Install the dishwasher\s*, and 2 more/ }));
    expect(handleOpen).toHaveBeenCalledOnce();
  });

  it("keeps the number while nothing is open", () => {
    onLine();
    mount(<CallBar />);
    expect(screen.getByText("(613) 555-1000")).toBeInstanceOf(Element);
  });

  it("makes a task from the call that is going on", () => {
    onLine();
    mount(<CallBar />);
    fireEvent.click(screen.getByRole("button", { name: "New task" }));
    expect(openNewTask).toHaveBeenCalledWith({ conversationId: "cv1", contactName: "Dana Roofer", call: { sessionId: "sess-out-1" } });
  });

  it("waits with the task until it knows whose call it is", () => {
    onLine();
    state.live = { isSuccess: true, data: { conversation_id: null } };
    mount(<CallBar />);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "New task" }).disabled).toBe(true);
  });

  it("isn't offered to somebody who can't make tasks", () => {
    onLine();
    state.canWrite = false;
    mount(<CallBar />);
    expect(screen.queryByRole("button", { name: "New task" })).toBeNull();
  });

  it("tells panels and dialogs how far down it reaches", () => {
    onLine();
    const { unmount } = mount(<CallBar />);
    expect(document.documentElement.style.getPropertyValue("--call-bar")).toMatch(/px$/u);
    unmount();
    expect(document.documentElement.style.getPropertyValue("--call-bar")).toBe("");
  });
});
