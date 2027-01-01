import { runner } from "../db/connections";
import { deadline } from "../http/deadline";
import type { KeptPasskey } from "./passkeys";
import type { SignIn } from "./secrets";

const TIMEOUT_MS = 10_000;
/** One at a time: a request for sign-in asks its questions in order. */
const CONNECTIONS = 1;

export interface Person {
  id: string;
  email: string;
  app_metadata: Record<string, unknown>;
  user_metadata: Record<string, unknown>;
  identities: { provider: string }[];
  has_password: boolean;
  factors?: { id: string; status: string }[];
  [more: string]: unknown;
}

export interface Session {
  session_id: string;
  aal: "aal1" | "aal2";
  counter: number;
  /** How somebody proved themselves, and when in seconds. */
  proofs: Record<string, number>;
  started_at: number;
  person: Person;
}

/** One of its own for each name, so a check of the name says what else there is. */
type Outcome<Name extends string, More = object> = Name extends string ? { outcome: Name } & More : never;
type Signed = Outcome<"ok", Session>;
type NeedsProof = Outcome<"needs_proof", { missing: "authenticator" | "email" }>;
type WithPerson = Outcome<"ok", { person: Person }>;

/**
 * Every question sign-in may ask, with what it answers. They are the functions
 * auth_server can run (supabase/migrations/20261231233000 and 20270101211700), and it can do nothing else.
 */
interface Questions {
  count_try: number;
  forget_tries: unknown;
  sign_up: WithPerson | Outcome<"exists" | "wait">;
  password_of: {
    user_id: string;
    confirmed: boolean;
    banned: boolean;
    known_place: boolean;
    password: string | null;
  } | null;
  with_password: Signed | Outcome<"refused">;
  new_code: WithPerson | Outcome<"none" | "wait">;
  not_sent: unknown;
  email_asked_for: string | null;
  became_of_link: "half" | "changed" | null;
  code_for_password: WithPerson | Outcome<"gone" | "wait">;
  invite: WithPerson | Outcome<"exists">;
  use_code:
    | Signed
    | Outcome<"expired" | "banned" | "half">
    | Outcome<"changed", { old_email: string; person: Person }>;
  refresh: Signed | Outcome<"gone" | "banned" | "idle" | "copied">;
  session: Outcome<"ok", Session & { has_second_factor: boolean }> | Outcome<"gone">;
  sign_out: unknown;
  own_password: string | null;
  change_password: WithPerson | Outcome<"gone" | "needs_second_factor" | "needs_code" | "wrong_code"> | NeedsProof;
  change_details: WithPerson | Outcome<"gone" | "too_large">;
  change_email: WithPerson | Outcome<"gone" | "needs_second_factor" | "exists" | "wait"> | NeedsProof;
  add_factor: Outcome<"ok" | "gone" | "needs_second_factor" | "same_name" | "too_many"> | NeedsProof;
  factor:
    | Outcome<"ok", { type: string; secret: string | null; challenged: boolean; known_place: boolean }>
    | Outcome<"none">;
  challenge:
    | Outcome<"ok", { id: string; type: string; status: string; passkeys: KeptPasskey[] }>
    | Outcome<"none">;
  prove_factor: Outcome<"ok", Session & { first_time: boolean }> | Outcome<"none" | "expired" | "used">;
  passkey_asked:
    | Outcome<"ok", { nonce: string; status: string; passkeys: KeptPasskey[] }>
    | Outcome<"none" | "expired">;
  keep_passkey: Outcome<"ok", Session & { first_time: boolean }> | Outcome<"none" | "expired" | "taken">;
  prove_passkey: Outcome<"ok", Session & { first_time: boolean }> | Outcome<"none" | "expired" | "used">;
  remove_factor: Outcome<"ok" | "none" | "needs_second_factor"> | NeedsProof;
  leave_for: unknown;
  came_back: Outcome<"ok", { trip: string; provider: string; redirect_to: string }> | Outcome<"none">;
  // `joined` when the account had another way in already.
  from_provider: Outcome<"ok", { user_id: string; joined?: boolean }> | Outcome<"banned">;
  finish_trip: unknown;
  collect: Signed | Outcome<"none" | "not_theirs">;
  look_up: WithPerson | Outcome<"none">;
  close_account: WithPerson | Outcome<"none">;
  take_factor_away: Outcome<"ok" | "none">;
}

/** Asks one of them. `given` is named as in the function, without its p_. */
export async function askSignIn<Name extends keyof Questions>(
  signIn: SignIn,
  name: Name,
  given: Record<string, string | number | null>,
): Promise<Questions[Name]> {
  const names = Object.keys(given);
  const list = names.map((argument, index) => `p_${argument} => $${index + 1}`).join(", ");
  const values = Object.values(given).map((value) => (value === null ? null : String(value)));
  const limit = deadline(TIMEOUT_MS);
  try {
    const run = runner(signIn.connectionString, limit.signal, CONNECTIONS);
    const row = await run(`select to_json(sign_in.${name}(${list}))::text as body`, values);
    return JSON.parse(row?.body ?? "null") as Questions[Name];
  } finally {
    limit.clear();
  }
}
