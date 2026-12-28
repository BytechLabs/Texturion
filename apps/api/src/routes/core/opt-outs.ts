import type { getDb } from "../../db";
import { unwrap } from "./http";

/** Which of these numbers asked for no more texts. */
export async function optedOutPhones(
  db: ReturnType<typeof getDb>,
  companyId: string,
  phones: string[],
): Promise<Set<string>> {
  if (phones.length === 0) return new Set();
  const found = unwrap<{ phone_e164: string }[]>(
    await db
      .from("opt_outs")
      .select("phone_e164")
      .eq("company_id", companyId)
      .is("revoked_at", null)
      .in("phone_e164", [...new Set(phones)]),
    "opt-out lookup",
  );
  return new Set(found.map((row) => row.phone_e164));
}
