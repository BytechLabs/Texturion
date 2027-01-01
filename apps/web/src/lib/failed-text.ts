/** The text that carried a quote or a payment request, when it never arrived. */
export interface FailedText {
  message_id: string;
  /** Sending it again can help. */
  send_again: boolean;
  /** They have it, and only the reminder never arrived. */
  reminder?: boolean;
}

const TITLES = {
  quote: { text: "thread.leadQuoteFailed", reminder: "thread.leadQuoteReminderFailed" },
  request: { text: "thread.leadRequestFailed", reminder: "thread.leadOwedReminderFailed" },
} as const;

/** What the bold line says about it, by what the customer was left without. */
export function failedTitle(about: keyof typeof TITLES, failed: FailedText | null | undefined) {
  return TITLES[about][failed?.reminder ? "reminder" : "text"];
}
