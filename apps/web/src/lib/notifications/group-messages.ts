import { companyLocalDate } from "@loonext/shared";

import type { NotificationItem } from "@/lib/api/types";

export interface NotificationRow {
  /** The newest of the texts, or the one notification. */
  item: NotificationItem;
  /** How many texts the row stands for. */
  count: number;
  /** What pressing the row marks read. */
  unread: NotificationItem[];
}

/**
 * The texts of one conversation on one calendar day are one row, where the newest
 * of them was. Everything else keeps a row of its own. Android and iPhone group
 * the same way.
 */
export function groupNotifications(
  items: readonly NotificationItem[],
  timeZone: string,
): NotificationRow[] {
  const byConversation = new Map<string, NotificationRow>();
  const rows: NotificationRow[] = [];
  for (const item of items) {
    const key =
      item.type === "inbound_message" && item.conversation_id
        ? `${item.conversation_id} ${companyLocalDate(timeZone, new Date(item.created_at))}`
        : null;
    const group = key === null ? undefined : byConversation.get(key);
    if (group) {
      group.count += 1;
      if (item.unread) group.unread.push(item);
      if (Date.parse(item.created_at) > Date.parse(group.item.created_at)) group.item = item;
      continue;
    }
    const row = { item, count: 1, unread: item.unread ? [item] : [] };
    rows.push(row);
    if (key !== null) byConversation.set(key, row);
  }
  return rows;
}
