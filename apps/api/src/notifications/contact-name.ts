/**
 * Who a thread is with, in the one form every alert says it.
 *
 * The rule is three lines long and had been written twice already — the inbound
 * alert reads it off a conversation view it loaded for other reasons, and the
 * assignment alert fetches it on its own. A third copy was about to land with
 * the payment alert, which is the point at which a rule stops being a rule and
 * becomes a coincidence: the fallback to the bare number is load-bearing (a
 * brand-new lead has no name yet, and "assigned you a conversation / (no name)"
 * is useless in exactly the case that matters most), and one copy quietly
 * dropping it would be invisible until somebody complained about a blank push.
 */
import { formatPhone } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

/** The contact columns every caller selects. */
export interface ContactIdentity {
  name: string | null;
  phone_e164: string;
}

/**
 * The display name, or the number when the contact has no name: the one this conversation
 * is with, since somebody can have several.
 *
 * A bare number IS an identification — the crew recognises it, and it is the
 * only thing there is to say about somebody who texted for the first time an
 * hour ago.
 */
export function contactDisplayName(contact: ContactIdentity, conversationE164?: string | null): string {
  return contact.name?.trim() || formatPhone(conversationE164 ?? contact.phone_e164);
}

/**
 * The same answer for a caller holding only a conversation id.
 *
 * Null means the conversation or its contact is gone — deleted between the
 * event and this running. Callers treat that as "nothing to say", never as an
 * error: whatever raised the alert already succeeded.
 */
export async function conversationContactName(
  db: SupabaseClient,
  companyId: string,
  conversationId: string,
): Promise<string | null> {
  const { data, error } = await db
    .from("conversations")
    .select("contact_phone_e164,contacts(name,phone_e164)")
    .eq("company_id", companyId)
    .eq("id", conversationId)
    .limit(1);
  if (error) throw new Error(`conversation contact lookup failed: ${error.message}`);
  // Through `unknown`: PostgREST types a one-to-one embed as an array, and the
  // row it actually returns is the object.
  const rows = (data ?? []) as unknown as { contact_phone_e164: string | null; contacts: ContactIdentity | null }[];
  const [row] = rows;
  return row?.contacts ? contactDisplayName(row.contacts, row.contact_phone_e164) : null;
}
