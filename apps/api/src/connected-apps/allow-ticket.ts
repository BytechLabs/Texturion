/**
 * The ticket `/oauth/authorize` hands the Allow page (D275).
 *
 * That route does not know who is at the browser and stores nothing. What it
 * passes on used to be the app's values themselves, in the page's address,
 * which anybody could write and which never got old. Now it is one ticket:
 * those values as they were checked, the time, and a signature made with a key
 * of ours. The page hands it back once somebody is signed in, and a request is
 * stored only from a ticket that is ours, younger than ten minutes, and not
 * used before. So an Allow link stops working ten minutes after it is made,
 * and nothing is stored that did not come through `/oauth/authorize`.
 *
 *   <key number>.<what was checked, as base64url JSON>.<signature>
 *
 * A ticket is not a secret and proves nothing about who holds it: it says only
 * that this server checked these values at that time. They are checked again
 * when it comes back, since an app can leave our list within ten minutes.
 */
import { z } from "zod";

import { timingSafeEqual } from "../webhooks/timing-safe-equal";
import type { AllowRequestAsked, AllowRequestChecked } from "./allow-request";
import { appKeySignature, hashOf } from "./token";
import type { AppTokenKeyring } from "./token";

/**
 * How long a link lasts. The database holds the same ten minutes for the
 * request stored from it, counted from the time in the ticket, and its word is
 * the one that holds; this one refuses an old ticket before the database is asked.
 */
export const ALLOW_TICKET_LASTS_SECONDS = 10 * 60;
/** How far two of our clocks can differ. A ticket from further ahead was not made by us. */
const CLOCKS_DIFFER_SECONDS = 30;

/** The longest the values can be, in base64url: two addresses, the app's own value, its permissions. */
const SHAPE = /^([1-9][0-9]{0,3})\.([A-Za-z0-9_-]{1,8192})\.([A-Za-z0-9_-]{43})$/;

// A name this version does not write is refused where the spelling is compared.
const written = z.object({
  v: z.literal(1),
  /** When it was made, in seconds. */
  at: z.number().int().positive(),
  /** Random, so that two links made in one second for one request are two tickets. */
  id: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  client_id: z.string(),
  redirect_uri: z.string(),
  // Never none: checked again, no permission named would mean every one the app's record holds.
  scope: z.string().min(1),
  state: z.string(),
  code_challenge: z.string(),
});

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function textOf(encoded: string): string {
  const binary = atob(encoded.replaceAll("-", "+").replaceAll("_", "/"));
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

type Written = z.infer<typeof written>;

/** The one way a ticket's values are spelled: these names, in this order, and nothing between them. */
function spell(values: Written): string {
  const { v, at, id, client_id, redirect_uri, scope, state, code_challenge } = values;
  return JSON.stringify({ v, at, id, client_id, redirect_uri, scope, state, code_challenge });
}

/** A ticket for a request that passed the check, made at `now` with the key in use. */
export async function makeAllowTicket(
  keyring: AppTokenKeyring,
  checked: Extract<AllowRequestChecked, { outcome: "ask" }>,
  now: Date,
): Promise<string> {
  const values: Written = {
    v: 1,
    at: Math.floor(now.getTime() / 1000),
    id: base64url(crypto.getRandomValues(new Uint8Array(16))),
    client_id: checked.app.client_id,
    redirect_uri: checked.redirectUri,
    scope: checked.scopes.join(" "),
    state: checked.state,
    code_challenge: checked.codeChallenge,
  };
  const body = base64url(new TextEncoder().encode(spell(values)));
  const signature = await appKeySignature(keyring, "allow-ticket", keyring.active, body);
  if (signature === null) throw new Error("the key in use is not in its own list");
  return `${keyring.active}.${body}.${signature}`;
}

export type AllowTicketRead =
  /** Not a ticket we made, or made with a key that is gone. */
  | { readonly ours: false }
  /** Ours, and older than a link lasts. */
  | { readonly ours: true; readonly ranOut: true }
  | {
      readonly ours: true;
      readonly ranOut: false;
      /** What was checked, to be checked again. */
      readonly asked: AllowRequestAsked;
      readonly askedAt: Date;
      /** What the database keeps of the ticket, so that it stores one request. */
      readonly hash: string;
    };

const NOT_OURS: AllowTicketRead = Object.freeze({ ours: false });
const RAN_OUT: AllowTicketRead = Object.freeze({ ours: true, ranOut: true });

/**
 * Is this a ticket we made, and is it still young enough? Anything that is not
 * exactly the shape, any signature that does not match, and anything inside
 * that this server would not have written answers "not ours", without saying which.
 */
export async function readAllowTicket(keyring: AppTokenKeyring, presented: unknown, now: Date): Promise<AllowTicketRead> {
  const parts = typeof presented === "string" ? SHAPE.exec(presented) : null;
  if (!parts) return NOT_OURS;
  const [ticket, number, body, signature] = parts;
  const expected = await appKeySignature(keyring, "allow-ticket", number, body);
  if (expected === null || !timingSafeEqual(expected, signature)) return NOT_OURS;

  // Signed by us, so it is what some version of this server wrote. One that
  // wrote it another way is not this one, and its ticket is not taken: the
  // text must be, letter for letter, what this version writes for its values,
  // so no name comes twice and nothing stands before, between or after them.
  let values: Written;
  try {
    const text = textOf(body);
    values = written.parse(JSON.parse(text));
    if (spell(values) !== text) return NOT_OURS;
  } catch {
    return NOT_OURS;
  }
  const age = Math.floor(now.getTime() / 1000) - values.at;
  if (age >= ALLOW_TICKET_LASTS_SECONDS) return RAN_OUT;
  // Said the way that is false for a time that is no time.
  if (!(age >= -CLOCKS_DIFFER_SECONDS)) return NOT_OURS;
  return Object.freeze({
    ours: true,
    ranOut: false,
    asked: Object.freeze({
      response_type: "code",
      client_id: values.client_id,
      redirect_uri: values.redirect_uri,
      scope: values.scope,
      state: values.state,
      code_challenge: values.code_challenge,
      code_challenge_method: "S256",
    }),
    askedAt: new Date(values.at * 1000),
    hash: await hashOf(ticket),
  });
}
