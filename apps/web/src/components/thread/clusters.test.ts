import { describe, expect, it } from "vitest";

import type { ConversationEvent, Message } from "@/lib/api/types";
import { makeTranslate } from "@/i18n/translate";

import { buildThreadItems, dayDividerLabel, eventsAmongTexts } from "./clusters";
import { foldEvents } from "./fold-events";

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

describe("the time headings", () => {
  it("say the day and the time when a stretch of talk began", () => {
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
      expect.stringMatching(/^Jun 12 \d+:00/),
      expect.stringMatching(/^Yesterday \d+:00/),
      expect.stringMatching(/^Today \d+:00/),
    ]);
  });

  it("start again after an hour of silence, and not before", () => {
    const at = (time: string) => msg({ created_at: `2026-07-01T${time}Z` });
    const kinds = (...times: string[]) => buildThreadItems(times.map(at), [], NOW).map((item) => item.kind);
    expect(kinds("15:00:00", "15:59:59")).toEqual(["divider", "cluster", "cluster"]);
    expect(kinds("15:00:00", "16:00:00")).toEqual(["divider", "cluster", "divider", "cluster"]);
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

describe("what sits among the texts", () => {
  const call = (at: string, payload: Record<string, unknown> = {}): ConversationEvent =>
    ({ ...evt(at, "call_completed"), payload: { call_session_id: "s-1", outcome: "answered", ...payload } });

  it("is the calls, where they happened", () => {
    const items = buildThreadItems(
      [msg({ created_at: "2026-07-01T15:00:00Z" }), msg({ created_at: "2026-07-01T15:01:00Z" })],
      [call("2026-07-01T15:00:30Z")],
      NOW,
    );
    expect(items.map((i) => i.kind)).toEqual(["divider", "cluster", "event", "cluster"]);
    expect(items[2].kind === "event" && items[2].when).toBeNull();
  });

  it("lets a call after a silence say the time itself", () => {
    const items = buildThreadItems([msg({ created_at: "2026-07-01T12:00:00Z" })], [call("2026-07-01T15:00:00Z")], NOW);
    expect(items.map((i) => i.kind)).toEqual(["divider", "cluster", "event"]);
    expect(items[2].kind === "event" && items[2].when).toMatch(/^Today \d+:00/);
  });

  it("leaves out what nobody said", () => {
    const quiet = (["assigned", "status_changed", "quote_sent", "payment_paid", "note_attachment_added"] as const)
      .map((type) => evt("2026-07-01T15:00:30Z", type));
    expect(eventsAmongTexts(quiet)).toEqual([]);
  });

  it("draws a call that ended in a voicemail once, as the voicemail", () => {
    const missed = call("2026-07-01T15:00:00Z", { outcome: "voicemail" });
    const voicemail = call("2026-07-01T15:00:20Z", { kind: "voicemail" });
    expect(eventsAmongTexts([missed, voicemail])).toEqual([voicemail]);
    // Until the voicemail itself has been written, the call still shows.
    expect(eventsAmongTexts([missed])).toEqual([missed]);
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

describe("an automation that asks one thing after another", () => {
  const asked = (created_at: string, automation = "front_desk") =>
    msg({ created_at, direction: "outbound", sent_by_user_id: "u-1", automated: true, automation });
  const named = (messages: Message[]) =>
    buildThreadItems(messages, [], NOW).flatMap((item) => (item.kind === "cluster" && item.direction === "outbound" ? [item.named] : []));

  it("is named once, with the customer's answers in between", () => {
    expect(named([
      asked("2026-07-01T10:00:00Z"), msg({ created_at: "2026-07-01T10:05:00Z" }),
      asked("2026-07-01T10:06:00Z"), msg({ created_at: "2026-07-01T10:20:00Z" }), asked("2026-07-01T10:21:00Z"),
    ])).toEqual([false, true, true]);
  });

  it("is named again after a person, another automation or a new heading", () => {
    expect(named([
      asked("2026-07-01T10:00:00Z"), msg({ created_at: "2026-07-01T10:05:00Z", direction: "outbound", sent_by_user_id: "u-1" }),
      asked("2026-07-01T10:10:00Z"), asked("2026-07-01T10:20:00Z", "away_reply"), asked("2026-07-01T10:30:00Z"), asked("2026-07-01T13:00:00Z"),
    ])).toEqual([false, false, false, false, false, false]);
  });

  it("leaves the text of a person after it to say who wrote it", () => {
    const person = (created_at: string) => msg({ created_at, direction: "outbound", sent_by_user_id: "u-1" });
    const items = buildThreadItems([
      person("2026-07-01T09:59:00Z"), asked("2026-07-01T10:00:00Z"), msg({ created_at: "2026-07-01T10:05:00Z" }), person("2026-07-01T10:06:00Z"),
      person("2026-07-01T10:30:00Z"), asked("2026-07-01T10:31:00Z"), person("2026-07-01T13:00:00Z"),
    ], [], NOW);
    expect(items.flatMap((item) => (item.kind === "cluster" && item.direction === "outbound" ? [item.followsAutomation] : [])))
      .toEqual([false, false, true, false, false, false]);
  });
});

describe("what happened, one line per thing", () => {
  const about = (type: ConversationEvent["type"], at: string, payload: Record<string, unknown>) => ({ ...evt(at, type), payload });
  const asked = about("payment_requested", "2026-07-01T10:00:00Z", { payment_request_id: "p1" });
  const paid = about("payment_paid", "2026-07-01T11:00:00Z", { payment_request_id: "p1" });

  it("keeps the latest of each payment and quote, once something came of it", () => {
    const sent = about("quote_sent", "2026-07-01T09:00:00Z", { quote_id: "q1" });
    const accepted = about("quote_accepted", "2026-07-01T09:30:00Z", { quote_id: "q1" });
    const other = about("payment_requested", "2026-07-01T10:30:00Z", { payment_request_id: "p2" });
    const opened = evt("2026-07-01T08:00:00Z", "status_changed");
    expect(foldEvents([paid, other, asked, accepted, sent, opened])).toEqual([paid, accepted, opened]);
  });

  it("says nothing about money that is owed again", () => {
    const back = about("payment_requested", "2026-07-01T12:00:00Z", { payment_request_id: "p1", reopened: true });
    expect(foldEvents([asked, paid, back])).toEqual([]);
  });

  it("keeps the latest of each task, and who has the conversation now", () => {
    const made = about("task_created", "2026-07-01T09:00:00Z", { task_id: "t1" });
    const given = about("task_assigned", "2026-07-01T09:30:00Z", { task_id: "t1", to_user_id: "u2" });
    const nobodys = about("task_assigned", "2026-07-01T09:40:00Z", { task_id: "t1", to_user_id: null });
    const first = about("assigned", "2026-07-01T10:00:00Z", { to: "u1" });
    const second = about("assigned", "2026-07-01T11:00:00Z", { to: "u2" });
    expect(foldEvents([second, first, given, made])).toEqual([second, given]);
    const nobody = about("assigned", "2026-07-01T12:00:00Z", { to: null });
    expect(foldEvents([nobody, second, first, nobodys, given, made])).toEqual([made]);
  });

  it("leaves no line for a text marked done and taken back", () => {
    const done = about("message_done", "2026-07-01T09:00:00Z", { message_id: "m1" });
    const undone = about("message_undone", "2026-07-01T09:01:00Z", { message_id: "m1" });
    expect(foldEvents([undone, done])).toEqual([]);
  });

  it("keeps a line that names nothing", () => {
    const old = about("payment_paid", "2026-07-01T12:00:00Z", {});
    expect(foldEvents([old, old])).toHaveLength(2);
  });
});
