import type { Env } from "../env";

const HMAC = { name: "HMAC", hash: "SHA-256" };

/**
 * An HMAC key for one purpose, derived from the service key, so a signature made for one
 * thing is worthless for another and there is no new secret to set up.
 */
export async function purposeKey(env: Env, purpose: string): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const root = await crypto.subtle.importKey(
    "raw",
    encoder.encode(env.SUPABASE_SECRET_KEY),
    HMAC,
    false,
    ["sign"],
  );
  const derived = await crypto.subtle.sign("HMAC", root, encoder.encode(purpose));
  return crypto.subtle.importKey("raw", derived, HMAC, false, ["sign", "verify"]);
}
