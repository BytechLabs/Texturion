import { Hono } from "hono";
import type { Context } from "hono";
import { cors } from "hono/cors";
import { errors } from "jose";
import { renderSVG } from "uqr";
import { z } from "zod";

import { expectedIssuer, verifyAccessToken } from "../auth/jwt";
import { closeEndedSessions } from "../auth/revoke-sessions";
import type { AppEnv } from "../context";
import { getEnv } from "../env";
import { afterResponse } from "../http/after-response";
import { passOn } from "../moving";
import { reportHandledFailure } from "../observability/capture";
import { whoAppleSigned } from "./apple";
import { newSecret, setUpAddress, stepOf } from "./authenticator";
import { emailChangePage } from "./change-page";
import { askSignIn } from "./database";
import type { Session } from "./database";
import {
  codesTriedEmail, confirmationEmail, emailChangeEmail, localeOf, newWayInEmail, passwordChangedEmail,
  passwordCodeEmail, recoveryEmail, secondStepRemovedEmail,
} from "./emails";
import { challengeOf, googleOf, leaveForGoogle, whoGoogleSentBack } from "./google";
import {
  checkNewPasskey, checkPasskey, creationOptions, newNonce, passkeyAnswer, requestOptions,
} from "./passkeys";
import { hashPassword, isPassword, NO_ACCOUNT, requireStrong } from "./passwords";
import { isOffered, notOffered } from "./providers";
import {
  banned, codeRefused, invalid, needsSecondFactor, RefusalError, sessionEnded, tooManyEmails, tooManyTries,
} from "./refusals";
import {
  captcha, countPlace, countTry, details, deviceOf, forgetTries, isTooFast, placeKey, placeOf, readBody, readEmail,
  requireCaptcha,
} from "./request";
import { decrypt, encrypt, hashOf, keyedHash, newToken, signInOf, toBase64Url, toHex, tokenHash } from "./secrets";
import type { SignIn } from "./secrets";
import {
  CODE_LASTS, CODE_WAIT, countEmail, countOwnEmail, freshCode, hashCode, send, sendFresh,
} from "./send";
import type { Fresh } from "./send";
import { publicKeys, readRefreshToken, sessionAnswer } from "./tokens";

/**
 * Sign-in, for the website and both phone apps.
 *
 * It answers at the addresses, and in the shapes, that the apps already use
 * (supabase-js on the website, SupabaseAuth on the phones). None of it is here until
 * AUTH_DB is in use (moving.ts).
 */
export const signInRoutes = new Hono<AppEnv>().basePath("/auth/v1");

/** A code that was wrong this many times is over. */
const MOST_CODE_TRIES = 20;
/** A session nobody used for a month ends, and so does one whose old token comes back. */
const IDLE = 720 * 3600;
const OVERLAP = 10;
/** For this long after a code or link by email, somebody can choose a new password without another. */
const TIME_TO_CHOOSE = 3600;
const A_DAY = 24 * 3600;
const MOST_FACTORS = 4;
/** This many codes from an authenticator within a day, from places its owner never used. */
const TRIES_WORTH_A_WORD = 10;

signInRoutes.use("*", async (c, next) => {
  const env = getEnv(c.env);
  if (signInOf(env) === null) return (await passOn(c.req.raw, env)) ?? c.notFound();
  await next();
});

signInRoutes.use("*", cors({
  origin: (origin, c) => (origin === getEnv(c.env).APP_ORIGIN ? origin : null),
  allowMethods: ["GET", "POST", "PUT", "DELETE"],
  allowHeaders: ["Authorization", "Content-Type", "apikey", "x-client-info", "x-supabase-api-version"],
  maxAge: 86_400,
}));

signInRoutes.onError((error, c) => {
  if (error instanceof RefusalError) return error.toResponse();
  void reportHandledFailure(getEnv(c.env), "sign-in", error);
  // An app that hears 503 keeps its session and asks again. Any other failure of ours
  // would have it sign the person out.
  return busy().toResponse();
});

const busy = () =>
  new RefusalError(503, "unexpected_failure", "Sign-in is busy right now. Try again in a moment.");

/** What nearly every route starts from. */
function from(c: Context<AppEnv>) {
  const env = getEnv(c.env);
  const signIn = signInOf(env)!;
  return { env, signIn, issuer: expectedIssuer(env.SUPABASE_URL) };
}

async function signedIn(c: Context<AppEnv>, session: Session): Promise<Response> {
  const { signIn, issuer } = from(c);
  c.header("Cache-Control", "no-store");
  return c.json(await sessionAnswer(signIn, issuer, session));
}

