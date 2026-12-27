import { parsePickedNumber, resolveLocale } from "@loonext/shared";
import type { Locale } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Env } from "../env";
import { isKilled } from "../flags/evaluate";
import { reportHandledFailure } from "../observability/capture";
import { unwrap } from "../routes/core/http";
import { tellBooked, upcomingBookings } from "../tasks/booking-alerts";
import { resolveDestinationClock } from "./destination-clock";

type Answer =
  /** `not_asked`: no offer was waiting for this number, so it may answer something else. */
  | { outcome: "not_asked" }
  /** It answers an offer, with a number none of its times has. */
  | { outcome: "not_offered" }
  | {
      /** `look`: for the crew to book. `already`: a time was booked before this. */
      outcome: "booked" | "look" | "already";
      task_id: string;
      starts_at: string;
      again?: boolean;
      title?: string;
      clash?: boolean;
    };

/** What the crew's alert says after the time. Alerts are cut at 80 characters, so these are short. */
const ALERT_ENDS: Record<Locale, Record<"booked" | "clash" | "look" | "already", string>> = {
  en: {
    booked: ". Booked.",
    clash: ". Booked, but it overlaps another visit.",
    look: "? Not booked yet.",
    already: "? Another time is booked.",
  },
  "fr-CA": {
    booked: ". Planifié.",
    clash: ". Planifié, mais une autre visite tombe en même temps.",
    look: "? Pas encore planifié.",
    already: "? Un autre moment est planifié.",
  },
};

/**
 * A text that is nothing but a number, when the last thing asked was which time
 * suits them. Reading the same text twice books once. Null when it answers no offer.
 */
export async function answerVisitOffer(env: Env, db: SupabaseClient, input: {
  companyId: string;
  conversationId: string;
  messageId: string;
  fromE164: string;
  body: string;
  saidAt: string | null;
  company: { timezone?: string | null; locale?: string | null } | null;
}): Promise<{ isBooked: boolean; alert: string } | null> {
  const number = parsePickedNumber(input.body);
  if (number === null) return null;
  const { companyId, conversationId } = input;
  const now = new Date();
  const [clock, isOff] = await Promise.all([
    resolveDestinationClock(db, { companyId, phoneE164: input.fromE164 }),
    isKilled(env, "kill:visit-answers", companyId, db),
  ]);
  const answer = unwrap<Answer>(await db.rpc("api_pick_visit_time", {
    p_company_id: companyId, p_conversation_id: conversationId, p_message_id: input.messageId, p_number: number,
    p_said_at: input.saidAt ?? now.toISOString(), p_book: !isOff,
    // They just wrote, so the answer goes right away, at any hour.
    p_send_at: now.toISOString(), p_clock_timezone: clock.timezone, p_clock_source: clock.source,
  }), "answer to visit offer");
  if (answer.outcome === "not_asked") return null;
  if (answer.outcome === "not_offered") return { isBooked: false, alert: input.body };

  const timezone = input.company?.timezone ?? clock.timezone;
  if (answer.outcome === "booked" && !answer.again) {
    try {
      await tellBooked(env, db, {
        companyId, actorId: null, timezone, before: [],
        tasks: [{ id: answer.task_id, title: answer.title ?? "", conversation_id: conversationId }],
        after: await upcomingBookings(db, companyId, [answer.task_id]),
      });
    } catch (error) {
      void reportHandledFailure(env, "booking-alert", error, { ids: { conversationId } });
    }
  }
  const locale = resolveLocale(null, input.company?.locale ?? null);
  const when = new Intl.DateTimeFormat(locale === "fr-CA" ? "fr-CA" : "en-US", {
    timeZone: timezone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  }).format(new Date(answer.starts_at));
  return {
    isBooked: answer.outcome === "booked",
    alert: `${number}: ${when}${ALERT_ENDS[locale][answer.outcome === "booked" && answer.clash ? "clash" : answer.outcome]}`,
  };
}
