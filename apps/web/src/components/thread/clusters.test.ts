import { describe, expect, it } from "vitest";

import type { ConversationEvent, Message } from "@/lib/api/types";
import { makeTranslate } from "@/i18n/translate";

import { buildThreadItems, dayDividerLabel, foldMoney } from "./clusters";

const NOW = new Date("2026-07-01T18:00:00Z");

let seq = 0;
function msg(partial: Partial<Message> & { created_at: string }): Message {
  seq += 1;
  return {
    id: partial.id ?? `m-${String(seq).padStart(3, "0")}`,
    conversation_id: "c-1",
    direction: "inbound",
    body: "hello",
    status: "received",
    segments: 1,
    encoding: "GSM-7",
    sent_by_user_id: null,
    error_code: null,
    error_detail: null,
    telnyx_message_id: null,
    done_at: null,
    done_by_user_id: null,
    pinned_at: null,
    pinned_by_user_id: null,
    attachments: [],
    ...partial,
  };
}

function evt(created_at: string, type: ConversationEvent["type"] = "assigned"): ConversationEvent {
  seq += 1;
  return {
    id: `e-${String(seq).padStart(3, "0")}`,
    conversation_id: "c-1",
    actor_user_id: "u-1",
    type,
    payload: {},
    created_at,
  };
}

describe("buildThreadItems clustering", () => {
  it("clusters same sender within 3 minutes, splits past the gap", () => {
    const items = buildThreadItems(
      [
        msg({ created_at: "2026-07-01T15:00:00Z" }),
        msg({ created_at: "2026-07-01T15:02:59Z" }),
        msg({ created_at: "2026-07-01T15:07:00Z" }),
      ],
      [],
      NOW,
    );
    // divider + cluster(2) + cluster(1)
    expect(items.map((i) => i.kind)).toEqual(["divider", "cluster", "cluster"]);
    expect(items[1].kind === "cluster" && items[1].messages).toHaveLength(2);
    expect(items[2].kind === "cluster" && items[2].messages).toHaveLength(1);
  });

  it("splits clusters on direction and on author change", () => {
    const items = buildThreadItems(
      [
        msg({ created_at: "2026-07-01T15:00:00Z" }),
        msg({
          created_at: "2026-07-01T15:00:30Z",
          direction: "outbound",
          status: "sent",
          sent_by_user_id: "u-1",
        }),
        msg({
          created_at: "2026-07-01T15:01:00Z",
          direction: "outbound",
          status: "sent",
          sent_by_user_id: "u-2",
        }),
        msg({
          created_at: "2026-07-01T15:01:20Z",
          direction: "note",
          status: null,
          sent_by_user_id: "u-2",
        }),
      ],
      [],
      NOW,
    );
    const clusters = items.filter((i) => i.kind === "cluster");
    expect(clusters).toHaveLength(4); // inbound | u-1 out | u-2 out | u-2 note
  });

  it("sorts unordered input by (created_at, id)", () => {
    const items = buildThreadItems(
      [
        msg({ id: "m-b", created_at: "2026-07-01T15:01:00Z" }),
        msg({ id: "m-a", created_at: "2026-07-01T15:00:00Z" }),
      ],
      [],
      NOW,
    );
    const [, cluster] = items;
    expect(cluster.kind).toBe("cluster");
    expect(
      cluster.kind === "cluster" && cluster.messages.map((m) => m.id),
    ).toEqual(["m-a", "m-b"]);
  });
});