/** Whoever is asking, from their access token, as long as their session is still open. */
async function whoAsks(c: Context<AppEnv>) {
  const { env, signIn } = from(c);
  const token = /^Bearer\s+(\S+)$/i.exec(c.req.header("Authorization") ?? "")?.[1];
  if (token === undefined) {
    throw new RefusalError(401, "no_authorization", "This endpoint requires a Bearer token");
  }
  const verified = await verifyAccessToken(token, env).catch((error: unknown) => {
    if (error instanceof errors.JOSEError) {
      throw new RefusalError(403, "bad_jwt", "invalid JWT: unable to parse or verify signature");
    }
    throw error;
  });
  if (verified.sessionId === null) throw sessionEnded();
  const user = verified.userId;
  if (await isTooFast(c, `session|${verified.sessionId}`)) throw tooManyTries();
  const session = await askSignIn(signIn, "session", { user, session: verified.sessionId });
  if (session.outcome !== "ok") throw sessionEnded();
  return {
    env, signIn, user, session, ids: { user, session: verified.sessionId },
    /** They have a second factor, and this token is from before it was proved. */
    isHalfIn: session.has_second_factor && (session.aal !== "aal2" || verified.aal !== "aal2"),
  };
}

/** The sessions this ended still have alerts, a phone line and a live connection to lose. */
function closeWhatEnded(c: Context<AppEnv>): void {
  const { env } = from(c);
  afterResponse(c, closeEndedSessions(env).catch((error: unknown) =>
    reportHandledFailure(env, "sign-in-close-sessions", error),
  ));
}

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

signInRoutes.get("/.well-known/jwks.json", (c) => {
  c.header("Cache-Control", "public, max-age=600");
  return c.json(publicKeys(from(c).signIn));
});

// ---------------------------------------------------------------------------
// Making an account
// ---------------------------------------------------------------------------

signInRoutes.post("/signup", async (c) => {
  const { signIn } = from(c);
  const body = await readBody(c, {
    email: z.string(),
    password: z.string(),
    data: details.nullish(),
    gotrue_meta_security: captcha,
  });
  await requireCaptcha(c, body.gotrue_meta_security);
  const email = readEmail(body.email);
  await countEmail(c, signIn, email);
  await requireStrong(body.password);
  const fresh = await freshCode(signIn, "signup", email);
  const waiting = await askSignIn(signIn, "password_of", { email, place: "" });
  const isSame = waiting?.confirmed === false && waiting.password !== null &&
    (await isPassword(signIn, body.password, waiting.password));
  const answer = await askSignIn(signIn, "sign_up", {
    email,
    password: await hashPassword(signIn, body.password),
    same: isSame ? waiting.password : null,
    data: JSON.stringify(body.data ?? {}),
    code: fresh.codeHash,
    token: fresh.tokenHash,
    lasts: CODE_LASTS,
    wait: CODE_WAIT,
  });
  if (answer.outcome === "wait") throw tooManyEmails();
  if (answer.outcome === "exists") {
    // The apps read "no identities" as "this address has an account".
    return c.json({
      id: crypto.randomUUID(), aud: "authenticated", role: "", email, phone: "",
      app_metadata: { provider: "email", providers: ["email"] },
      user_metadata: body.data ?? {}, identities: [], is_anonymous: false,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      confirmation_sent_at: new Date().toISOString(),
    });
  }
  await sendConfirmation(c, email, fresh, answer.person);
  return c.json(answer.person);
});

async function sendConfirmation(
  c: Context<AppEnv>,
  email: string,
  fresh: Fresh,
  person: Session["person"],
): Promise<void> {
  const { signIn } = from(c);
  await sendFresh(c, signIn, email, confirmationEmail(localeOf(person), email, fresh.code), fresh);
}

signInRoutes.post("/resend", async (c) => {
  const { signIn } = from(c);
  const body = await readBody(c, {
    type: z.literal("signup"), email: z.string(), gotrue_meta_security: captcha,
  });
  await requireCaptcha(c, body.gotrue_meta_security);
  const email = readEmail(body.email);
  await countEmail(c, signIn, email);
  const fresh = await freshCode(signIn, "signup", email);
  const answer = await askSignIn(signIn, "new_code", {
    email, kind: "signup", code: fresh.codeHash, token: fresh.tokenHash, lasts: CODE_LASTS, wait: CODE_WAIT,
  });
  if (answer.outcome === "wait") throw tooManyEmails();
  if (answer.outcome === "ok") await sendConfirmation(c, email, fresh, answer.person);
  return c.json({});
});

// ---------------------------------------------------------------------------
// Codes and links from an email
// ---------------------------------------------------------------------------

