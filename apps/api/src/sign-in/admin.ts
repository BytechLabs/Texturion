import { askSignIn } from "./database";
import type { Person } from "./database";
import { readEmail } from "./request";
import { RefusalError } from "./refusals";
import { newToken, tokenHash } from "./secrets";
import type { SignIn } from "./secrets";

/**
 * Answers `db.auth.admin`, which the rest of the server uses to look people up.
 *
 * It is called from inside the server and is no address on the internet: a request to
 * /auth/v1/admin from outside finds nothing (routes.ts).
 */

const PREFIX = "/auth/v1/admin/";
/** An invitation is opened when somebody has the time, not within minutes. */
const INVITE_LASTS = 7 * 24 * 3600;

const USER = /^users\/([\da-f-]{36})$/i;
const FACTORS = /^users\/([\da-f-]{36})\/factors$/i;
const FACTOR = /^users\/([\da-f-]{36})\/factors\/([\da-f-]{36})$/i;

export const isAdminRequest = (url: URL) => url.pathname.startsWith(PREFIX);

export async function answerAdmin(signIn: SignIn, url: URL, init: RequestInit): Promise<Response> {
  try {
    return Response.json(await answer(signIn, url.pathname.slice(PREFIX.length), init));
  } catch (error) {
    if (error instanceof RefusalError) return error.toResponse();
    throw error;
  }
}

async function answer(signIn: SignIn, path: string, init: RequestInit): Promise<unknown> {
  const asked = `${init.method ?? "GET"} ${path}`;
  const [method] = asked.split(" ");
  const user = USER.exec(path)?.[1];
  if (user !== undefined && method === "GET") return find(signIn, user);
  if (user !== undefined && method === "PUT") return close(signIn, user, bodyOf(init));

  const owner = FACTORS.exec(path)?.[1];
  if (owner !== undefined && method === "GET") return (await find(signIn, owner)).factors ?? [];

  const factor = FACTOR.exec(path);
  if (factor !== null && method === "DELETE") {
    const [, person, id] = factor;
    const { outcome } = await askSignIn(signIn, "take_factor_away", { user: person, factor: id });
    if (outcome !== "ok") throw new RefusalError(404, "mfa_factor_not_found", "Factor not found");
    return { id };
  }
  if (asked === "POST generate_link") return invite(signIn, bodyOf(init));
  throw new Error(`the server asked sign-in for something it doesn't do: ${method} ${path.replaceAll(/[\da-f-]{36}/gi, ":id")}`);
}

const bodyOf = (init: RequestInit) => JSON.parse(typeof init.body === "string" ? init.body : "{}") as Record<string, unknown>;

const noSuchUser = () => new RefusalError(404, "user_not_found", "User not found");

async function find(signIn: SignIn, user: string): Promise<Person> {
  const found = await askSignIn(signIn, "look_up", { user });
  if (found.outcome !== "ok") throw noSuchUser();
  return found.person;
}

/** The one change the server makes to somebody's account is to close it (routes/account.ts). */
async function close(signIn: SignIn, user: string, body: Record<string, unknown>): Promise<Person> {
  const hours = /^(\d+)h$/.exec(String(body.ban_duration))?.[1];
  if (hours === undefined || typeof body.email !== "string") {
    throw new Error("sign-in only closes accounts: an address and a ban are both needed");
  }
  const until = new Date(Date.now() + Number(hours) * 3_600_000).toISOString();
  const closed = await askSignIn(signIn, "close_account", { user, email: body.email, until });
  if (closed.outcome !== "ok") throw noSuchUser();
  return closed.person;
}

async function invite(signIn: SignIn, body: Record<string, unknown>): Promise<unknown> {
  if (body.type !== "invite" || typeof body.email !== "string") {
    throw new Error("sign-in only makes links for invitations");
  }
  const token = await newToken(signIn);
  const answered = await askSignIn(signIn, "invite", {
    email: readEmail(body.email),
    data: JSON.stringify(body.data ?? {}),
    token: await tokenHash(signIn, token),
    lasts: INVITE_LASTS,
  });
  if (answered.outcome !== "ok") {
    throw new RefusalError(422, "email_exists", "A user with this email address has already been registered");
  }
  return {
    ...answered.person,
    // The caller writes its own email and builds its own link from the token.
    action_link: "", email_otp: "", hashed_token: token, redirect_to: "", verification_type: "invite",
  };
}
