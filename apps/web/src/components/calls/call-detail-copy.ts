/**
 * #336 — what the call permalink SAYS, kept pure.
 *
 * Split from the component for the same reason `composer-banner.ts` is split
 * from its renderer: this is the judgement call on the page, it has a state that
 * reads as a bug if it is got wrong, and it needs neither React nor an API
 * client to decide. Importing the component into a test drags the
 * public-env validation in with it, which is a poor reason to leave it
 * untested.
 */
import type { Translate } from "@/i18n/translate";
import type { CallDetail as CallDetailRow } from "@/lib/api/types";

/**
 * The honest transcript state.
 *
 * The pipeline is best-effort by design — transcription can be off, over the
 * monthly cap, or simply fail — so "no words" is normal rather than
 * exceptional, and the reader needs to tell "we tried and there was nothing"
 * from "we never tried". An empty panel would read as a bug in both cases.
 * A call without a voicemail answers null: the page draws no card to say so.
 * *Applying: G10 — system states must be precise.*
 */
export function transcriptState(
  call: CallDetailRow,
  t: Translate,
): { text: string; muted: boolean } | null {
  if (call.voicemail_transcript) {
    return { text: call.voicemail_transcript, muted: false };
  }
  if (!call.has_voicemail) {
    // The outcome and the recording can genuinely disagree: a call can end as
    // `voicemail` and the recording still fail to store. Saying "no voicemail
    // was left" there contradicts the line directly above it, which reads as a
    // broken page rather than a missing file — so the two cases get different
    // words. Caught by looking at the rendered page, not by reading the code.
    return call.outcome === "voicemail"
      ? { text: t("shell.transcriptRecordingLost"), muted: true }
      : null;
  }
  if (call.voicemail_transcript_attempted_at) {
    return {
      text: t("shell.transcriptNoWords"),
      muted: true,
    };
  }
  return {
    text: t("shell.transcriptNotYet"),
    muted: true,
  };
}
