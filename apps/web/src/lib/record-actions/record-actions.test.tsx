/**
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCallActions } from "@/components/calls/call-actions";
import { buildContactActions } from "@/components/contacts/contact-record-actions";
import { buildScheduledActions } from "@/components/scheduled/scheduled-view";
import { buildTaskActions } from "@/components/tasks/task-actions";
import { buildConversationActions } from "@/components/thread/conversation-actions";
import type { ConversationActionsInput } from "@/components/thread/conversation-actions";
import { buildMessageActions } from "@/components/thread/message-actions";
import {
  RecordContextMenu,
  RecordOverflowMenu,
} from "@/components/ui/record-menu";
import { makeTranslate } from "@/i18n/translate";
import { actionIds, submenuItems, visibleActions } from './types';
import type { RecordAction } from './types';

// The builders live beside the surfaces that use them. Mocked so importing
// them pulls in no data layer: only the action DEFINITIONS are under test.
vi.mock(import("@/components/calls/call-button"), () => ({
  usePlaceCall: () => ({ place: vi.fn(), busy: false }),
}));



afterEach(cleanup);

const t = makeTranslate("en");

/** Every handler a builder asks for, as a no-op. Only WHAT is offered is under test. */
function noopRun(): unknown {
  return new Proxy({}, { get: () => () => {} });
}

function ids(menuRoot: ParentNode = document): string[] {
  return Array.from(
    menuRoot.querySelectorAll<HTMLElement>('[role="menu"] [data-action]'),
  ).map((el) => el.dataset.action ?? "");
}

/** What the ⋯ button lists. */
function fromOverflow(actions: RecordAction[]) {
  const view = render(<RecordOverflowMenu actions={actions} label="More" />);
  const trigger = screen.queryByRole("button", { name: "More" });
  if (trigger) fireEvent.keyDown(trigger, { key: "Enter" });
  const menu = { rendered: view.container.innerHTML !== "", listed: ids() };
  view.unmount();
  cleanup();
  return menu;
}

/** What a right-click on the record's row lists. */
function fromContextMenu(actions: RecordAction[]) {
  const view = render(
    <RecordContextMenu actions={actions}>
      <div data-testid="row">row</div>
    </RecordContextMenu>,
  );
  const notPrevented = fireEvent.contextMenu(screen.getByTestId("row"));
  const menu = { notPrevented, open: screen.queryByRole("menu") !== null, listed: ids() };
  view.unmount();
  cleanup();
  return menu;
}

/**
 * The contract for every record type, for one viewer: the ⋯ menu and the
 * right-click menu list the same actions in the same order, and that order is
 * `expected`. A viewer with nothing allowed gets no menu from either.
 */
function expectOneList(label: string, actions: RecordAction[], expected: string[]) {
  it(`${label}: ⋯ and right-click list the same actions, in order`, () => {
    const hasActions = expected.length > 0;
    expect(actionIds(actions)).toEqual(expected);
    expect(fromOverflow(actions)).toEqual({ rendered: hasActions, listed: expected });
    expect(fromContextMenu(actions)).toEqual({ notPrevented: !hasActions, open: hasActions, listed: expected });
  });
}