signInRoutes.post("/recover", async (c) => {
  const { env, signIn } = from(c);
  const body = await readBody(c, { email: z.string(), gotrue_meta_security: captcha });
  await requireCaptcha(c, body.gotrue_meta_security);
  const email = readEmail(body.email);
  await countEmail(c, signIn, email);
  // The rest happens after the answer, which is the same whether there is an account or not.
  afterResponse(c, (async () => {
    const fresh = await freshCode(signIn, "recovery", email);
    const answer = await askSignIn(signIn, "new_code", {
      email, kind: "recovery", code: fresh.codeHash, token: fresh.tokenHash, lasts: CODE_LASTS, wait: CODE_WAIT,
    });
    if (answer.outcome !== "ok") return;
    const link = new URL("/update-password", env.APP_ORIGIN);
    link.searchParams.set("token_hash", fresh.token);
    await sendFresh(c, signIn, email, recoveryEmail(localeOf(answer.person), email, fresh.code, link.href), fresh);
  })().catch((error: unknown) => reportHandledFailure(env, "sign-in-recovery-email", error)));
  return c.json({});
});

signInRoutes.post("/verify", async (c) => {
  const { signIn } = from(c);
  const body = await readBody(c, {
    type: z.enum(["signup", "invite", "recovery", "email_change"]),
    email: z.string().optional(),
    token: z.string().max(20).optional(),
    token_hash: z.string().max(200).optional(),
  });
  // A link's token can't be guessed or made up, and the website spends those from one
  // address for everybody. A code has eight digits.
  if (!body.token_hash) await countPlace(c, signIn, "code-place");
  const spent = await spendCode(c, signIn, body);
  switch (spent.outcome) {
    case "ok": {
      return signedIn(c, spent);
    }
    case "half": {
      return c.json({ code: "200", msg: "Confirmation link accepted. Please proceed to confirm link sent to the other email" });
    }
    case "changed": {
      return c.json(spent.person);
    }
    case "banned": {
      throw banned();
    }
    default: {
      throw codeRefused();
    }
  }
});

async function spendCode(
  c: Context<AppEnv>,
  signIn: SignIn,
  given: { type: string; email?: string; token?: string; token_hash?: string },
) {
  const { type: kind } = given;
  const how = { most_tries: MOST_CODE_TRIES, ...deviceOf(c) };
  if (given.token_hash) {
    // A new account has no link: mail programs open links by themselves, and that would
    // confirm the address for whoever typed it.
    const token = kind === "signup" ? null : await hashOf(signIn, given.token_hash);
    if (token === null) return { outcome: "expired" as const };
    return askSignIn(signIn, "use_code", { kind, email: null, code: null, token, place: null, ...how });
  }
  if (!given.token || !given.email) throw invalid("Verify requires either a token or a token hash");
  const email = readEmail(given.email);
  const here = `${email}|${placeOf(c)}`;
  await countTry(signIn, "code-here", here);
  const code = await hashCode(signIn, kind, email, given.token.trim());
  const place = await placeKey(c, signIn, email);
  const spent = await askSignIn(signIn, "use_code", { kind, email, code, token: null, place, ...how });
  if (spent.outcome === "ok") await forgetTries(signIn, "code-here", here);
  return spent;
}

/**
 * Where an address change is confirmed. Opening the page changes nothing, because mail
 * programs open links by themselves. Only its button does.
 */
signInRoutes.get("/verify", async (c) => {
  if (c.req.query("type") !== "email_change") return c.notFound();
  const { signIn } = from(c);
  const token = c.req.query("token_hash") ?? "";
  const stored = await hashOf(signIn, token);
  const email = stored === null ? null : await askSignIn(signIn, "email_asked_for", { token: stored });
  return emailChangePage(c, email === null ? { step: await becameOf(signIn, stored) } : { step: "ask", token, email });
});

signInRoutes.post("/verify/email-change", async (c) => {
  const { signIn } = from(c);
  const token = new URLSearchParams(await c.req.text()).get("token_hash") ?? "";
  const { outcome } = await spendCode(c, signIn, { type: "email_change", token_hash: token });
  return emailChangePage(c, {
    step: outcome === "half" || outcome === "changed" ? outcome : await becameOf(signIn, await hashOf(signIn, token)),
  });
});

/** People open the same link twice, so a used one says where the change stands. */
const becameOf = async (signIn: SignIn, stored: string | null) =>
  (stored === null ? null : await askSignIn(signIn, "became_of_link", { token: stored })) ?? "expired";

// ---------------------------------------------------------------------------
// Signing in, and staying signed in
// ---------------------------------------------------------------------------

signInRoutes.post("/token", async (c) => {
  switch (c.req.query("grant_type")) {
    case "password": {
      return withPassword(c);
    }
    case "refresh_token": {
      return refresh(c);
    }
    case "pkce": {
      return collect(c);
    }
    case "id_token": {
      return withApple(c);
    }
    default: {
      throw new RefusalError(400, "invalid_credentials", "unsupported_grant_type");
    }
  }
});

const wrongPassword = () => new RefusalError(400, "invalid_credentials", "Invalid login credentials");

