import type { MemberRole } from "@loonext/shared";

import type { getDb } from "../db";
import { unwrap } from "../routes/core/http";
import { lastAskedFor, requestJson } from "../routes/payments";
import { isSettled, workToBill } from "./work-to-bill";
import type { WorkToBill } from "./work-to-bill";

type Db = ReturnType<typeof getDb>;

/** At most one of the three. */
export interface WorkMoney {
  /** What nobody has asked for yet. */
  to_bill: Pick<WorkToBill, "quote_id" | "conversation_id" | "amount_cents" | "currency" | "description"> | null;
  /** The last thing that was asked for it. */
  payment: Record<string, unknown> | null;
  /** Somebody said that nothing is left to bill. */
  settled: { quote_id: string; amount_cents: number; currency: string } | null;
}

export const NO_MONEY: WorkMoney = { to_bill: null, payment: null, settled: null };

/** Where the price a customer agreed to for one finished task stands: to bill, asked for, paid or let go (D338). */
export async function workMoney(
  db: Db,
  companyId: string,
  role: MemberRole,
  task: { id: string; message_id: string | null; done_at: string },
): Promise<WorkMoney> {
  if (task.message_id === null) return NO_MONEY;
  const [quotes, [left]] = await Promise.all([
    db.from("quotes").select("id,amount_cents,currency,settled_at")
      .eq("company_id", companyId).eq("message_id", task.message_id).eq("status", "accepted").limit(1),
    workToBill(db, companyId, { taskId: task.id }),
  ]);
  if (left) {
    const { quote_id, conversation_id, amount_cents, currency, description } = left;
    return { ...NO_MONEY, to_bill: { quote_id, conversation_id, amount_cents, currency, description } };
  }
  const [quote] = unwrap<{ id: string; amount_cents: number; currency: string; settled_at: string | null }[]>(quotes, "quote of a task");
  if (!quote) return NO_MONEY;
  const asked = (await lastAskedFor(db, companyId, [quote.id])).get(quote.id);
  if (isSettled(quote.settled_at, task.done_at, asked)) {
    return { ...NO_MONEY, settled: { quote_id: quote.id, amount_cents: quote.amount_cents, currency: quote.currency } };
  }
  return { ...NO_MONEY, payment: asked ? requestJson(asked, role) : null };
}
