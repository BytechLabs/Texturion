import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { unwrap } from "../routes/core/http";
import { nextSendableInstant, resolveDestinationClock } from "./destination-clock";

/**
 * D317: a change somebody makes never texts a customer by itself. The database holds the
 * text back (`text_has_a_yes`), the change answers with it as an offer, and it goes once a
 * person has seen it and pressed Send. A feature that texts a customer as a consequence of
 * something else puts its text in `scheduled_messages` and answers with `withOffers`.
 */
export const storedOffers = z.array(z.object({
  id: z.uuid(),
  task_id: z.uuid().nullable(),
  conversation_id: z.uuid(),
  body: z.string(),
  /** The customer's name, or null when nobody typed one. */
  recipient: z.string().nullable(),
  phone_e164: z.string().nullable(),
  /** The time it says, for a list that has no room for every text. Neither: the visit is off. */
  visit: z.object({ at: z.string().nullable(), on: z.string().nullable(), timezone: z.string() }).nullable(),
  phone_number_id: z.uuid().nullable(),
  contact_timezone: z.string().nullable(),
  expires_at: z.string(),
  /** They replied STOP, so nobody can text them about it. */
  opted_out: z.boolean(),
}));
export type StoredOffer = z.infer<typeof storedOffers>[number];

export interface TextOffer extends Omit<StoredOffer, "phone_number_id" | "contact_timezone" | "expires_at"> {
  /** When it would go, if that isn't at once: never at night, where the customer is. */
  sends_at: string | null;
}

/** When it is night at the customer's, the first hour that isn't. At once when that would be too late to be of use. */
async function opensAt(db: SupabaseClient, companyId: string, offer: StoredOffer, now: Date): Promise<string | null> {
  if (!offer.phone_e164) return null;
  const { quiet, timezone, region } = await resolveDestinationClock(db, {
    companyId, phoneE164: offer.phone_e164, contactTimezone: offer.contact_timezone, atUtc: now,
  });
  const next = quiet ? nextSendableInstant(timezone, region, now) : null;
  return next && next.getTime() < Date.parse(offer.expires_at) ? next.toISOString() : null;
}

export async function textOffers(
  db: SupabaseClient, companyId: string, stored: StoredOffer[] = [],
): Promise<TextOffer[]> {
  const now = new Date();
  return Promise.all(stored.map(async (offer) => {
    const { phone_number_id: _line, contact_timezone: _timezone, expires_at: _expiry, ...shown } = offer;
    return { ...shown, sends_at: await opensAt(db, companyId, offer, now) };
  }));
}

/** `{ offers }` for the answer to a change, or nothing when no customer would hear of it. */
export async function withOffers(db: SupabaseClient, companyId: string, stored?: StoredOffer[]) {
  const offers = await textOffers(db, companyId, stored);
  return offers.length > 0 ? { offers } : {};
}

interface Sending {
  companyId: string;
  userId: string;
  texts: { id: string; body?: string }[];
}

/** Lets the texts go. One that a teammate settled first, or that lapsed, is missing from `sent`. */
export async function sendOffers(db: SupabaseClient, { companyId, userId, texts }: Sending) {
  const now = new Date();
  const offers = unwrap<StoredOffer[]>(
    await db.rpc("texts_offered", { p_company_id: companyId, p_user_id: userId, p_ids: texts.map(({ id }) => id) }),
    "offered texts",
  );
  const asked = new Map(texts.map((text) => [text.id, text]));
  const sending = await Promise.all(offers.map(async (offer) => ({
    id: offer.id, body: asked.get(offer.id)?.body, sends_at: await opensAt(db, companyId, offer, now),
  })));
  const sent = new Set(unwrap<string[]>(await db.rpc("api_send_offered_texts", {
    p_company_id: companyId, p_user_id: userId,
    p_texts: sending.map(({ sends_at, ...text }) => ({ ...text, send_at: sends_at ?? now.toISOString() })),
  }), "send offered texts"));
  return { sent: sending.filter(({ id }) => sent.has(id)).map(({ id, sends_at }) => ({ id, sends_at })) };
}
