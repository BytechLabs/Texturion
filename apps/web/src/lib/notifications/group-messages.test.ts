import { describe, expect, it } from "vitest";

import type { NotificationItem } from "@/lib/api/types";
import { groupNotifications } from "./group-messages";

function item(id: string, at: string, over: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id,
    type: "inbound_message",
    conversation_id: "thread-1",
    message_id: `m-${id}`,
    task_id: null,
    contact: null,
    created_at: at,
    unread: false,
    ...over,
  };
}

/** Each row as "newest id × how many". */
const shape = (items: NotificationItem[], zone = "UTC") =>
  groupNotifications(items, zone).map((row) => `${row.item.id}x${row.count}`);

describe(groupNotifications, () => {
  it("makes one row of a conversation's texts on one day, where the newest was", () => {
    expect(
      shape([
        item("a", "2026-03-10T15:00:00Z", { type: "missed_call" }),
        item("b", "2026-03-10T14:00:00Z"),
        item("c", "2026-03-10T13:00:00Z", { conversation_id: "thread-2" }),
        item("d", "2026-03-10T12:00:00Z"),
        item("e", "2026-03-10T11:00:00Z"),
      ]),
    ).toEqual(["ax1", "bx3", "cx1"]);
  });

  it("groups texts only", () => {
    const calls = { type: "missed_call" } as const;
    expect(
      shape([
        item("a", "2026-03-10T15:00:00Z", calls),
        item("b", "2026-03-10T14:00:00Z", calls),
        item("c", "2026-03-10T13:00:00Z", { type: "mention" }),
      ]),
    ).toEqual(["ax1", "bx1", "cx1"]);
  });

  it("keeps texts without a conversation apart", () => {
    const none = { conversation_id: null };
    expect(
      shape([item("a", "2026-03-10T15:00:00Z", none), item("b", "2026-03-10T14:00:00Z", none)]),
    ).toEqual(["ax1", "bx1"]);
  });

  it("goes by the reader's calendar day", () => {
    // 11:30 PM and 12:30 AM in Toronto, and the same day in UTC.
    const texts = [item("a", "2026-03-10T04:30:00Z"), item("b", "2026-03-10T03:30:00Z")];
    expect(shape(texts, "UTC")).toEqual(["ax2"]);
    expect(shape(texts, "America/Toronto")).toEqual(["ax1", "bx1"]);
  });

  it("is unread while any of its texts is, and hands back only those", () => {
    const [row] = groupNotifications(
      [
        item("a", "2026-03-10T15:00:00Z"),
        item("b", "2026-03-10T14:00:00Z", { unread: true }),
        item("c", "2026-03-10T13:00:00Z", { unread: true }),
      ],
      "UTC",
    );
    expect(row.unread.map(({ id }) => id)).toEqual(["b", "c"]);
  });
});
