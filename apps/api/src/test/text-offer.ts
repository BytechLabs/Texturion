import type { StoredOffer } from "../messaging/offers";

/** A text the database holds back until somebody sends it, as its functions answer with it. */
export const textOffer = (over: Partial<StoredOffer> = {}): StoredOffer => ({
  id: "abababab-0000-4000-8000-000000000001", task_id: null, conversation_id: "abababab-0000-4000-8000-000000000002",
  body: "Your appointment on Tuesday, January 5 at 9:00 AM was canceled.", recipient: "Ana", phone_e164: "+14165550182",
  visit: null, phone_number_id: null, contact_timezone: null, expires_at: "2099-01-05T14:00:00+00:00",
  opted_out: false, ...over,
});
