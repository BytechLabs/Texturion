import type { Translate } from "@/i18n/translate";

/**
 * Customer-facing porting copy (PORTING.md §8/§9 — exact, honest strings).
 * Shared by the onboarding port wizard and the Settings port card so the
 * timeline promise can never drift between surfaces. Tone matches the §4.4
 * registration copy: plain, no false urgency, no "instant".
 */

export const PORT_CHECKOUT_TIMELINE_KEYS = [
  "settings.portTransferWindow",
  "settingsMore.portTimelineTextingStarts",
] as const;

/** The 4-step tracker's label per step (PORTING.md §8.2 table). */
export const PORT_STEP_LABELS = {
  submitted: "settingsMore.portStepSubmittedLabel",
  date_confirmed: "settingsMore.portStepDateConfirmedLabel",
  number_switched: "settingsMore.portStepNumberSwitchedLabel",
  texting_live: "settingsMore.portStepTextingLiveLabel",
} as const;

/** Portability check result copy (PORTING.md §9, pre-pay). */
export function portabilityOkCopy(display: string, t: Translate): string {
  return t("settingsMore.portabilityOk", { number: display });
}

export function portabilityFailCopy(
  reason: string | null,
  t: Translate,
): string {
  const why = reason?.trim()
    ? reason.trim()
    : t("settingsMore.portabilityFailReasonUnknown");
  return t("settingsMore.portabilityFail", { reason: why });
}

/** What the carrier objected to, for a transfer it turned back (PORTING.md §9). */
export function portVoiceExceptionCopy(
  reason: string | null,
  t: Translate,
): string {
  return t("settingsMore.portStateVoiceException", {
    reason:
      reason?.trim().replace(/[.!?]+$/, "") ||
      t("settingsMore.portStateVoiceExceptionReasonUnknown"),
  });
}

/**
 * What the customer should DO while the transfer is in flight (#319). All four
 * lines existed already, in a marketing blog post — which is the one place a
 * customer who is *already mid-port* will never look. Two of them are why this
 * is worth the space:
 *
 *   - cancelling the old service before the port finishes can release the
 *     number back into the carrier pool, and that is the one way to genuinely
 *     lose it. It is one of the two mistakes behind almost every port horror
 *     story, and it is the only one the customer can make by accident while
 *     doing what feels tidy.
 *   - the number moves; the conversations do not. Export is only possible
 *     BEFORE the cutover, so saying it afterwards costs them the history.
 *
 * Ordered by what it costs to get wrong rather than by chronology — the item
 * that can lose them the number goes first, because a skim reads the bold leads
 * top-down and stops early.
 *
 * Exported as data (not inlined in the card) so the same four strings can be
 * asserted across web/Android/iOS: this is guidance a customer may read on one
 * client and act on from another, and it drifts silently if hand-kept.
 */
// #248: MOVED TO `@loonext/shared` AND RE-EXPORTED HERE, which is what the
// paragraph above was always asking for. It said these four strings exist as data
// so they can be asserted across web/Android/iOS, "and it drifts silently if
// hand-kept" — and then they lived in a web-only file, so neither phone ever said
// any of it. A port is managed from whatever device is to hand, and the mistake
// the first line prevents is available on all of them.
//
// Re-exported rather than moved-and-rewritten so every call site here is
// unchanged, and there is still exactly one definition.
export { PORT_PRE_CUTOVER_CHECKLIST } from "@loonext/shared";

/** Telnyx Canadian LOA template (PORTING.md §3.2 — linked for CA ports). */
export const CANADIAN_LOA_TEMPLATE_URL =
  "https://support.telnyx.com/en/articles/6205951-porting-a-canadian-number";
