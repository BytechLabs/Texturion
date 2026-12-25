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

/** Telnyx Canadian LOA template (PORTING.md §3.2 — linked for CA ports). */
export const CANADIAN_LOA_TEMPLATE_URL =
  "https://support.telnyx.com/en/articles/6205951-porting-a-canadian-number";