async function withPassword(c: Context<AppEnv>): Promise<Response> {
  const { signIn } = from(c);
  const body = await readBody(c, {
    email: z.string(), password: z.string(), gotrue_meta_security: captcha,
  });
  await requireCaptcha(c, body.gotrue_meta_security);
  const email = readEmail(body.email);
  const here = `${email}|${placeOf(c)}`;
  await countPlace(c, signIn, "password-place");
  await countTry(signIn, "password-here", here);
  const place = await placeKey(c, signIn, email);
  const account = await askSignIn(signIn, "password_of", { email, place });
  if (account?.known_place !== true) await countTry(signIn, "password-account", email);
  const stored = account?.password ?? null;
  // The same work with no account as with one, so the time taken says nothing.
  const isRight = await isPassword(signIn, body.password, stored ?? NO_ACCOUNT);
  if (account === null || stored === null || !isRight) throw wrongPassword();
  // Only somebody who knows the password hears more than that.
  if (account.banned) throw new RefusalError(400, "user_banned", "User is banned");
  if (!account.confirmed) throw new RefusalError(400, "email_not_confirmed", "Email not confirmed");

  const session = await askSignIn(signIn, "with_password", {
    user: account.user_id,
    password: stored,
    place,
    ...deviceOf(c),
  });
  if (session.outcome !== "ok") throw wrongPassword();
  await forgetTries(signIn, "password-here", here);
  return signedIn(c, session);
}

async function refresh(c: Context<AppEnv>): Promise<Response> {
  const { signIn } = from(c);
  const { refresh_token: token } = await readBody(c, { refresh_token: z.string() });
  const read = await readRefreshToken(signIn, token);
  if (read === null) throw noSuchToken();
  // An app that hears 429 here would sign the person out.
  if (await isTooFast(c, `refresh|${read.sessionId}`)) throw busy();
  const session = await askSignIn(signIn, "refresh", {
    session: read.sessionId, counter: read.counter, idle: IDLE, overlap: OVERLAP, ...deviceOf(c),
  });
  switch (session.outcome) {
    case "ok": {
      return signedIn(c, session);
    }
    case "banned": {
      throw new RefusalError(400, "user_banned", "Invalid Refresh Token: User Banned");
    }
    case "idle": {
      throw new RefusalError(400, "session_expired", "Invalid Refresh Token: Session Expired (Inactivity)");
    }
    case "copied": {
      closeWhatEnded(c);
      throw new RefusalError(400, "refresh_token_already_used", "Invalid Refresh Token: Already Used");
    }
    default: {
      throw noSuchToken();
    }
  }
}

