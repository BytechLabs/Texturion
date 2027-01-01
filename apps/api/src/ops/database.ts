import { runner } from "../db/connections";
import { deadline } from "../http/deadline";
import type { OpsEnv } from "./env";

/** The portal may say these words to whoever works in it. */
export class RefusedError extends Error {
  override readonly name: string = "RefusedError";
}
/** Pressing again can't help. */
export class NoPasskeyError extends RefusedError {
  override readonly name = "NoPasskeyError";
}
/** Their half hour or eight hours are over. */
export class SignedOutError extends Error {
  override readonly name = "SignedOutError";
}

type Argument = string | number | boolean | string[] | object | null;
/** Functions of the schema `support`. The portal can run nothing else. */
type Rows = "find" | "waiting" | "changes" | "passkey";
type Values =
  | "challenge" | "add_passkey" | "sign_in" | "sign_out" | "workspace_name" | "company" | "request" | "ask" | "correct" | "send_link"
  | "record_proof" | "record_answer" | "lock" | "clear_objection" | "preview" | "erased_by_owner" | "use_old_values" | "approve"
  | "take_back" | "give_back" | "drop_request";

const LONGEST_MS = 30_000;
const UUID = /[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/giu;

/** As Postgres reads each of them: a list as `{"a","b"}`, and an object as JSON. */
function written(value: Argument): string | null {
  if (value === null || typeof value === "string") return value;
  if (Array.isArray(value)) return `{${value.map((item) => JSON.stringify(item)).join(",")}}`;
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

async function ask(env: OpsEnv, text: string, values: Argument[]): Promise<string | null> {
  const limit = deadline(LONGEST_MS);
  try {
    const run = runner(env.SUPPORT_DB.connectionString, limit.signal);
    const row = await run(text, values.map((value) => written(value)));
    return row?.answer ?? null;
  } catch (error) {
    const { code, message } = error as { code?: string; message?: string };
    if (code === "SU002") throw new SignedOutError();
    if (code === "SU001") throw new RefusedError(message);
    // The restore's own refusals name the run, which says nothing to a person.
    if (message?.startsWith("restore: ")) {
      throw new RefusedError(`The restore says: ${message.slice(9).replaceAll(UUID, "it")}`);
    }
    throw error;
  } finally {
    limit.clear();
  }
}

const places = (values: Argument[]) => values.map((_, index) => `$${index + 1}`).join(", ");

/** Every row a function answers. */
export async function rows<T>(env: OpsEnv, name: Rows, ...values: Argument[]): Promise<T[]> {
  const from = `support.${name}(${places(values)})`;
  const answer = await ask(env, `select coalesce(jsonb_agg(to_jsonb(x)), '[]')::text as answer from ${from} x`, values);
  return JSON.parse(answer ?? "[]") as T[];
}

/** The one thing a function answers, as text: nothing, an id, a list or JSON. */
export const value = (env: OpsEnv, name: Values, ...values: Argument[]): Promise<string | null> =>
  ask(env, `select support.${name}(${places(values)})::text as answer`, values);

export const json = async <T>(env: OpsEnv, name: Values, ...values: Argument[]): Promise<T> =>
  JSON.parse((await value(env, name, ...values)) ?? "null") as T;

/** The items of a list as Postgres writes it. Ours hold ids, addresses and numbers. */
export const items = (list: string | null): string[] =>
  Array.from((list ?? "{}").slice(1, -1).matchAll(/"((?:[^"\\]|\\.)*)"|([^,]+)/gu), ([, quoted, plain]) =>
    plain ?? quoted.replaceAll(/\\(.)/gu, "$1"));
