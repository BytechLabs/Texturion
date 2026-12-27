import type { Context } from "hono";

import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { reportHandledFailure, workerEnv } from "../observability/capture";
import { afterTaskCreated } from "./follow-ups";

/**
 * #287: a yes becomes a task, whether they gave it on the page or on the
 * phone. A won quote that is only a status is one somebody has to notice and
 * type again, which is where it gets forgotten between the yes and the van.
 *
 * The task hangs off the text that carried the quote: that text is what the
 * work was agreed from. Its title is the description the customer said yes to.
 * No address: a contact's is free text and a task's is fields, and guessing the
 * mapping would put an unreviewed address on work somebody drives to.
 *
 * Best effort and last. The yes is already saved, and an error here would say
 * it wasn't.
 */
export async function startQuotedWork(
  c: Context<AppEnv>,
  { companyId, actorId, quote }: {
    companyId: string;
    actorId: string | null | undefined;
    quote: { id: string; message_id?: string | null; description: string };
  },
): Promise<void> {
  if (!quote.message_id || !actorId) return;
  const { data, error } = await getDb(getEnv(c.env)).rpc("create_task", {
    p_company_id: companyId,
    p_message_id: quote.message_id,
    p_title: quote.description.slice(0, 200),
    p_description: null,
    p_assigned_user_id: null,
    p_due_at: null,
    p_actor_user_id: actorId,
    p_addr_street: null,
    p_addr_unit: null,
    p_addr_city: null,
    p_addr_state: null,
    p_addr_postal_code: null,
    p_addr_country: null,
    p_addr_provenance: null,
  });
  if (error) {
    void reportHandledFailure(workerEnv(), "quote-accepted-job", error, { ids: { quoteId: quote.id } });
    return;
  }
  const result = data as { outcome: string; task?: Record<string, unknown> } | null;
  if (result?.outcome === "created" && result.task) {
    await afterTaskCreated(c, { companyId, userId: actorId, task: result.task, assigneeIds: [] });
  }
}
