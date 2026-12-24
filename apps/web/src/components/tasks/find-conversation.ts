import { fetchConversationPage } from "@/lib/api/conversations";
import type { Contact } from "@/lib/api/types";

/** The conversation a customer is texted in, so a task for them can open beside it. */
export async function findConversation(companyId: string, contact: Contact): Promise<string | undefined> {
  const page = await fetchConversationPage(companyId, { q: contact.phone_e164 });
  return page.data.find((row) => row.contact_id === contact.id && !row.is_spam)?.id;
}