describe("#712 conversation", () => {
  const base = {
    t,
    state: {
      status: "open" as const,
      isSpam: false,
      pinned: false,
      unread: false,
      muted: false,
      followed: false,
      hears: true,
      laterKind: "snooze" as const,
      snoozedUntil: null,
      urgent: false,
      assignedUserId: null,
    },
    members: [{ id: "u-1", name: "Sam", isYou: true }, { id: "u-2", name: "Dana", isYou: false }],
    blocked: false,
    unblocking: false,
    surface: { openHref: "/inbox/c-1", hasCatchUp: false },
    run: noopRun() as Parameters<typeof buildConversationActions>[0]["run"],
  };
  const build = (canWrite: boolean, canDelete: boolean) =>
    buildConversationActions({ ...base, viewer: { canWrite, canDelete } });

  it("assigns nothing where there is only one person", () => {
    const alone = buildConversationActions({ ...base, members: base.members.slice(0, 1), viewer: { canWrite: true, canDelete: true } });
    expect(alone.find(({ id }) => id === "assign")?.allowed).toBe(false);
  });

  expectOneList("owner on an inbox row", build(true, true), [
    "open", "open-new-tab", "mark-unread", "assign", "close", "pin", "later", "mute", "stop-block-delete",
  ]);
  expectOneList("member on an inbox row (no records.delete)", build(true, false), [
    "open", "open-new-tab", "mark-unread", "assign", "close", "pin", "later", "mute", "stop-block-delete",
  ]);
  expectOneList("read-only on an inbox row", build(false, false), [
    "open", "open-new-tab", "mark-unread", "later", "mute",
  ]);

  const header = buildConversationActions({
    ...base,
    viewer: { canWrite: true, canDelete: true },
    surface: { hasCatchUp: true },
    optOut: { optedOut: false, carrierEnforced: false },
  });
  expectOneList("owner in the thread header", header, [
    "mark-unread", "catch-up", "assign", "close", "pin", "later", "mute", "stop-block-delete",
  ]);

  for (const optedOut of [false, true]) {
    expectOneList(`somebody who may only look, texts ${optedOut ? "stopped" : "going"} (D335)`, buildConversationActions({
      ...base,
      viewer: { canWrite: false, canDelete: false },
      surface: { hasCatchUp: false },
      optOut: { optedOut, carrierEnforced: false },
    }), ["mark-unread", "later", "mute"]);
  }

  const behind = (over: Partial<ConversationActionsInput>) => {
    const list = buildConversationActions({ ...base, viewer: { canWrite: true, canDelete: true }, ...over });
    return visibleActions(list).find((action) => action.id === "stop-block-delete")?.inside ?? [];
  };

  it("puts spam, block, stopping texts and delete behind one line, with only delete in red", () => {
    const inside = behind({ optOut: { optedOut: false, carrierEnforced: false } });
    expect(actionIds(inside)).toEqual(["spam", "block", "opt-out", "delete"]);
    expect(inside.filter((action) => action.destructive).map((action) => action.id)).toEqual(["delete"]);
    expect(actionIds(behind({ viewer: { canWrite: true, canDelete: false } }))).toEqual(["spam", "block"]);
  });

  expectOneList("a blocked spam sender: taking it back is one press, and delete needs no line of its own",
    buildConversationActions({
      ...base,
      surface: { hasCatchUp: false },
      state: { ...base.state, isSpam: true },
      blocked: true,
      viewer: { canWrite: true, canDelete: true },
    }), ["mark-unread", "assign", "close", "pin", "later", "mute", "spam", "unblock", "delete"]);

  it("offers one line about alerts, by what this person hears now", () => {
    const alerts = (over: Partial<ConversationActionsInput["state"]>) => {
      const list = buildConversationActions({ ...base, state: { ...base.state, ...over }, viewer: { canWrite: true, canDelete: true } });
      return visibleActions(list).filter((action) => ["mute", "unmute", "follow"].includes(action.id))
        .map((action) => [action.id, submenuItems(action).map((item) => item.id).includes("unfollow")]);
    };
    expect(alerts({})).toEqual([["mute", false]]);
    expect(alerts({ followed: true })).toEqual([["mute", true]]);
    expect(alerts({ hears: false })).toEqual([["follow", false]]);
    expect(alerts({ muted: true })).toEqual([["unmute", false]]);
  });

  it("offers to take the urgent mark off only while it is on", () => {
    const urgent = { ...base, state: { ...base.state, urgent: true } };
    expect(actionIds(buildConversationActions({ ...urgent, viewer: { canWrite: true, canDelete: true } }))).toContain("not-urgent");
    expect(actionIds(buildConversationActions({ ...urgent, viewer: { canWrite: false, canDelete: false } }))).not.toContain("not-urgent");
    expect(actionIds(header)).not.toContain("not-urgent");
  });

  it("swaps Remind me later for Bring back while deferred, and the opt-out for the carrier note after a STOP", () => {
    const deferred = buildConversationActions({
      ...base,
      state: { ...base.state, snoozedUntil: "2026-12-01T09:00:00Z" },
      viewer: { canWrite: true, canDelete: false },
      optOut: { optedOut: true, carrierEnforced: true },
    });
    const listed = actionIds(deferred);
    expect(listed).toContain("unsnooze");
    expect(listed).not.toContain("later");
    expect(listed).toContain("carrier-stop");
    expect(listed).not.toContain("opt-out");
    expect(listed).not.toContain("opt-in");
  });

  it("offers to allow texts again only to a member who may text from the number", () => {
    const optedOut = (canOptIn: boolean) =>
      actionIds(
        buildConversationActions({
          ...base,
          viewer: { canWrite: true, canDelete: false },
          optOut: { optedOut: true, carrierEnforced: false, canOptIn },
        }),
      );
    expect(optedOut(true)).toContain("opt-in");
    expect(optedOut(false)).not.toContain("opt-in");
  });

  it("#722: offers Close and Reopen only when the server's list has them", () => {
    const withMoves = (status: "open" | "closed", allowedActions: string[]) =>
      actionIds(
        buildConversationActions({
          ...base,
          state: { ...base.state, status, allowedActions },
          viewer: { canWrite: true, canDelete: false },
        }),
      );
    expect(withMoves("open", ["mark_waiting", "close"])).toContain("close");
    expect(withMoves("open", ["mark_waiting"])).not.toContain("close");
    expect(withMoves("closed", ["reopen"])).toContain("reopen");
    expect(withMoves("closed", [])).not.toContain("reopen");
  });

  it("#722: offers to wait until they write back, and Mark as open once it does", () => {
    const withMoves = (status: "open" | "waiting" | "closed", allowedActions: string[]) => {
      const list = visibleActions(buildConversationActions({
        ...base,
        state: { ...base.state, status, allowedActions },
        viewer: { canWrite: true, canDelete: false },
      }));
      return [...list.map((action) => action.id), ...list.filter((action) => action.id === "later").flatMap((action) => submenuItems(action).map((item) => item.id))];
    };
    expect(withMoves("open", ["mark_waiting", "close"])).toContain("reply");
    expect(withMoves("open", ["mark_waiting", "close"])).not.toContain("stop-waiting");
    expect(withMoves("waiting", ["mark_open", "close"])).toContain("stop-waiting");
    expect(withMoves("waiting", ["mark_open", "close"])).not.toContain("reply");
    expect(withMoves("closed", ["reopen"])).not.toContain("reply");
  });
});

