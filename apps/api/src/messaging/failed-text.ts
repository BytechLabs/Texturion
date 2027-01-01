import { sendFailureAction } from "@loonext/shared";

/** The text that carried a quote or a payment request to the customer, and the last one that reminded them. */
export const CARRIED_BY_EMBED = "reminder_message_id," +
  "message:messages!message_id(status,error_reason,error_code)," +
  "reminder:messages!reminder_message_id(status,error_reason,error_code,created_at)";

export interface CarriedBy {
  status: string | null;
  error_reason?: string | null;
  error_code?: string | null;
}

/** What a row says about its texts. */
export interface CarriedRow {
  message_id: string | null;
  message?: CarriedBy | null;
  reminder_message_id?: string | null;
  reminder?: (CarriedBy & { created_at: string }) | null;
}

export interface FailedText {
  message_id: string;
  send_again: boolean;
  /** They have the quote or the request, and only the reminder never arrived. */
  reminder?: true;
}

/**
 * The text behind something the customer was to open, when it never reached
 * them. Without this a quote reads as waiting for an answer nobody was asked for.
 * `send_again` is whether sending it again can help: not for a landline, and not
 * for somebody who asked for no more texts.
 */
export function failedText(
  messageId: string | null | undefined,
  message: CarriedBy | null | undefined,
): FailedText | null {
  if (!messageId || message?.status !== "failed") return null;
  return {
    message_id: messageId,
    send_again: sendFailureAction(message.error_reason, message.error_code) === "send_again",
  };
}

/**
 * The same for a row that can be reminded about: the last text counts, because a
 * reminder that arrived carries the same link as the text that didn't.
 */
export function lastTextFailed(row: CarriedRow, openedAt: string | null = null): FailedText | null {
  const first = failedText(row.message_id, row.message);
  if (!row.reminder_message_id || !row.reminder) return first;
  const reminder = failedText(row.reminder_message_id, row.reminder);
  if (reminder === null) return null;
  if (openedAt !== null && Date.parse(openedAt) > Date.parse(row.reminder.created_at)) return null;
  return first === null ? { ...reminder, reminder: true } : reminder;
}
