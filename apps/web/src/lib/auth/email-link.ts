import { z } from "zod";

/** Where an email link for another account waits for a yes. */
export const SWITCH_ACCOUNT_PATH = "/auth/switch-account";

/** `__Host-`: only this origin can have set it. */
export const HELD_SIGN_IN_COOKIE = "__Host-loonext-held-sign-in";

export const HELD_SIGN_IN_SECONDS = 10 * 60;

const heldSignInSchema = z.object({
  refreshToken: z.string(),
  /** Whose link it was. */
  email: z.string(),
  next: z.string(),
});

export type HeldSignIn = z.infer<typeof heldSignInSchema>;

export function readHeldSignIn(cookie: string | undefined): HeldSignIn | null {
  if (!cookie) return null;
  try {
    return heldSignInSchema.parse(JSON.parse(cookie));
  } catch {
    return null;
  }
}