describe("#712 message", () => {
  const base = {
    t,
    message: { body: "Running late", direction: "inbound" as const, pinned: false, done: false },
    completable: true,
    canEdit: false,
    canWrite: true,
    hasTask: false,
    details: "",
    retryable: false,
    retrying: false,
    deleting: false,
    run: noopRun() as Parameters<typeof buildMessageActions>[0]["run"],
  };
  expectOneList("owner", buildMessageActions({ ...base, canDelete: true }), [
    "make-task", "done", "copy-text", "pin", "delete",
  ]);
  expectOneList("member (no records.delete)", buildMessageActions({ ...base, canDelete: false }), [
    "make-task", "done", "copy-text", "pin",
  ]);
  expectOneList("a text that became a task", buildMessageActions({ ...base, hasTask: true, canDelete: false }), [
    "open-task", "make-task", "done", "copy-text", "pin",
  ]);
  expectOneList(
    "a member on the note they wrote",
    buildMessageActions({ ...base, message: { ...base.message, direction: "note" }, canEdit: true, canDelete: true }),
    ["make-task", "done", "copy-text", "pin", "edit", "note-files", "delete"],
  );
  expectOneList(
    "owner on a failed send",
    buildMessageActions({
      ...base,
      message: { body: "On my way", direction: "outbound", pinned: true, done: false },
      completable: false,
      retryable: true,
      canDelete: true,
    }),
    ["retry", "copy-text", "pin", "delete"],
  );

  it("names the delete for a note as a note", () => {
    const note = buildMessageActions({
      ...base,
      message: { body: "x", direction: "note", pinned: false, done: false },
      canDelete: true,
    });
    expect(note.find((a) => a.id === "delete")?.label).toBe("Delete note");
  });

  it.each([[true, 1], [false, 0]])("offers a note's files to a member who can write notes: %s", (canWrite, offered) => {
    const note = buildMessageActions({
      ...base,
      message: { body: "x", direction: "note", pinned: false, done: false },
      canDelete: false,
      canWrite,
    });
    expect(note.filter((a) => a.id === "note-files" && a.allowed)).toHaveLength(offered);
  });
});

