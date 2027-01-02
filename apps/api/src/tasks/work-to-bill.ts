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

/** For how long after it was done a new payment is taken to be for that work (D345). */
const JUST_DONE_MS = 14 * 86_400_000;

/** What a new payment here is most likely for: the work finished last, when nobody quoted it or asked for anything since. */
export async function lastWorkDone(
  db: Db,
  companyId: string,
  conversationId: string,
): Promise<{ task_id: string; title: string; done_at: string } | null> {
  const [task] = unwrap<{ id: string; title: string; message_id: string | null; independent_source: boolean; done_state: string }[]>(
    await db.from("tasks").select("id,title,message_id,independent_source,done_state:task_done_at")
      .eq("company_id", companyId).eq("conversation_id", conversationId).is("deleted_at", null)
      .gte("task_done_at", new Date(Date.now() - JUST_DONE_MS).toISOString())
      .order("task_done_at", { ascending: false }).limit(1),
    "last work done",
  );
  if (!task) return null;
  if (task.message_id !== null && !task.independent_source) {
    const quotes = unwrap<{ id: string }[]>(
      await db.from("quotes").select("id").eq("company_id", companyId).eq("message_id", task.message_id).eq("status", "accepted").limit(1),
      "quote of the last work done",
    );
    if (quotes.length > 0) return null;
  }
  return { task_id: task.id, title: task.title, done_at: task.done_state };
}

/** The quote or the task a payment says it is for has to be this customer's. */
export async function requireWorkHere(
  db: Db,
  companyId: string,
  here: { id: string; contact_id: string },
  work: { quote_id?: string | null; task_id?: string | null },
) {
  if (work.quote_id) {
    const [quote] = unwrap<{ id: string }[]>(
      await db.from("quotes").select("id").eq("company_id", companyId).eq("conversation_id", here.id).eq("id", work.quote_id).limit(1),
      "quote a payment is for",
    );
    if (!quote) throw new ApiError("not_found", "No such quote.", { key: "apiRefusals.quoteNotFound" });
  }
  if (work.task_id) {
    const [task] = unwrap<{ conversation_id: string | null; contact_id: string | null }[]>(
      await db.from("tasks").select("conversation_id,contact_id").eq("company_id", companyId).eq("id", work.task_id).is("deleted_at", null).limit(1),
      "task a payment is for",
    );
    if (!task || (task.conversation_id !== here.id && task.contact_id !== here.contact_id)) {
      throw new ApiError("not_found", "No such task.", { key: "apiRefusals.bookingNotFound" });
    }
  }
}
