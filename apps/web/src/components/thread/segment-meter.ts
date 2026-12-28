import { estimateSegments } from '@loonext/shared';
import type { SmsEncoding } from '@loonext/shared';

/**
 * Composer segment hint (APP-LAYOUT-V2 §3.2): a PASSIVE `stone-400` text line,
 * NOT a control. It appears only once a text counts as 2 or more of the
 * plan's messages; one that counts as 1 shows nothing, so short texts stay
 * clean. Reads "Counts as N messages", the word the Usage page uses, and turns
 * amber only from 4. Uses the shared
 * estimator (SPEC §9 GSM-7/UCS-2 rules) — the same math the API pre-checks with
 * and the cap counts, so the hint always matches the bill.
 */

export const METER_WARN_AT_SEGMENTS = 4;

/** MMS is metered at a flat 3 segments (SPEC §7) regardless of body length. */
export const MMS_SEGMENTS = 3;

export interface SegmentMeterState {
  visible: boolean;
  /** Underlying SMS part count (kept as `segments` for the shared estimator). */
  segments: number;
  encoding: SmsEncoding;
  /** "Counts as 2 messages": plain language, the same word as on the Usage page. */
  label: string;
  /** Amber at ≥4 parts (§3.2). */
  warn: boolean;
}

/** Every catalogue key this module names. */
export type SegmentMeterKey =
  | "thread.countsAsOne"
  | "thread.countsAsMany";

/** The reader's resolver. */
export type SaySegmentMeter = (
  key: SegmentMeterKey,
  vars?: Record<string, string>,
) => string;

export function segmentMeter(
  text: string,
  hasMedia: boolean,
  say: SaySegmentMeter,
): SegmentMeterState {
  // Attaching anything makes this an MMS, billed at a flat 3 parts whatever
  // the body says. Counting the text alone told people a photo with "ok" on
  // it cost nothing, which is three times off, so the media case answers
  // first and always shows.
  if (hasMedia) {
    return {
      visible: true,
      segments: MMS_SEGMENTS,
      encoding: "GSM-7",
      label: say("thread.countsAsMany", { count: String(MMS_SEGMENTS) }),
      warn: false,
    };
  }
  const estimate = estimateSegments(text);
  return {
    visible: estimate.segments >= 2,
    segments: estimate.segments,
    encoding: estimate.encoding,
    /*
     * ONE and MANY are separate keys, not one sentence with an "s" appended.
     * French agrees the noun with the count ("1 message", "2 messages") and a
     * language that also agreed an article or a verb would have nowhere to
     * put it. Both phones have carried the pair since their own pass.
     */
    label:
      estimate.segments === 1
        ? say("thread.countsAsOne")
        : say("thread.countsAsMany", { count: String(estimate.segments) }),
    warn: estimate.segments >= METER_WARN_AT_SEGMENTS,
  };
}