const noSuchToken = () =>
  new RefusalError(400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found");

signInRoutes.post("/logout", async (c) => {
  const { signIn, ids, isHalfIn } = await whoAsks(c);
  const scope = c.req.query("scope") ?? "global";
  if (!["global", "local", "others"].includes(scope)) throw invalid(`Unsupported logout scope: ${scope.slice(0, 20)}`);
  // Half signed in, somebody may leave but not send anybody else away.
  if (isHalfIn && scope === "others") throw needsSecondFactor();
  await askSignIn(signIn, "sign_out", { ...ids, scope: isHalfIn ? "local" : scope });
  closeWhatEnded(c);
  return c.body(null, 204);
});

// ---------------------------------------------------------------------------
// Google
// ---------------------------------------------------------------------------

/** What only we and Google see of a trip follows from its state, so nothing of it is stored. */
async function secretsOf(signIn: SignIn, state: string) {
  return {
    nonce: toBase64Url(await keyedHash(signIn, "trip", `nonce|${state}`)),
    verifier: toBase64Url(await keyedHash(signIn, "trip", `verifier|${state}`)),
  };
}

const callbackAddress = (issuer: string) => `${issuer}/callback`;

const PHONE_CALLBACKS = new Set(["com.loonext.android://auth-callback", "com.loonext.ios://auth-callback"]);

/** Where a trip may end: the one page of the website that expects it, or one of our own apps. */
function endOfTrip(c: Context<AppEnv>): string {
  const website = new URL("/auth/callback", getEnv(c.env).APP_ORIGIN).href;
  let asked: URL;
  try {
    asked = new URL(c.req.query("redirect_to") ?? "");
  } catch {
    return website;
  }
  const page = `${asked.protocol}//${asked.host}${asked.pathname}`;
  return page === website || PHONE_CALLBACKS.has(page) ? asked.href : website;
}

signInRoutes.get("/authorize", async (c) => {
  const { env, signIn, issuer } = from(c);
  if (!isOffered("authorize", c.req.query("provider"))) throw notOffered();
  const google = googleOf(env);
  const challenge = c.req.query("code_challenge") ?? "";
  // Without a challenge, whoever saw the way back could take the session.
  if (!/^[\w-]{43}$/.test(challenge) || c.req.query("code_challenge_method")?.toLowerCase() !== "s256") {
    throw invalid("PKCE flow requires code_challenge_method to be s256 and a code_challenge");
  }
  await countPlace(c, signIn, "trip");
  const state = await newToken(signIn);
  await askSignIn(signIn, "leave_for", {
    provider: "google", state: await tokenHash(signIn, state), challenge, redirect: endOfTrip(c),
  });
  return c.redirect(await leaveForGoogle(google, {
    state, ...(await secretsOf(signIn, state)), redirect: callbackAddress(issuer),
  }));
});

signInRoutes.get("/callback", async (c) => {
  const { env, signIn, issuer } = from(c);
  const state = c.req.query("state") ?? "";
  const known = await hashOf(signIn, state);
  const trip = known === null ? null : await askSignIn(signIn, "came_back", { state: known });
  if (trip?.outcome !== "ok") {
    return c.redirect(withQuery(`${env.APP_ORIGIN}/login`, { error: "oauth" }));
  }
  try {
    const code = c.req.query("code");
    if (code === undefined) {
      throw new RefusalError(400, "bad_oauth_callback", "The sign-in was not finished at the provider");
    }
    const person = await whoGoogleSentBack(googleOf(env), code, {
      ...(await secretsOf(signIn, state)), redirect: callbackAddress(issuer),
    });
    const user = await accountOf(c, "google", person);
    const token = await newToken(signIn);
    await askSignIn(signIn, "finish_trip", {
      trip: trip.trip, user, code: await tokenHash(signIn, token),
    });
    return c.redirect(withQuery(trip.redirect_to, { code: token }));
  } catch (error) {
    if (!(error instanceof RefusalError)) void reportHandledFailure(env, "sign-in-google", error);
    const refusal = error instanceof RefusalError ? error : new RefusalError(500, "unexpected_failure", "Try again");
    return c.redirect(withQuery(trip.redirect_to, {
      // "access_denied" is Google's own word for somebody who changed their mind.
      error: c.req.query("error") === "access_denied" ? "access_denied" : "server_error",
      error_code: refusal.code,
      error_description: refusal.message,
    }));
  }
});

function withQuery(address: string, more: Record<string, string>): string {
  const url = new URL(address);
  for (const [name, value] of Object.entries(more)) url.searchParams.set(name, value);
  return url.href;
}

async function collect(c: Context<AppEnv>): Promise<Response> {
  const { signIn } = from(c);
  const body = await readBody(c, { auth_code: z.string().max(200), code_verifier: z.string().min(43).max(128) });
  const code = await hashOf(signIn, body.auth_code);
  if (code === null) throw noSuchTrip();
  const session = await askSignIn(signIn, "collect", {
    code, challenge: await challengeOf(body.code_verifier), ...deviceOf(c),
  });
  switch (session.outcome) {
    case "ok": {
      return signedIn(c, session);
    }
    case "not_theirs": {
      throw new RefusalError(400, "bad_code_verifier", "code challenge does not match previously saved code verifier");
    }
    default: {
      throw noSuchTrip();
    }
  }
}

const noSuchTrip = () =>
  new RefusalError(404, "flow_state_not_found", "invalid flow state, no valid flow state found");

// ---------------------------------------------------------------------------
// Apple, from the iPhone app
// ---------------------------------------------------------------------------

async function withApple(c: Context<AppEnv>): Promise<Response> {
  const { signIn } = from(c);
  const body = await readBody(c, {
    provider: z.string(), id_token: z.string().max(8192), nonce: z.string().min(32).max(128),
  });
  if (!isOffered("id_token", body.provider)) throw notOffered();
  await countPlace(c, signIn, "trip");
  const person = await whoAppleSigned(body.id_token, body.nonce);
  // One session for each token, which is good for ten minutes. The same token can be
  // written in more than one way, and what is signed inside it can't.
  const token = toHex(await keyedHash(signIn, "token", `apple|${person.subject}|${body.nonce}`));
  if ((await askSignIn(signIn, "count_try", { key: `apple:${token}`, seconds: A_DAY })) > 1) {
    throw new RefusalError(400, "bad_jwt", "ID token was used already");
  }
  return signedIn(c, await openFor(c, await accountOf(c, "apple", person)));
}

/** Whose account a provider's word opens. Its owner hears of it when that is a new way into it. */
async function accountOf(
  c: Context<AppEnv>,
  provider: "google" | "apple",
  { subject, email, data }: { subject: string; email: string; data: Record<string, unknown> },
): Promise<string> {
  const { env, signIn } = from(c);
  const account = await askSignIn(signIn, "from_provider", { provider, subject, email, data: JSON.stringify(data) });
  if (account.outcome !== "ok") throw banned();
  if (account.joined === true) {
    afterResponse(c, tellOwner(account.user_id).catch((error: unknown) =>
      reportHandledFailure(env, "new-way-in-notice", error)));
  }
  return account.user_id;

  async function tellOwner(user: string) {
    const found = await askSignIn(signIn, "look_up", { user });
    if (found.outcome !== "ok") return;
    const { person } = found;
    await send(c, person.email, newWayInEmail(localeOf(person), person.email, provider === "google" ? "Google" : "Apple"));
  }
}

/** A session for somebody their provider vouched for: a trip that never leaves the server. */
async function openFor(c: Context<AppEnv>, user: string): Promise<Session> {
  const { signIn } = from(c);
  const state = await tokenHash(signIn, await newToken(signIn));
  const code = await tokenHash(signIn, await newToken(signIn));
  const challenge = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  await askSignIn(signIn, "leave_for", { provider: "apple", state, challenge, redirect: "" });
  const trip = await askSignIn(signIn, "came_back", { state });
  if (trip.outcome !== "ok") throw new Error("a trip was lost on the way");
  await askSignIn(signIn, "finish_trip", { trip: trip.trip, user, code });
  const session = await askSignIn(signIn, "collect", { code, challenge, ...deviceOf(c) });
  // Closed in this very moment.
  if (session.outcome !== "ok") throw banned();
  return session;
}

// ---------------------------------------------------------------------------
// The person's own account
// ---------------------------------------------------------------------------

signInRoutes.get("/user", async (c) => c.json((await whoAsks(c)).session.person));

signInRoutes.on(["GET", "POST"], "/reauthenticate", async (c) => {
  const { signIn, session, ids } = await whoAsks(c);
  const { email } = session.person;
  await countOwnEmail(signIn, ids.user);
  const fresh = await freshCode(signIn, "reauthentication", email);
  const { outcome } = await askSignIn(signIn, "code_for_password", {
    ...ids, code: fresh.codeHash, token: fresh.tokenHash, lasts: CODE_LASTS, wait: CODE_WAIT,
  });
  if (outcome === "wait") throw tooManyEmails();
  if (outcome === "gone") throw sessionEnded();
  await sendFresh(c, signIn, email, passwordCodeEmail(localeOf(session.person), email, fresh.code), fresh);
  return c.json({});
});

signInRoutes.put("/user", async (c) => {
  const { env, signIn, session, ids, isHalfIn } = await whoAsks(c);
  const body = await readBody(c, {
    email: z.string().optional(),
    password: z.string().optional(),
    nonce: z.string().max(20).optional(),
    data: details.nullish(),
  });
  let { person } = session;
  if (body.password) person = await changePassword(c, body.password, body.nonce);
  if (body.data) {
    const changed = await askSignIn(signIn, "change_details", { ...ids, data: JSON.stringify(body.data) });
    if (changed.outcome === "too_large") throw invalid("User metadata is too large");
    if (changed.outcome !== "ok") throw sessionEnded();
    ({ person } = changed);
  }
  const email = body.email ? readEmail(body.email) : person.email;
  if (email !== person.email) person = await changeEmail(c, person, email);
  return c.json(person);

  async function changePassword(at: Context<AppEnv>, password: string, nonce?: string) {
    if (isHalfIn) throw needsSecondFactor();
    await countTry(signIn, "password-here", `own|${ids.session}`);
    const current = await askSignIn(signIn, "own_password", ids);
    if (current !== null && (await isPassword(signIn, password, current))) {
      throw new RefusalError(422, "same_password", "New password should be different from the old password.");
    }
    await requireStrong(password);
    const answer = await askSignIn(signIn, "change_password", {
      ...ids,
      password: await hashPassword(signIn, password),
      code: nonce ? await hashCode(signIn, "reauthentication", person.email, nonce.trim()) : null,
      fresh: TIME_TO_CHOOSE,
      most_tries: MOST_CODE_TRIES,
      place: await placeKey(at, signIn, person.email),
    });
    switch (answer.outcome) {
      case "ok": {
        closeWhatEnded(at);
        // Whoever used these up knew the old one.
        await forgetTries(signIn, "factor-account", ids.user);
        if (current !== null) {
          const { email: to } = person;
          afterResponse(at, send(at, to, passwordChangedEmail(localeOf(person), to, env.APP_ORIGIN))
            .catch((error: unknown) => reportHandledFailure(env, "sign-in-password-notice", error)));
        }
        return answer.person;
      }
      // The apps answer this one the same way. One from before that asks for a code of its own.
      case "needs_code": {
        throw new RefusalError(400, "reauthentication_needed", "Password update requires reauthentication");
      }
      case "needs_proof": {
        throw askForProof(session, answer.missing);
      }
      case "wrong_code": {
        throw new RefusalError(422, "reauthentication_not_valid", "Nonce has expired or is invalid");
      }
      case "needs_second_factor": {
        throw needsSecondFactor();
      }
      default: {
        throw sessionEnded();
      }
    }
  }

  async function changeEmail(at: Context<AppEnv>, now: Session["person"], to: string) {
    if (isHalfIn) throw needsSecondFactor();
    await countOwnEmail(signIn, ids.user);
    const old = await freshCode(signIn, "email_change", now.email);
    const next = await freshCode(signIn, "email_change", to);
    const answer = await askSignIn(signIn, "change_email", {
      ...ids, email: to, token_old: old.tokenHash, token_new: next.tokenHash, lasts: CODE_LASTS, wait: CODE_WAIT,
    });
    switch (answer.outcome) {
      case "ok": {
        const locale = localeOf(answer.person);
        const { issuer } = from(at);
        const link = (token: string) => withQuery(`${issuer}/verify`, { type: "email_change", token_hash: token });
        await sendFresh(at, signIn, to, emailChangeEmail(locale, now.email, to, link(next.token)), next);
        await sendFresh(at, signIn, now.email, emailChangeEmail(locale, now.email, to, link(old.token)), next);
        return answer.person;
      }
      case "needs_proof": {
        throw askForProof(session, answer.missing);
      }
      case "exists": {
        throw new RefusalError(422, "email_exists", "A user with this email address has already been registered");
      }
      case "wait": {
        throw tooManyEmails();
      }
      case "needs_second_factor": {
        throw needsSecondFactor();
      }
      default: {
        throw sessionEnded();
      }
    }
  }
});

// ---------------------------------------------------------------------------
// Second factors
// ---------------------------------------------------------------------------

const noSuchFactor = () =>
  new RefusalError(404, "mfa_factor_not_found", "MFA factor with the provided factor ID not found");

function factorId(c: Context<AppEnv>): string {
  const id = z.uuid().safeParse(c.req.param("id"));
  if (!id.success) throw noSuchFactor();
  return id.data;
}

/**
 * The apps ask for the code before they come here (POST /v1/mfa/proof). One from before
 * that shows this sentence. The codes are the ones the rest of the server uses.
 */
const askForProof = ({ person }: Session, missing: "authenticator" | "email") =>
  new RefusalError(
    403,
    missing === "authenticator" ? "mfa_reprove_required" : "confirmation_code_required",
    localeOf(person) === "fr-CA"
      ? "Cette modification demande un code, pour confirmer que c’est bien vous. Mettez l’application à jour ou actualisez la page, puis réessayez."
      : "This needs a code to make sure it’s you. Update the app or reload the page, then try again.",
    { prove: "change_second_step" },
  );

const needsSecondStep = () => new RefusalError(403, "insufficient_aal", "AAL2 required to enroll a new factor");

signInRoutes.post("/factors", async (c) => {
  const { env, signIn, session, ids, isHalfIn } = await whoAsks(c);
  const body = await readBody(c, {
    factor_type: z.string().max(20),
    friendly_name: z.string().max(100).default(""),
    issuer: z.string().max(100).optional(),
  });
  const type = body.factor_type;
  if (type !== "totp" && type !== "webauthn") throw invalid("factor_type needs to be totp or webauthn");
  if (isHalfIn) throw needsSecondStep();
  const secret = type === "totp" ? newSecret() : null;
  const id = crypto.randomUUID();
  const added = await askSignIn(signIn, "add_factor", {
    ...ids, factor: id, name: body.friendly_name, type, most: MOST_FACTORS,
    secret: secret === null ? null : await encrypt(signIn, "factor", secret),
  });
  switch (added.outcome) {
    case "ok": {
      break;
    }
    case "needs_second_factor": {
      throw needsSecondStep();
    }
    case "needs_proof": {
      throw askForProof(session, added.missing);
    }
    case "same_name": {
      throw new RefusalError(422, "mfa_factor_name_conflict", "A factor with the friendly name for this user already exists");
    }
    case "too_many": {
      throw new RefusalError(422, "too_many_enrolled_mfa_factors", "Maximum number of verified factors reached, unenroll to continue");
    }
    default: {
      throw sessionEnded();
    }
  }
  // A passkey is made with the challenge it asks for next.
  if (secret === null) return c.json({ id, type, friendly_name: body.friendly_name });
  const uri = setUpAddress(secret, body.issuer || new URL(env.APP_ORIGIN).host, session.person.email);
  c.header("Cache-Control", "no-store");
  return c.json({
    id, type: "totp", friendly_name: body.friendly_name,
    totp: { qr_code: renderSVG(uri, { border: 2 }), secret, uri },
  });
});

signInRoutes.post("/factors/:id/challenge", async (c) => {
  const { env, signIn, session, ids } = await whoAsks(c);
  const nonce = newNonce();
  const answer = await askSignIn(signIn, "challenge", { ...ids, factor: factorId(c), nonce });
  if (answer.outcome !== "ok") throw noSuchFactor();
  const { id, type } = answer;
  const challenge = { id, type, expires_at: Math.floor(Date.now() / 1000) + 300 };
  if (type !== "webauthn") return c.json(challenge);
  const isNew = answer.status !== "verified";
  const publicKey = await (isNew
    ? creationOptions(env, session.person, nonce, answer.passkeys)
    : requestOptions(env, nonce, answer.passkeys));
  return c.json({
    ...challenge, webauthn: { type: isNew ? "create" : "request", credential_options: { publicKey } },
  });
});

const challengeExpired = () =>
  new RefusalError(422, "mfa_challenge_expired", "MFA challenge has expired, verify against another challenge or create a new challenge.");

signInRoutes.post("/factors/:id/verify", async (c) => {
  const { env, signIn, user, session: mine, ids, isHalfIn } = await whoAsks(c);
  const factor = factorId(c);
  const body = await readBody(c, {
    challenge_id: z.uuid(), code: z.string().max(20).optional(), webauthn: passkeyAnswer.optional(),
  });
  const { email } = mine.person;
  const here = `${user}|${placeOf(c)}`;
  const place = await placeKey(c, signIn, email);
  const asked = { ...ids, factor, challenge: body.challenge_id };
  await countTry(signIn, "factor-here", here);
  const session = await (body.webauthn === undefined ? withCode(body.code ?? "") : withPasskey(body.webauthn));
  switch (session.outcome) {
    case "ok": {
      await forgetTries(signIn, "factor-here", here);
      closeWhatEnded(c);
      return signedIn(c, session);
    }
    case "used": {
      throw wrong();
    }
    case "taken": {
      throw new RefusalError(422, "mfa_verification_failed", "This passkey already belongs to an account");
    }
    case "expired": {
      throw challengeExpired();
    }
    default: {
      throw noSuchFactor();
    }
  }

  async function withCode(code: string) {
    const kept = await askSignIn(signIn, "factor", { ...asked, place });
    if (kept.outcome !== "ok" || kept.type !== "totp" || kept.secret === null) throw noSuchFactor();
    if (!kept.challenged) throw challengeExpired();
    // Whoever is here knows the password. From a new place their codes run out for a day,
    // and the owner hears of it.
    if (!kept.known_place && (await countTry(signIn, "factor-account", user)) === TRIES_WORTH_A_WORD) {
      afterResponse(c, send(c, email, codesTriedEmail(localeOf(mine.person), email, env.APP_ORIGIN))
        .catch((error: unknown) => reportHandledFailure(env, "sign-in-codes-notice", error)));
    }
    const step = await stepOf(code.trim(), await decrypt(signIn, "factor", kept.secret));
    if (step === null) throw wrong();
    return askSignIn(signIn, "prove_factor", { ...asked, step, place });
  }

  async function withPasskey(answer: z.infer<typeof passkeyAnswer>) {
    const kept = await askSignIn(signIn, "passkey_asked", asked);
    if (kept.outcome === "expired") throw challengeExpired();
    if (kept.outcome !== "ok") throw noSuchFactor();
    // Only what was asked for is an answer: a passkey is made once, and used from then on.
    if ((kept.status === "verified") !== (answer.type === "request")) throw notRight();
    if (answer.type === "create") {
      if (isHalfIn) throw needsSecondStep();
      const made = await checkNewPasskey(env, kept.nonce, answer.credential_response);
      if (made === null) throw notRight();
      return askSignIn(signIn, "keep_passkey", { ...asked, ...made, transports: made.transports.join(","), place });
    }
    const counter = await checkPasskey(env, mine.person, kept.nonce, kept.passkeys, answer.credential_response);
    if (counter === null) throw notRight();
    return askSignIn(signIn, "prove_passkey", { ...asked, credential: answer.credential_response.id, counter, place });
  }

  function wrong() {
    return new RefusalError(422, "mfa_verification_failed", "Invalid TOTP code entered");
  }

  function notRight() {
    return new RefusalError(422, "mfa_verification_failed", "This passkey could not be checked");
  }
});

signInRoutes.delete("/factors/:id", async (c) => {
  const { env, signIn, session, ids, isHalfIn } = await whoAsks(c);
  const factor = factorId(c);
  const isVerified = session.person.factors?.some(({ id, status }) => id === factor && status === "verified");
  const removed = isHalfIn && isVerified === true
    ? { outcome: "needs_second_factor" as const }
    : await askSignIn(signIn, "remove_factor", { ...ids, factor });
  if (removed.outcome === "needs_second_factor") {
    throw new RefusalError(422, "insufficient_aal", "AAL2 required to unenroll verified factor");
  }
  if (removed.outcome === "needs_proof") throw askForProof(session, removed.missing);
  if (removed.outcome !== "ok") throw noSuchFactor();
  if (isVerified === true) {
    const { person } = session;
    const email = secondStepRemovedEmail(localeOf(person), person.email, env.APP_ORIGIN);
    afterResponse(c, send(c, person.email, email)
      .catch((error: unknown) => reportHandledFailure(env, "second-step-removed-notice", error)));
  }
  return c.json({ id: factor });
});