describe("buildThreadItems dividers", () => {
  it("inserts a divider at each day boundary with the right label", () => {
    const items = buildThreadItems(
      [
        msg({ created_at: "2026-06-12T10:00:00Z" }),
        msg({ created_at: "2026-06-30T10:00:00Z" }),
        msg({ created_at: "2026-07-01T10:00:00Z" }),
      ],
      [],
      NOW,
    );
    const dividers = items.filter((i) => i.kind === "divider");
    expect(dividers.map((d) => d.kind === "divider" && d.label)).toEqual([
      "Jun 12",
      "Yesterday",
      "Today",
    ]);
  });

  it("labels other years absolutely", () => {
    expect(dayDividerLabel(new Date("2025-06-12T10:00:00Z"), NOW)).toBe(
      "Jun 12 2025",
    );
  });

  it("labels relative and absolute dates in Canadian French", () => {
    const t = makeTranslate("fr-CA");
    expect(dayDividerLabel(NOW, NOW, t)).toBe("Aujourd'hui");
    expect(dayDividerLabel(new Date("2026-06-30T18:00:00Z"), NOW, t)).toBe("Hier");
    expect(dayDividerLabel(new Date("2025-06-12T18:00:00Z"), NOW, t)).toBe("12 juin 2025");
  });
});

describe("buildThreadItems events", () => {
  it("places system lines chronologically and breaks clusters", () => {
    const items = buildThreadItems(
      [
        msg({ created_at: "2026-07-01T15:00:00Z" }),
        msg({ created_at: "2026-07-01T15:01:00Z" }),
      ],
      [evt("2026-07-01T15:00:30Z")],
      NOW,
    );
    expect(items.map((i) => i.kind)).toEqual([
      "divider",
      "cluster",
      "event",
      "cluster",
    ]);
  });

  it("leaves out a file added to a note, which the note shows itself", () => {
    const items = buildThreadItems(
      [
        msg({ created_at: "2026-07-01T15:00:00Z" }),
        msg({ created_at: "2026-07-01T15:01:00Z" }),
      ],
      [{ ...evt("2026-07-01T15:00:30Z"), type: "note_attachment_added" }],
      NOW,
    );
    expect(items.map((i) => i.kind)).toEqual(["divider", "cluster"]);
  });
});

describe("#725 an automated text is not the owner's", () => {
  it("starts its own run, named for the automation, between the owner's texts", () => {
    const owner = { direction: "outbound" as const, status: "sent" as const, sent_by_user_id: "owner" };
    const items = buildThreadItems(
      [
        msg({ ...owner, created_at: "2026-11-10T15:00:00Z" }),
        msg({ ...owner, created_at: "2026-11-10T15:00:30Z", automated: true, automation: "away_reply" }),
        msg({ ...owner, created_at: "2026-11-10T15:01:00Z" }),
      ],
      [],
      new Date("2026-11-10T16:00:00Z"),
    ).filter((item) => item.kind === "cluster");
    expect(items).toHaveLength(3);
    expect(items.map((item) => item.kind === "cluster" && item.automated)).toEqual([false, true, false]);
    expect(items[1].kind === "cluster" && items[1].automation).toBe("away_reply");
  });
});

describe("payments and quotes in the conversation", () => {
  const about = (type: ConversationEvent["type"], at: string, payload: Record<string, unknown>) => ({ ...evt(at, type), payload });
  const asked = about("payment_requested", "2026-07-01T10:00:00Z", { payment_request_id: "p1" });
  const paid = about("payment_paid", "2026-07-01T11:00:00Z", { payment_request_id: "p1" });

  it("keeps one line per payment and per quote, the latest", () => {
    const sent = about("quote_sent", "2026-07-01T09:00:00Z", { quote_id: "q1" });
    const accepted = about("quote_accepted", "2026-07-01T09:30:00Z", { quote_id: "q1" });
    const other = about("payment_requested", "2026-07-01T10:30:00Z", { payment_request_id: "p2" });
    const assigned = evt("2026-07-01T08:00:00Z");
    expect(foldMoney([paid, other, asked, accepted, sent, assigned])).toEqual([paid, other, accepted, assigned]);
  });

  it("leaves nothing behind when a payment is taken back", () => {
    const back = about("payment_requested", "2026-07-01T12:00:00Z", { payment_request_id: "p1", reopened: true });
    expect(foldMoney([asked, paid, back])).toEqual([asked]);
  });

  it("keeps a line that names nothing", () => {
    const old = about("payment_paid", "2026-07-01T12:00:00Z", {});
    expect(foldMoney([old, old])).toHaveLength(2);
  });
});
