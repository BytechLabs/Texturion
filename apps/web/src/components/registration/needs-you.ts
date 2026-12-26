import { formatPhone } from "@/lib/format/phone";
import type { NeedsYou } from "@/lib/api/types";
import type { Translate } from "@/i18n/provider";

const FIX = "shell.needsYouFix";
const SEE_MORE = "shell.needsYouSeeMore";

/** The card on Settings, Numbers that is waiting for somebody. */
export const NEEDS_YOU_ANCHOR = "needs-you";
export const REGISTRATION_ANCHOR = "us-registration";

export function isRegistrationNeed(needs: NeedsYou | null | undefined): boolean {
  return needs?.kind.startsWith("registration_") ?? false;
}

/** The line and the button for each thing a number can wait on. */
const WORDS = {
  registration_rejected: ["shell.needsYouRegistrationRejected", FIX],
  registration_suspended: ["shell.needsYouRegistrationSuspended", SEE_MORE],
  registration_code: ["shell.needsYouRegistrationCode", "shell.needsYouEnterCode"],
  transfer_rejected: ["shell.needsYouTransferRejected", FIX],
  transfer_documents: ["shell.needsYouTransferDocuments", "shell.needsYouAddDocuments"],
  transfer_campaign: ["shell.needsYouTextingFailed", SEE_MORE],
  texting_failed: ["shell.needsYouTextingFailed", SEE_MORE],
} as const;

/** Null for a kind this version doesn't know, so a newer server never shows a blank line. */
export function needsYouWords(needs: NeedsYou, t: Translate): { message: string; action: string; href: string } | null {
  if (!Object.hasOwn(WORDS, needs.kind)) return null;
  const [message, action] = WORDS[needs.kind];
  return {
    message: t(message, { number: needs.number ? formatPhone(needs.number) : "" }),
    action: t(action),
    href: `/settings/numbers#${isRegistrationNeed(needs) ? REGISTRATION_ANCHOR : NEEDS_YOU_ANCHOR}`,
  };
}
