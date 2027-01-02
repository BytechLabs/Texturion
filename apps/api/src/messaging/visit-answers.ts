import { parsePickedNumber, resolveLocale } from "@loonext/shared";
import type { Locale } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Env } from "../env";
import { isKilled } from "../flags/evaluate";
import { reportHandledFailure } from "../observability/capture";
import { unwrap } from "../routes/core/http";
import { tellBooked, upcomingBookings } from "../tasks/booking-alerts";
import { resolveDestinationClock } from "./destination-clock";

export interface VisitAnswer {
  isBooked: boolean;
  /** What the crew's alert says in place of the text itself. */
  alert: string;
  /** Set when the crew has to hear about it now, whatever else they were alerted about. */
  tell?: {
    /** Whoever offered the times hears too. */
    userId: string | null;
    /** The first time it is said, by email too. */
    byEmail: boolean;
    done: () => Promise<void>;
  };
}

type Answer =
  /** `not_asked`: no offer was waiting for this number, so it may answer something else. */
  | { outcome: "not_asked" }
  /** It answers an offer, with a number none of its times has. */
  | { outcome: "not_offered" }
  | {
      /** `look`: for the crew to book. `already`: another time is booked. `nothing`: the task is closed, or its visit was taken off. */
      outcome: "booked" | "look" | "already" | "nothing";
      offer_id: string;
      task_id: string;
      title: string;
      starts_at: string;
      offered_by: string | null;
      /** The crew was alerted about this before, or often enough. */
      told: boolean;
      /** Somebody who goes isn't free then. */
      clash: boolean;
      /** Nobody goes yet. */
      nobody: boolean;
      again?: boolean;
    };

/** What the crew's alert says after the time. Alerts are cut at 80 characters, so these are short. */
const ALERT_ENDS: Record<Locale, Record<"booked" | "clash" | "nobody" | "look" | "already" | "nothing", string>> = {
  en: {
    booked: ". Booked.",
    clash: ". Booked, but somebody isn't free then.",
    nobody: ". Booked, but nobody is going yet.",
    look: "? Not booked yet.",
    already: "? Another time is booked.",
    nothing: "? Nothing is booked.",
  },
  "fr-CA": {
    booked: ". Planifié.",
    clash: ". Planifié, mais quelqu'un n'est pas libre.",
    nobody: ". Planifié, mais personne n'y va encore.",
    look: "? Pas encore planifié.",
    already: "? Un autre moment est planifié.",
    nothing: "? Rien n'est planifié.",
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
  /** False when this text was delivered to us before. */
  isNew: boolean;
  company: { timezone?: string | null; locale?: string | null } | null;
}): Promise<VisitAnswer | null> {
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
  // Again when the first try stopped half way. It replaces the same alert then.
  if (answer.outcome === "booked" && !answer.told) {
    try {
      await tellBooked(env, db, {
        companyId, actorId: null, timezone, before: [],
        tasks: [{ id: answer.task_id, title: answer.title, conversation_id: conversationId }],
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
  let end: keyof (typeof ALERT_ENDS)["en"] = answer.outcome;
  if (answer.nobody) end = "nobody";
  else if (answer.clash) end = "clash";
  // What they say after it was settled is news once. The rest until the crew has heard it.
  const isSettled = answer.outcome === "already" || answer.outcome === "nothing";
  const isNews = !answer.told && (input.isNew || !isSettled);
  return {
    isBooked: answer.outcome === "booked",
    alert: `${number}: ${when}${ALERT_ENDS[locale][end]}`,
    tell: isNews ? {
      userId: answer.offered_by,
      byEmail: !isSettled,
      done: async () => {
        if (isSettled) return;
        unwrap(await db.from("visit_offers").update({ told_at: new Date().toISOString() })
          .eq("company_id", companyId).eq("id", answer.offer_id).select("id"), "alert about a visit offer");
      },
    } : undefined,
  };
}
