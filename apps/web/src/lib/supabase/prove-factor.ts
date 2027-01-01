import { getSupabaseBrowser } from "./browser";

/** There is nothing to ask for: the last one was removed on another device. */
export class NoAuthenticatorError extends Error {
  override name = "NoAuthenticatorError";
}

/**
 * Proves this person's authenticator, with the six digits it shows now.
 *
 * `challengeAndVerify` saves the refreshed session before it resolves, so the very next
 * request already carries a token whose proof time is seconds old.
 */
export async function proveFactor(code: string): Promise<void> {
  const { mfa } = getSupabaseBrowser().auth;
  const { data, error } = await mfa.listFactors();
  if (error) throw error;
  let failure: Error = new NoAuthenticatorError();
  // Somebody with several may read the code from any of them.
  for (const { id } of data.totp) {
    const { error: refused } = await mfa.challengeAndVerify({ factorId: id, code });
    if (!refused) return;
    failure = refused;
  }
  throw failure;
}
