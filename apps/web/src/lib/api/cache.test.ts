import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { emptyThread, findListRow, listApplyConversation, listPatchConversation, listSetUnread, pinMutationPatch, rowText, snippetFromMessage, threadApplyStatus, threadInversePatch, threadMergePage, threadPatchMessage, threadUpsertMessages } from './cache';
import type { ConversationListData, ThreadData } from './cache';
import { keys } from "./keys";
import type {
  ConversationListItem,
  Message,
} from "./types";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function message(
  id: string,
  createdAt: string,
  overrides: Partial<Message> = {},
): Message {
  return {
    id,
    conversation_id: "conv-1",
    direction: "outbound",
    body: `body-${id}`,
    status: "queued",
    segments: null,
    encoding: null,
    sent_by_user_id: "user-1",
    error_code: null,
    error_detail: null,
    telnyx_message_id: null,
    done_at: null,
    done_by_user_id: null,
    pinned_at: null,
    pinned_by_user_id: null,
    created_at: createdAt,
    attachments: [],
    ...overrides,
  };
}

function thread(pages: Message[][]): ThreadData {
  return {
    pages: pages.map((data, index) => ({
      data,
      next_cursor: index === pages.length - 1 ? null : `cursor-${index}`,
    })),
    pageParams: pages.map((_, index) =>
      index === 0 ? undefined : `cursor-${index - 1}`,
    ),
  };
}

function listItem(
  id: string,
  lastMessageAt: string,
  overrides: Partial<ConversationListItem> = {},
): ConversationListItem {
  return {
    id,
    company_id: "company-1",
    contact_id: `contact-${id}`,
    phone_number_id: "number-1",
    status: "open",
    is_spam: false,
    assigned_user_id: null,
    pinned_at: null,
    pinned_by_user_id: null,
    emergency_at: null,
    last_message_at: lastMessageAt,
    closed_at: null,
    created_at: "2026-06-01T00:00:00.000Z",
    updated_at: lastMessageAt,
    contact: {
      id: `contact-${id}`,
      name: `Contact ${id}`,
      phone_e164: "+14165550100",
    },
    tags: [],
    unread: false,
    last_message: {
      id: `message-${id}`,
      direction: "inbound",
      body: `snippet-${id}`,
      created_at: lastMessageAt,
      has_attachments: false,
      attachment_count: 0,
      attachment_kind: null,
    },
    ...overrides,
  };
}

function list(pages: ConversationListItem[][]): ConversationListData {
  return {
    pages: pages.map((data, index) => ({
      data,
      next_cursor: index === pages.length - 1 ? null : `cursor-${index}`,
    })),
    pageParams: pages.map((_, index) =>
      index === 0 ? undefined : `cursor-${index - 1}`,
    ),
  };
}

const T1 = "2026-06-01T10:00:00.000Z";
const T2 = "2026-06-01T11:00:00.000Z";
const T3 = "2026-06-01T12:00:00.000Z";
const T4 = "2026-06-01T13:00:00.000Z";

// ---------------------------------------------------------------------------
// Thread reducers (message.created / message.status / send results)
// ---------------------------------------------------------------------------

describe(threadMergePage, () => {
  it("drops what somebody deleted and keeps older pages", () => {
    const existing = thread([[message("m4", T4), message("m3", T3), message("m2", T2)], [message("m1", T1)]]);
    const next = threadMergePage(existing, [message("m4", T4), message("m2", T2)]);
    expect(next.pages.map((page) => page.data.map((m) => m.id))).toEqual([["m4", "m2"], ["m1"]]);
  });
});