describe("#712 call", () => {
  const base = {
    t,
    hasVoicemail: true,
    canCallBack: true,
    canWrite: true,
    blocked: false,
    unblocking: false,
    contactId: "k-1" as string | null,
    callerE164: "+12125550123" as string | null,
    // What a call row passes (#734): the row keeps one action, the menu the rest.
    messageHref: "/inbox/c-1" as string | null,
    contactHref: "/contacts/k-1" as string | null,
    detailsHref: "/calls/s-1" as string | null,
    calling: false,
    deletingCall: false,
    deletingVoicemail: false,
    run: noopRun() as Parameters<typeof buildCallActions>[0]["run"],
  };
  expectOneList("owner", buildCallActions({ ...base, canDelete: true }), [
    "call-back", "text", "contact", "details", "block", "delete-voicemail", "delete-call",
  ]);
  expectOneList("member (no records.delete)", buildCallActions({ ...base, canDelete: false }), [
    "call-back", "text", "contact", "details", "block",
  ]);
  const reader = buildCallActions({ ...base, canDelete: false, canWrite: false });
  expectOneList("somebody who may only look (D335)", reader, ["text", "contact", "details"]);
  it("names the way into the conversation for somebody who can't text", () => {
    expect(visibleActions(reader)[0].label).toBe("Open conversation");
  });
  expectOneList(
    "member on a call from a withheld number",
    buildCallActions({
      ...base,
      canDelete: false,
      canCallBack: false,
      contactId: null,
      callerE164: null,
      messageHref: null,
      contactHref: null,
    }),
    ["details"],
  );
  expectOneList(
    "owner on a call with no voicemail",
    buildCallActions({ ...base, canDelete: true, hasVoicemail: false }),
    ["call-back", "text", "contact", "details", "block", "delete-call"],
  );
});

describe("#712 task", () => {
  const base = {
    t,
    task: { done: false, due_on: null, due_at: null },
    deleting: false,
    clock: { now: new Date("2026-11-10T12:00:00Z") },
    run: noopRun() as Parameters<typeof buildTaskActions>[0]["run"],
  };
  const row = {
    ...base,
    openHref: "/tasks?task=t-1",
    canCopyLink: true,
    people: [{ id: "u1", name: "Dana", isOn: false }, { id: "u2", name: "Sam", isOn: true }],
  };
  expectOneList("owner on a row", buildTaskActions({ ...row, hasAccess: true, canDelete: true }), [
    "open", "copy-link", "done", "assign", "due", "delete",
  ]);
  expectOneList("member on a row", buildTaskActions({ ...row, hasAccess: true, canDelete: false }), [
    "open", "copy-link", "done", "assign", "due",
  ]);
  expectOneList(
    "member without access to the source thread (#107)",
    buildTaskActions({ ...row, hasAccess: false, canDelete: false }),
    ["open", "copy-link"],
  );
  expectOneList(
    "owner in the detail panel",
    buildTaskActions({ ...base, hasAccess: true, canDelete: true, canCopyLink: false }),
    ["done", "due", "delete"],
  );
  expectOneList(
    "a task somebody gave a customer",
    buildTaskActions({ ...base, hasAccess: true, canDelete: true, canCopyLink: false, onRemoveCustomer: vi.fn() }),
    ["done", "due", "remove-customer", "delete"],
  );
  expectOneList(
    "member without access in the detail panel: nothing, so no menu (#713)",
    buildTaskActions({ ...base, hasAccess: false, canDelete: false, canCopyLink: false }),
    [],
  );
});

it("a task is given to somebody, or taken off them, from its menu", () => {
  const toggleAssignee = vi.fn();
  const assign = buildTaskActions({
    t,
    task: { done: false, due_on: null, due_at: null },
    hasAccess: true,
    canDelete: false,
    canCopyLink: false,
    deleting: false,
    clock: { now: new Date("2026-11-10T12:00:00Z") },
    people: [{ id: "u1", name: "Dana", isOn: false }, { id: "u2", name: "Sam", isOn: true }],
    run: { toggleAssignee } as unknown as Parameters<typeof buildTaskActions>[0]["run"],
  }).find((action) => action.id === "assign");
  expect(assign?.inside?.map(({ label, checked }) => [label, checked])).toStrictEqual([["Dana", false], ["Sam", true]]);
  void assign?.inside?.[0].onSelect?.();
  expect(toggleAssignee).toHaveBeenCalledWith("u1");
});

