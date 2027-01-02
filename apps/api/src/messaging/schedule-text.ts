/**
 * Writing a scheduled text, shared by a reply in an open conversation and by
 * the first text to a new customer.
 */
import { SCHEDULED_BODY_MAX, SCHEDULED_HORIZON_DAYS } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import { ApiError } from "../http/errors";
import { unwrap } from "../routes/core/http";
import { loadAutomaticTextSettings } from "./automatic-text-settings";
import type { DestinationClock } from "./destination-clock";
import { removeScheduledMedia, storeScheduledMedia } from "./media";
import type { DecodedMediaItem, ScheduledMediaFile } from "./media";

interface ScheduleOutcome {
  outcome: string;
  scheduled_message?: Record<string, unknown>;
  limit?: number;
  limit_days?: number;
}

export function scheduledHorizonError(days: number) {
  return new ApiError("validation_failed", `We can hold a message for up to ${days} days.`, {
    key: "apiRefusals.scheduledTextHorizon",
    vars: { days: String(days) },
  });
}

export function scheduledQuietHoursError(localHour: number) {
  const hour = String(localHour).padStart(2, "0");
  return new ApiError(
    "quiet_hours_confirmation_required",
    `That lands at ${hour}:00 where this customer is. Confirm with quiet_hours_confirmed to schedule it anyway.`,
    { key: "apiRefusals.scheduledTextQuietHours", vars: { hour } },
  );
}

/** What a client needs to know about a waiting text's files: how many, of what. */
export function scheduledMediaSummary(media: unknown) {
  return ((media ?? []) as ScheduledMediaFile[]).map(({ content_type, size_bytes }) => ({
    content_type,
    size_bytes,
  }));
}

export async function scheduleText(
  db: SupabaseClient,
  args: {
    companyId: string;
    conversationId: string;
    userId: string;
    body: string;
    sendAt: Date;
    clock: DestinationClock;
    needsQuietConfirmation: boolean;
    idempotencyKey: string | null;
    media: DecodedMediaItem[];
  },
): Promise<{ scheduledMessage: Record<string, unknown>; replayed: boolean }> {
  if (args.body.trim().length > SCHEDULED_BODY_MAX) {
    throw new ApiError(
      "validation_failed",
      `A scheduled text can be up to ${SCHEDULED_BODY_MAX} characters.`,
      { key: "apiRefusals.scheduledTextTooLong", vars: { max: String(SCHEDULED_BODY_MAX) } },
    );
  }
  const settings = await loadAutomaticTextSettings(db, args.companyId);
  const files = await storeScheduledMedia(db, args.companyId, args.media);
  let kept = false;
  try {
    const result = unwrap<ScheduleOutcome>(
      await db.rpc("api_schedule_message", {
        p_company_id: args.companyId,
        p_conversation_id: args.conversationId,
        p_user_id: args.userId,
        p_body: args.body,
        p_send_at: args.sendAt.toISOString(),
        p_clock_timezone: args.clock.timezone,
        p_clock_source: args.clock.source,
        p_idempotency_key: args.idempotencyKey,
        p_needs_quiet_confirmation: args.needsQuietConfirmation,
        p_expires_at: new Date(
          args.sendAt.getTime() + settings.scheduled_text_expiry_hours * 3_600_000,
        ).toISOString(),
        p_media: files,
      }),
      "schedule message",
    );
    kept = result.outcome === "scheduled";
    return { scheduledMessage: scheduledRow(result, args.clock), replayed: !kept };
  } finally {
    if (!kept) await removeScheduledMedia(db, files);
  }
}

function scheduledRow(result: ScheduleOutcome, clock: DestinationClock): Record<string, unknown> {
  switch (result.outcome) {
    case "scheduled":
    case "replayed": {
      const { media, ...row } = result.scheduled_message ?? {};
      return { ...row, media: scheduledMediaSummary(media) };
    }
    case "quiet_confirmation": {
      throw scheduledQuietHoursError(clock.localHour);
    }
    case "key_conflict": {
      throw new ApiError("conflict", "Idempotency-Key was already used for a different scheduled text.", {
        key: "apiRefusals.scheduledTextKeyUsed",
      });
    }
    case "not_found": {
      throw new ApiError("not_found", "That conversation is not here.");
    }
    case "in_the_past": {
      throw new ApiError(
        "validation_failed",
        "That time has already passed. Pick one in the future.",
        { key: "apiRefusals.timeAlreadyPassed" },
      );
    }
    case "too_far_out": {
      throw scheduledHorizonError(result.limit_days ?? SCHEDULED_HORIZON_DAYS);
    }
    case "thread_cap": {
      throw new ApiError(
        "validation_failed",
        `This conversation already has ${result.limit} messages waiting to send.`,
        { key: "apiRefusals.conversationWaitingLimit", vars: { limit: String(result.limit) } },
      );
    }
    case "company_cap": {
      throw new ApiError(
        "validation_failed",
        `Your workspace already has ${result.limit} messages waiting to send.`,
        { key: "apiRefusals.workspaceWaitingLimit", vars: { limit: String(result.limit) } },
      );
    }
    default: {
      // A sentinel this has not been taught about. A plain throw, so it
      // surfaces as a 500 in PostHog rather than being dressed up as a
      // validation message the person could act on.
      throw new Error(`unexpected schedule outcome: ${result.outcome}`);
    }
  }
}
