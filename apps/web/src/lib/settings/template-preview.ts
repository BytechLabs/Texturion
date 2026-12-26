import {
  applyMergeFields,
  formatNanpNumber,
  MERGE_FIELD_SAMPLES,
} from "@loonext/shared";

/** The sample name used to show {first_name} resolving in a preview. */
export const SAMPLE_FIRST_NAME = "Dana";

/**
 * #274: a saved reply as the customer would get it, through the same substituter
 * the server uses. It can carry all seven tokens, and the preview shows each one
 * resolving: an unresolved {address} renders as nothing, which looks the same as
 * a token that does not work.
 *
 * The samples come from @loonext/shared so all three clients teach the same
 * thing. The business name and number are the REAL ones, because those are
 * facts the workspace already knows about itself and a placeholder there would
 * be less honest than the truth.
 */
export function previewTemplate(
  message: string,
  businessName: string,
  ourNumber: string | null,
): string {
  return applyMergeFields(message, {
    ...MERGE_FIELD_SAMPLES,
    businessName,
    ourNumber: ourNumber === null ? null : formatNanpNumber(ourNumber),
  });
}