describe("#712 task: due date without dragging (WCAG 2.5.7)", () => {
  /** Tuesday afternoon, on the device's clock. */
  const now = new Date(2026, 10, 10, 15, 0);
  function choices(task: { due_on: string | null; due_at: string | null }) {
    const setDue = vi.fn();
    const list = buildTaskActions({
      t,
      task: { done: false, ...task },
      hasAccess: true,
      canDelete: false,
      deleting: false,
      canCopyLink: false,
      clock: { now },
      run: { open: vi.fn(), copyLink: vi.fn(), toggleDone: vi.fn(), requestDelete: vi.fn(), setDue },
    });
    const due = list.find((action) => action.id === "due");
    const items = due ? submenuItems(due) : [];
    const press = (label: string) => {
      items.find((item) => item.label === label)?.onSelect();
      return setDue.mock.lastCall?.[0];
    };
    return { labels: items.map((item) => item.label), press };
  }

  it("offers the same days as the calendar", () => {
    const { labels, press } = choices({ due_on: null, due_at: null });
    expect(labels).toEqual(["Today", "Tomorrow", "Next week"]);
    expect(press("Tomorrow")).toEqual({ day: "2026-11-11", time: null });
    expect(press("Next week")).toEqual({ day: "2026-11-16", time: null });
  });

  it("adds no time to a task that only had a day", () => {
    const { labels, press } = choices({ due_on: "2026-11-04", due_at: null });
    expect(labels).toEqual(["Today", "Tomorrow", "Next week", "Remove date"]);
    expect(press("Today")).toEqual({ day: "2026-11-10", time: null });
    expect(press("Remove date")).toBeNull();
  });

  it("keeps a time, unless it has passed today", () => {
    const { press } = choices({ due_on: null, due_at: new Date(2026, 10, 4, 9, 30).toISOString() });
    expect(press("Tomorrow")).toEqual({ day: "2026-11-11", time: "09:30" });
    expect(press("Today")).toEqual({ day: "2026-11-10", time: null });
  });
});

describe("#712 contact", () => {
  const base = {
    t,
    optedOut: false,
    carrierEnforced: false,
    blocked: false,
    unblocking: false,
    calling: false,
    openHref: "/contacts/k-1",
    run: noopRun() as Parameters<typeof buildContactActions>[0]["run"],
  };
  expectOneList(
    "owner",
    buildContactActions({ ...base, viewer: { canWrite: true, canDelete: true, canExport: true } }),
    ["open", "text", "call", "block", "opt-out", "delete"],
  );
  expectOneList(
    "member",
    buildContactActions({ ...base, viewer: { canWrite: true, canDelete: false, canExport: false } }),
    ["open", "text", "call", "block", "opt-out"],
  );
  expectOneList(
    "read-only",
    buildContactActions({ ...base, viewer: { canWrite: false, canDelete: false, canExport: false } }),
    ["open"],
  );
  for (const canOptIn of [true, false]) {
    expectOneList(
      canOptIn ? "member who may allow texts again" : "member who may not text this contact",
      buildContactActions({
        ...base,
        optedOut: true,
        viewer: { canWrite: true, canDelete: false, canExport: false, canOptIn },
      }),
      ["open", "block", ...(canOptIn ? ["opt-in"] : [])],
    );
  }
  expectOneList(
    "owner on a contact who sent STOP: a note, not a button",
    buildContactActions({
      ...base,
      optedOut: true,
      carrierEnforced: true,
      viewer: { canWrite: true, canDelete: true, canExport: true },
    }),
    ["open", "block", "carrier-stop", "delete"],
  );
  expectOneList(
    "owner on a contact opted out in the office: can opt back in",
    buildContactActions({
      ...base,
      optedOut: true,
      viewer: { canWrite: true, canDelete: true, canExport: true },
    }),
    ["open", "block", "opt-in", "delete"],
  );
  expectOneList(
    "owner on the contact's own page: the header has Text and Call",
    buildContactActions({
      ...base,
      openHref: undefined,
      viewer: { canWrite: true, canDelete: true, canExport: true },
    }),
    ["export", "block", "opt-out", "delete", "erase"],
  );
  expectOneList(
    "member on the contact's own page: no export, delete or erase",
    buildContactActions({
      ...base,
      openHref: undefined,
      viewer: { canWrite: true, canDelete: false, canExport: false },
    }),
    ["block", "opt-out"],
  );
});

describe("#712 scheduled text", () => {
  const list = buildScheduledActions({
    t,
    cancelling: false,
    run: noopRun() as Parameters<typeof buildScheduledActions>[0]["run"],
  });
  expectOneList("any member", list, ["open", "cancel"]);
});
