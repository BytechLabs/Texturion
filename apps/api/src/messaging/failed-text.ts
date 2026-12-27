import { sendFailureAction } from "@loonext/shared";

/** The text that carried a quote or a payment request to the customer. */
export const CARRIED_BY_EMBED = "message:messages!message_id(status,error_reason,error_code)";

export interface CarriedBy {
  status: string | null;
  error_reason: string | null;
  error_code: string | null;
}

/**
 * The text behind something the customer was to open, when it never reached
 * them. Without this a quote reads as waiting for an answer nobody was asked for.
 * `send_again` is whether sending it again can help: not for a landline, and not
 * for somebody who asked for no more texts.
 */
export function failedText(
  messageId: string | null,
  message: CarriedBy | null | undefined,
): { message_id: string; send_again: boolean } | null {
  if (messageId === null || message?.status !== "failed") return null;
  return {
    message_id: messageId,
    send_again: sendFailureAction(message.error_reason, message.error_code) === "send_again",
  };
}
