import type { MemberRole } from "@loonext/shared";

import type { getDb } from "../db";
import { unwrap } from "../routes/core/http";
import { lastAskedFor, lastAskedForTask, requestJson } from "../routes/payments";
import { isSettled, workToBill } from "./work-to-bill";
import type { WorkToBill } from "./work-to-bill";

type Db = ReturnType<typeof getDb>;

/** At most one of the first three. */
export interface WorkMoney {
  /** What nobody has asked for yet. */
  to_bill: Pick<WorkToBill, "quote_id" | "conversation_id" | "amount_cents" | "currency" | "description"> | null;
  /** The last thing that was asked for it. */
  payment: Record<string, unknown> | null;
  /** Somebody said that nothing is left to bill. */
  settled: { quote_id: string; amount_cents: number; currency: string } | null;
  /** The conversation its money can be asked for in, while nobody quoted or asked for any (D345). */
  ask_in: string | null;
}

export const NO_MONEY: WorkMoney = { to_bill: null, payment: null, settled: null, ask_in: null };

/** Where the money for one finished task stands: to bill, asked for, paid or let go (D338), or never spoken of (D345). */
export async function workMoney(
  db: Db,
  companyId: string,
  role: MemberRole,
  task: { id: string; message_id: string | null; conversation_id: string | null; done_at: string },
): Promise<WorkMoney> {
  if (task.message_id === null) return unquoted(db, companyId, role, task);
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
  if (!quote) return unquoted(db, companyId, role, task);
  const asked = (await lastAskedFor(db, companyId, [quote.id])).get(quote.id);
  if (isSettled(quote.settled_at, task.done_at, asked)) {
    return { ...NO_MONEY, settled: { quote_id: quote.id, amount_cents: quote.amount_cents, currency: quote.currency } };
  }
  return { ...NO_MONEY, payment: asked ? requestJson(asked, role) : null };
}

/** Nobody agreed a price for it here, so only what was asked for the task itself says anything. */
async function unquoted(
  db: Db,
  companyId: string,
  role: MemberRole,
  task: { id: string; conversation_id: string | null },
): Promise<WorkMoney> {
  const asked = await lastAskedForTask(db, companyId, task.id);
  return asked ? { ...NO_MONEY, payment: requestJson(asked, role) } : { ...NO_MONEY, ask_in: task.conversation_id };
}
