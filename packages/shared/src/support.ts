/**
 * What the apps say about reaching us. The message itself goes to `POST /v1/support` (D215).
 */

/** Where support mail goes. */
export const SUPPORT_EMAIL = "support@loonext.com";

/** The longest message Help takes. */
export const SUPPORT_MESSAGE_MAX = 4000;

/**
 * How fast we answer. Two business days is what a one-person company can still keep in a bad
 * week, and an answer that never comes is worse than a slow one.
 */
export const SUPPORT_RESPONSE_TIME_KEY = "settings.helpResponseTime";

/** Kept by a step in docs/RELEASING.md: whoever reported a problem hears when it is fixed. */
export const SUPPORT_FIX_PROMISE_KEY = "settings.helpFixPromise";

/** Looks a key up in one language's catalogue. */
export type SayKey = (key: string) => string;

export interface SupportTopic {
  questionKey: string;
  answerKey: string;
}

/** The questions people write in with most, most common first. */
export const SUPPORT_TOPICS: readonly SupportTopic[] = [
  { questionKey: "settings.helpFaqUsSendQ", answerKey: "settings.helpFaqUsSendA" },
  { questionKey: "settings.helpFaqPendingQ", answerKey: "settings.helpFaqPendingA" },
  { questionKey: "settings.helpFaqStoppedQ", answerKey: "settings.helpFaqStoppedA" },
  { questionKey: "settings.helpFaqNotGotQ", answerKey: "settings.helpFaqNotGotA" },
  { questionKey: "settings.helpFaqPortQ", answerKey: "settings.portTransferWindow" },
];