describe(threadUpsertMessages, () => {
  it("prepends an unseen message into page 1, newest first", () => {
    const existing = thread([[message("m2", T2), message("m1", T1)]]);
    const next = threadUpsertMessages(existing, [message("m3", T3)]);
    expect(next.pages[0].data.map((m) => m.id)).toEqual(["m3", "m2", "m1"]);
  });

  it("replaces an existing message in place instead of duplicating it", () => {
    const existing = thread([
      [message("m2", T2), message("m1", T1, { status: "queued" })],
    ]);
    const next = threadUpsertMessages(existing, [
      message("m1", T1, { status: "delivered" }),
    ]);
    expect(next.pages[0].data.map((m) => m.id)).toEqual(["m2", "m1"]);
    expect(next.pages[0].data[1].status).toBe("delivered");
  });

  it("replaces on later pages too (page-1 merges never duplicate history)", () => {
    const existing = thread([
      [message("m3", T3)],
      [message("m2", T2), message("m1", T1)],
    ]);
    const next = threadUpsertMessages(existing, [
      message("m2", T2, { status: "delivered" }),
      message("m4", T4),
    ]);
    expect(next.pages[0].data.map((m) => m.id)).toEqual(["m4", "m3"]);
    expect(next.pages[1].data.map((m) => m.id)).toEqual(["m2", "m1"]);
    expect(next.pages[1].data[0].status).toBe("delivered");
  });

  it("keeps (created_at, id) DESC ordering when merging older fetches", () => {
    const existing = thread([[message("m3", T3)]]);
    const next = threadUpsertMessages(existing, [
      message("m1", T1),
      message("m4", T4),
      message("m2", T2),
    ]);
    expect(next.pages[0].data.map((m) => m.id)).toEqual([
      "m4",
      "m3",
      "m2",
      "m1",
    ]);
  });

  it("seeds an empty thread when none is cached", () => {
    const next = threadUpsertMessages(undefined, [message("m1", T1)]);
    expect(next.pages[0].data.map((m) => m.id)).toEqual(["m1"]);
    expect(next.pages[0].next_cursor).toBeNull();
  });

  it("returns the same reference when nothing changed", () => {
    const m1 = message("m1", T1);
    const existing = thread([[m1]]);
    expect(threadUpsertMessages(existing, [m1])).toBe(existing);
    expect(threadUpsertMessages(existing, [])).toBe(existing);
  });

  it("emptyThread produces a mergeable single page", () => {
    const seeded = threadUpsertMessages(emptyThread(), [message("m1", T1)]);
    expect(seeded.pages).toHaveLength(1);
    expect(seeded.pages[0].data[0].id).toBe("m1");
  });
});

describe("threadPatchMessage / threadApplyStatus", () => {
  it("patches one message by id across pages", () => {
    const existing = thread([
      [message("m3", T3)],
      [message("m2", T2), message("m1", T1)],
    ]);
    const next = threadApplyStatus(existing, "m2", "failed");
    expect(next.pages[1].data[0].status).toBe("failed");
    expect(next.pages[0]).toBe(existing.pages[0]); // untouched page kept by reference
  });

  it("returns the same reference when the message is not cached", () => {
    const existing = thread([[message("m1", T1)]]);
    expect(threadPatchMessage(existing, "missing", { status: "sent" })).toBe(
      existing,
    );
  });

  it("returns the same reference when a receipt repeats the cached status", () => {
    const existing = thread([[message("m1", T1, { status: "delivered" })]]);
    expect(threadPatchMessage(existing, "m1", { status: "delivered" })).toBe(existing);
  });
});

