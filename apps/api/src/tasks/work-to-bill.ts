import type { getDb } from "../db";
import { ApiError } from "../http/errors";
import { unwrap } from "../routes/core/http";

type Db = ReturnType<typeof getDb>;

/** Finished work the customer agreed a price for, and what of that price nobody has asked for yet (D338). */
export interface WorkToBill {
  quote_id: string;
  task_id: string;
  conversation_id: string;
  contact_id: string;
  phone_number_id: string | null;
  amount_cents: number;
  currency: string;
  description: string;
  done_at: string;
}

/** Oldest first. Of one conversation, one task or the whole workspace. */
export async function workToBill(
  db: Db,
  companyId: string,
  about: { conversationId?: string; taskId?: string } = {},
): Promise<WorkToBill[]> {
  return unwrap<WorkToBill[]>(
    await db.rpc("api_work_to_bill", {
      p_company_id: companyId,
      p_conversation_id: about.conversationId ?? null,
      p_task_id: about.taskId ?? null,
    }),
    "work to bill",
  );
}

/**
 * Somebody said that nothing is left to bill, and nobody asked for its money after that. Work from before D338 was
 * settled at the moment it was done.
 */
export function isSettled(settledAt: string | null, doneAt: string | null, asked: { created_at: string } | undefined): boolean {
  if (settledAt === null || doneAt === null) return false;
  const at = Date.parse(settledAt);
  return at > Date.parse(doneAt) && !(asked && Date.parse(asked.created_at) > at);
}

/** The quote a payment says it is for has to be this customer's. */
export async function requireQuoteHere(db: Db, companyId: string, conversationId: string, quoteId: string | null | undefined) {
  if (!quoteId) return;
  const [quote] = unwrap<{ id: string }[]>(
    await db.from("quotes").select("id").eq("company_id", companyId).eq("conversation_id", conversationId).eq("id", quoteId).limit(1),
    "quote a payment is for",
  );
  if (!quote) throw new ApiError("not_found", "No such quote.", { key: "apiRefusals.quoteNotFound" });
}
