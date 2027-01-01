import type { AuthError } from "@supabase/supabase-js";

import { getSupabaseBrowser } from "@/lib/supabase/browser";

/** Emailed codes have 8 digits. Ones sent before that change have 6. */
export const MIN_EMAIL_CODE_LENGTH = 6;

/** Emails a code to somebody confirming their email or resetting their password. */
export function emailCode({
  email,
  type,
  linkOpens,
  captchaToken,
}: {
  email: string;
  type: "signup" | "recovery";
  linkOpens: string;
  /** Single-use. */
  captchaToken?: string;
}) {
  const { auth } = getSupabaseBrowser();
  const link = `${window.location.origin}${linkOpens}`;
  return type === "signup"
    ? auth.resend({ type, email, options: { emailRedirectTo: link, captchaToken } })
    : auth.resetPasswordForEmail(email, { redirectTo: link, captchaToken });
}

/** Refused for asking twice in a minute, so the code from the first time still works. */
export const codeAlreadySent = (error: AuthError) =>
  error.code === "over_email_send_rate_limit";
