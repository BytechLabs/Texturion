import type { getDb } from "../../db";
import { unwrap } from "./http";

/** Somebody else a received text went to (D339). */
export interface AlsoTo {
  phone_e164: string;
  /** The customer with this number, when there is one. */
  contact_id: string | null;
  name: string | null;
}

/** Puts the names on the numbers of texts that went to several people. Most pages have none. */
export async function loadAlsoTo(
  db: ReturnType<typeof getDb>,
  companyId: string,
  messages: readonly { id: string; also_to?: unknown }[],
): Promise<Map<string, AlsoTo[]>> {
  const named = new Map<string, AlsoTo[]>();
  const listed = new Map<string, string[]>();
  for (const message of messages) {
    if (Array.isArray(message.also_to) && message.also_to.length > 0) listed.set(message.id, message.also_to as string[]);
  }
  if (listed.size === 0) return named;
  const numbers = [...new Set([...listed.values()].flat())];

  const live = () => db.from("contacts").select("id,name,phone_e164").eq("company_id", companyId).is("deleted_at", null);
  const [ours, first, others] = await Promise.all([
    db.from("phone_numbers").select("number_e164").eq("company_id", companyId).in("number_e164", numbers),
    live().in("phone_e164", numbers),
    db.from("contact_phones").select("contact_id,phone_e164").eq("company_id", companyId).in("phone_e164", numbers),
  ]);
  type Customer = { id: string; name: string | null };
  const customers = new Map<string, Customer>();
  for (const row of unwrap<(Customer & { phone_e164: string | null })[]>(first, "who else got a text")) {
    if (row.phone_e164) customers.set(row.phone_e164, row);
  }
  const more = unwrap<{ contact_id: string; phone_e164: string }[]>(others, "who else got a text, other numbers")
    .filter((row) => !customers.has(row.phone_e164));
  if (more.length > 0) {
    const rows = unwrap<Customer[]>(await live().in("id", more.map((row) => row.contact_id)), "names of who else got a text");
    const byId = new Map(rows.map((row) => [row.id, row]));
    for (const row of more) {
      const customer = byId.get(row.contact_id);
      if (customer) customers.set(row.phone_e164, customer);
    }
  }
  // Another number of this workspace is nobody else.
  const own = new Set(unwrap<{ number_e164: string }[]>(ours, "which numbers are ours").map((row) => row.number_e164));
  for (const [id, people] of listed) {
    const list = people.filter((phone) => !own.has(phone)).map((phone_e164) => {
      const customer = customers.get(phone_e164);
      return { phone_e164, contact_id: customer?.id ?? null, name: customer?.name ?? null };
    });
    // A long list shows its first one, and a name says more than a number.
    if (list.length > 0) named.set(id, list.toSorted((a, b) => Number(b.name !== null) - Number(a.name !== null)));
  }
  return named;
}
