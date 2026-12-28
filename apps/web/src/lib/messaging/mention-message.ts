import type { Translate } from "@/i18n/provider";
import type { ApiError } from "@/lib/api/error";

/** Matches the server's cap so the composer refuses before the note bounces. */
export const MAX_MENTIONS_PER_NOTE = 10;

/**
 * Turn a mention rejection into something a person can act on.
 *
 * The API answers a bad mention with a zod-shaped string that opens with the
 * field name. That is right for the wire and wrong on screen: the author reads
 * "mention_user_ids" and cannot tell which teammate to remove.
 */
export function mentionAwareMessage({ message, serverMessage = message }: ApiError, t: Translate): string {
  if (!serverMessage.startsWith("mention_user_ids")) return message;
  return serverMessage.includes("access to this conversation")
    ? t("thread.mentionNoAccess")
    : t("thread.mentionCap", { count: MAX_MENTIONS_PER_NOTE });
}
