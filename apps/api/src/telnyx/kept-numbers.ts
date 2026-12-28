import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The number behind texts, calls and carrier notices for a line its workspace gave up,
 * while the carrier still keeps it for them (D322).
 */
export async function findKeptNumber(
  db: SupabaseClient,
  numberE164: string,
): Promise<{ id: string; company_id: string } | null> {
  const { data, error } = await db
    .from("phone_numbers")
    .select("id,company_id")
    .eq("number_e164", numberE164)
    .not("kept_until", "is", null)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`kept number lookup failed: ${error.message}`);
  return data;
}