describe(threadInversePatch, () => {
  it("undoes only the fields the mutation touched, keeping messages that arrived meanwhile", () => {
    // The bug this replaces: an optimistic done/pin rolled back by restoring
    // the whole thread snapshot, which also deleted a customer's reply that
    // realtime had appended while the request was in flight. Nothing refetches
    // afterwards, so the message was gone from the open thread for good.
    const before = thread([[message("m1", T1)]]);
    const patch = { done_at: "2026-07-26T10:00:00Z", done_by_user_id: "u1" };
    const inverse = threadInversePatch(before, "m1", patch);
    expect(inverse).toEqual({ done_at: null, done_by_user_id: null });

    // Realtime appends a reply, THEN the mutation fails.
    const withReply = threadUpsertMessages(
      threadPatchMessage(before, "m1", patch),
      [message("m2", T2)],
    );
    const rolledBack = threadPatchMessage(withReply, "m1", inverse!);

    const ids = rolledBack.pages.flatMap((page) => page.data.map((m) => m.id));
    expect(ids).toContain("m2");
    const restored = rolledBack.pages
      .flatMap((page) => page.data)
      .find((m) => m.id === "m1");
    expect(restored?.done_at).toBeNull();
  });

  it("has nothing to put back when the message is not cached", () => {
    expect(threadInversePatch(thread([[message("m1", T1)]]), "gone", { status: "sent" })).toBeNull();
    expect(threadInversePatch(undefined, "m1", { status: "sent" })).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Conversation-list reducers (message.created / conversation.updated)
// ---------------------------------------------------------------------------

describe(listApplyConversation, () => {
  it("bumps an updated conversation to the top of page 1 (reorder, no refetch)", () => {
    const existing = list([[listItem("c1", T3), listItem("c2", T2)]]);
    const next = listApplyConversation(
      existing,
      listItem("c2", T4, { unread: true }),
      {},
    );
    expect(next.pages[0].data.map((row) => row.id)).toEqual(["c2", "c1"]);
    expect(next.pages[0].data[0].unread).toBe(true);
  });

  it("moves a row from a later page to page 1 when its key moved forward", () => {
    const existing = list([
      [listItem("c1", T3)],
      [listItem("c2", T1)],
    ]);
    const next = listApplyConversation(existing, listItem("c2", T4), {});
    expect(next.pages[0].data.map((row) => row.id)).toEqual(["c2", "c1"]);
    expect(next.pages[1].data).toHaveLength(0);
  });

  it("inserts a brand-new conversation that matches the list's filters", () => {
    const existing = list([[listItem("c1", T2)]]);
    const next = listApplyConversation(existing, listItem("c9", T3), {
      status: "open",
    });
    expect(next.pages[0].data.map((row) => row.id)).toEqual(["c9", "c1"]);
  });

  it("removes a row that no longer matches the list's filters", () => {
    const existing = list([[listItem("c1", T3), listItem("c2", T2)]]);
    const closed = listItem("c1", T3, {
      status: "closed",
      closed_at: T3,
    });
    const next = listApplyConversation(existing, closed, { status: "open" });
    expect(next.pages[0].data.map((row) => row.id)).toEqual(["c2"]);
  });

  it("never inserts spam into a non-spam list (SPEC §6 threading step 3)", () => {
    const existing = list([[listItem("c1", T2)]]);
    const spam = listItem("c9", T3, { is_spam: true });
    expect(listApplyConversation(existing, spam, {})).toBe(existing);
  });

  it("removes a row that turned spam from the default list", () => {
    const existing = list([[listItem("c1", T3), listItem("c2", T2)]]);
    const next = listApplyConversation(
      existing,
      listItem("c1", T3, { is_spam: true, status: "closed", closed_at: T3 }),
      {},
    );
    expect(next.pages[0].data.map((row) => row.id)).toEqual(["c2"]);
  });

  it("matches assignee and tag filters", () => {
    const existing = list([[]]);
    const mine = listItem("c1", T2, {
      assigned_user_id: "user-9",
      tags: [{ id: "tag-1", name: "Won", color: null }],
    });
    expect(
      listApplyConversation(existing, mine, { assigned_user_id: "user-9" })
        .pages[0].data,
    ).toHaveLength(1);
    expect(
      listApplyConversation(existing, mine, { assigned_user_id: "user-0" }),
    ).toBe(existing);
    expect(
      listApplyConversation(existing, mine, { tag_id: "tag-1" }).pages[0].data,
    ).toHaveLength(1);
    expect(listApplyConversation(existing, mine, { tag_id: "tag-2" })).toBe(
      existing,
    );
  });

  it("patches in place but never inserts when the filter is not client-evaluable (q)", () => {
    const withRow = list([[listItem("c1", T2)]]);
    const patched = listApplyConversation(withRow, listItem("c1", T3), {
      q: "leak",
    });
    expect(patched.pages[0].data[0].last_message_at).toBe(T3);

    const withoutRow = list([[listItem("c2", T2)]]);
    expect(
      listApplyConversation(withoutRow, listItem("c9", T3), { q: "leak" }),
    ).toBe(withoutRow);
  });

  it("returns the same list for the echo of a row it already holds", () => {
    // The conversation.updated echo builds a fresh object with equal contents.
    const existing = list([
      [listItem("c1", T3), listItem("c2", T2)],
      [listItem("c3", T1, { status: "closed", closed_at: T1 })],
    ]);
    expect(listApplyConversation(existing, listItem("c2", T2), {})).toBe(existing);
    expect(
      listApplyConversation(
        existing,
        listItem("c3", T1, { status: "closed", closed_at: T1 }),
        {},
      ),
    ).toBe(existing);
  });

  it("replaces a changed row where it is instead of moving it onto page 1", () => {
    const existing = list([
      [listItem("c1", T4), listItem("c2", T3)],
      [listItem("c3", T2), listItem("c4", T1)],
    ]);
    const next = listApplyConversation(
      existing,
      listItem("c3", T2, { status: "closed", closed_at: T4 }),
      {},
    );
    expect(next.pages.map((page) => page.data.map((row) => row.id))).toEqual([
      ["c1", "c2"],
      ["c3", "c4"],
    ]);
    expect(next.pages[1].data[0].status).toBe("closed");
    expect(next.pages[0]).toBe(existing.pages[0]);
  });
});

describe(findListRow, () => {
  const COMPANY = "company-1";

  it("finds the row on any loaded page of any list, then in a pinned supplement", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(
      keys.conversations.list(COMPANY, { status: "open" }),
      list([[listItem("c1", T3)], [listItem("c2", T2, { unread: true })]]),
    );
    queryClient.setQueryData(keys.conversations.pinned(COMPANY, {}), {
      data: [listItem("c9", T4, { pinned_at: T4 })],
      next_cursor: null,
    });

    expect(findListRow(queryClient, COMPANY, "c2")?.unread).toBe(true);
    expect(findListRow(queryClient, COMPANY, "c9")?.pinned_at).toBe(T4);
    expect(findListRow(queryClient, COMPANY, "missing")).toBeUndefined();
    expect(findListRow(queryClient, "another-company", "c1")).toBeUndefined();
  });
});

describe("listPatchConversation / listSetUnread", () => {
  it("patches fields in place without reordering", () => {
    const existing = list([[listItem("c1", T3), listItem("c2", T2)]]);
    const next = listPatchConversation(existing, "c2", {
      status: "waiting",
    });
    expect(next.pages[0].data.map((row) => row.id)).toEqual(["c1", "c2"]);
    expect(next.pages[0].data[1].status).toBe("waiting");
  });

  it("clears the unread flag when a thread is opened", () => {
    const existing = list([[listItem("c1", T3, { unread: true })]]);
    const next = listSetUnread(existing, "c1", false);
    expect(next.pages[0].data[0].unread).toBe(false);
  });

  it("returns the same reference for unknown conversations", () => {
    const existing = list([[listItem("c1", T3)]]);
    expect(listSetUnread(existing, "missing", true)).toBe(existing);
  });

  it("returns the same reference when the row already holds the patched values", () => {
    // The tab's own read echo: the optimistic patch already cleared the flag.
    const existing = list([[listItem("c1", T3, { unread: false })]]);
    expect(listSetUnread(existing, "c1", false)).toBe(existing);
  });
});

describe(rowText, () => {
  const said = (direction: string, time: string, automated = false) => ({ direction, automated, created_at: `2026-07-01T${time}:00Z` });
  it("is what they wrote when the app answered it by itself, and otherwise the newest", () => {
    const [answer, theirs] = [said("outbound", "10:01", true), said("inbound", "10:00")];
    expect(rowText([answer, said("outbound", "10:00", true), theirs])).toBe(theirs);
    expect(rowText([said("outbound", "10:02"), theirs])).toMatchObject({ direction: "outbound" });
    expect(rowText([answer, said("outbound", "10:00"), theirs])).toBe(answer);
    expect(rowText([answer, said("inbound", "08:00")])).toBe(answer);
    expect(rowText([answer])).toBe(answer);
    expect(rowText([answer].slice(1))).toBeUndefined();
  });
});

describe(snippetFromMessage, () => {
  it("maps a message to the G4 list-row snippet embed", () => {
    expect(
      snippetFromMessage(
        message("m1", T1, { direction: "note", body: "check the valves" }),
      ),
    ).toEqual({
      id: "m1",
      direction: "note",
      automated: false,
      sent_by_user_id: "user-1",
      body: "check the valves",
      created_at: T1,
      has_attachments: false,
      attachment_count: 0,
      attachment_kind: null,
    });
  });

  it("flags attachments (and tolerates the bare compose row's missing array)", () => {
    const withMedia = message("m2", T1, {
      body: "",
      attachments: [{ id: "a1", content_type: "image/jpeg", size_bytes: 100 }],
    });
    expect(snippetFromMessage(withMedia).has_attachments).toBe(true);
    expect(snippetFromMessage(withMedia).attachment_kind).toBe("image");
    expect(snippetFromMessage(withMedia).attachment_count).toBe(1);

    const bare = message("m3", T1);
    delete bare.attachments;
    expect(snippetFromMessage(bare).has_attachments).toBe(false);
    expect(snippetFromMessage(bare).attachment_kind).toBeNull();
  });

  it("reports the shared kind, and 'file' for a mixed set", () => {
    const audio = message("m4", T1, {
      body: "",
      attachments: [{ id: "a1", content_type: "audio/mp4", size_bytes: 900 }],
    });
    expect(snippetFromMessage(audio).attachment_kind).toBe("audio");

    const mixed = message("m5", T1, {
      body: "",
      attachments: [
        { id: "a1", content_type: "audio/mp4", size_bytes: 900 },
        { id: "a2", content_type: "image/jpeg", size_bytes: 100 },
      ],
    });
    expect(snippetFromMessage(mixed).attachment_kind).toBe("file");
    expect(snippetFromMessage(mixed).attachment_count).toBe(2);
  });
});

describe("pinMutationPatch (#3)", () => {
  const NOW = new Date("2026-07-04T12:00:00.000Z");

  it("stamps pinned_at + the acting user when pinning", () => {
    expect(pinMutationPatch(true, "u1", NOW)).toEqual({
      pinned_at: "2026-07-04T12:00:00.000Z",
      pinned_by_user_id: "u1",
    });
  });

  it("clears both fields when unpinning", () => {
    expect(pinMutationPatch(false, "u1", NOW)).toEqual({
      pinned_at: null,
      pinned_by_user_id: null,
    });
  });

  it("keeps a null actor (optimistic before /me settles) rather than inventing one", () => {
    expect(pinMutationPatch(true, null, NOW)).toEqual({
      pinned_at: "2026-07-04T12:00:00.000Z",
      pinned_by_user_id: null,
    });
  });
});

