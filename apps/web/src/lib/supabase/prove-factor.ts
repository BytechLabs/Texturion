import { getSupabaseBrowser } from "./browser";

/**
 * Proves this person's authenticator again, with the six digits it shows now.
 *
 * Same dance as the sign-in wall (`components/auth/mfa-challenge.tsx`).
 * `challengeAndVerify` saves the refreshed session before it resolves, so the very next
 * request already carries a token whose proof time is seconds old.
 */
export async function proveFactor(code: string): Promise<void> {
  const { mfa } = getSupabaseBrowser().auth;
  const { data, error } = await mfa.listFactors();
  if (error) throw error;
  let failure = new Error("no verified authenticator on this account");
  // Somebody with several may read the code from any of them.
  for (const { id } of data.totp) {
    const { error: refused } = await mfa.challengeAndVerify({ factorId: id, code });
    if (!refused) return;
    failure = refused;
  }
  throw failure;
}
