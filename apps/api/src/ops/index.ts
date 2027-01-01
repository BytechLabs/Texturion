/**
 * The support portal (D337): a Worker of its own at ops.loonext.com, where a workspace is
 * given back to whoever lost it. docs/SUPPORT-PORTAL.md says how it is used and set up.
 *
 * It decides nothing. Each step is a function in the schema `support`, which asks for the
 * session, the proofs and a reason itself, and this Worker has no other way into the database.
 */
import { Hono } from "hono";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { z } from "zod";

import { shareConnections } from "../db/connections";
import { whoCameIn } from "./access";
import { items, json, NoPasskeyError, RefusedError, rows, SignedOutError, value } from "./database";
import type { OpsEnv } from "./env";
import type { Html } from "./layout";
import { askPage, changesPage, companyPage, foundPage, homePage, messagePage, openPage, passkeyPage, signInPage } from "./pages";
import {
  addRequest, challengeIn, checkNewPasskey, checkPasskey, creationOptions, requestOptions, signInRequest,
} from "./passkeys";
import { requestPage } from "./request-page";
import type { Refused } from "./request-page";
import { startRestore } from "./restore";
import { hashOf, newSecret } from "./secrets";
import { SCRIPT, STYLE } from "./static";
import { fromField } from "./time";
import type { Change, FoundWorkspace, Request as SupportRequest, WaitingRequest, Workspace } from "./types";

interface App {
  Bindings: OpsEnv;
  Variables: { email: string; session: string };
}
type Ask = Context<App>;
type Form = Record<string, string | undefined>;

const COOKIE = "__Host-support";
const EIGHT_HOURS = 8 * 3600;
const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** Where somebody may go on after they signed in again. Nothing outside the portal. */
const NEXT = new RegExp(String.raw`^/(?:company|request)/${ID}$`, "u");

const HEADERS: Record<string, string> = {
  "content-security-policy":
    "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "cache-control": "no-store",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  // Not `no-referrer`: a browser then sends `Origin: null` with our own forms.
  "referrer-policy": "same-origin",
  "strict-transport-security": "max-age=31536000",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
};

const app = new Hono<App>();

app.use(async (_, next) => shareConnections(next));

app.use(async (c, next) => {
  await next();
  for (const [name, text] of Object.entries(HEADERS)) c.res.headers.set(name, text);
});

/** Nobody sees anything before Cloudflare Access let them in, not even the sign-in page. */
app.use(async (c, next) => {
  const email = await whoCameIn(c.env, c.req.raw);
  if (email === null) return c.html(messagePage("Not here", "This address is for Loonext support."), 403);
  c.set("email", email);
  const token = getCookie(c, COOKIE);
  // With the address, so a cookie works only for whom Access let in.
  c.set("session", token === undefined ? "" : await hashOf(`${email}:${token}`));
  return next();
});

/** What changes something has to start on one of our own pages. */
app.use(async (c, next) => {
  const isOurs = c.req.header("origin") === c.env.OPS_ORIGIN && c.req.header("sec-fetch-site") === "same-origin";
  if (c.req.method === "GET" || (c.req.method === "POST" && isOurs)) return next();
  return c.html(messagePage("Not from here", "Open the portal and do it there."), 403);
});
app.use(bodyLimit({ maxSize: 64 * 1024 }));

app.onError((error, c) => {
  if (error instanceof SignedOutError) {
    const next = NEXT.exec(new URL(c.req.url).pathname.split("/").slice(0, 3).join("/"))?.[0];
    return c.redirect(next === undefined ? "/sign-in" : `/sign-in?next=${encodeURIComponent(next)}`, 303);
  }
  if (error instanceof RefusedError) return c.html(messagePage("That didn’t work", error.message), 422);
  // The code and never the message, which could quote a row.
  console.error("the portal failed", (error as { code?: string }).code ?? error.name);
  return c.html(messagePage("Something broke", "Nothing was changed by this step unless the page says so. Try again."), 500);
});
app.notFound((c) => c.html(messagePage("There is nothing here", "Go back to the first page."), 404));


app.get("/portal.css", (c) => c.body(STYLE, 200, { "content-type": "text/css; charset=utf-8" }));
app.get("/portal.js", (c) => c.body(SCRIPT, 200, { "content-type": "text/javascript; charset=utf-8" }));

// Signing in ------------------------------------------------------------------

app.get("/sign-in", (c) => c.html(signInPage(c.var.email, NEXT.exec(c.req.query("next") ?? "")?.[0] ?? "/")));
app.get("/passkey", (c) => c.html(passkeyPage(c.var.email)));

/** What the script on those two pages sends. It shows `problem` as it is. */
async function sent<T extends z.ZodType>(c: Ask, schema: T): Promise<z.infer<T>> {
  const body: unknown = await c.req.json().catch(() => null);
  const read = schema.safeParse(body);
  if (!read.success) throw new RefusedError("That didn't work. Try again");
  return read.data;
}
const answering = (work: (c: Ask) => Promise<object>) => async (c: Ask) => {
  try {
    return c.json(await work(c));
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    return c.json({ problem: `${error.message}.`, isOver: error instanceof NoPasskeyError }, 422);
  }
};

app.post("/sign-in/start", answering(async (c) => {
  const challenge = newSecret();
  const passkeys = items(await value(c.env, "challenge", c.var.email, challenge, null));
  if (passkeys.length === 0) throw new NoPasskeyError("You have no passkey yet. Ask whoever gave you access for a link to add one");
  return requestOptions(c.env, challenge, passkeys);
}));

app.post("/sign-in", answering(async (c) => {
  const { answer } = await sent(c, signInRequest);
  const challenge = challengeIn(answer.response.clientDataJSON);
  const [kept] = await rows<{ public_key: string; counter: number }>(c.env, "passkey", c.var.email, answer.id);
  const counter = challenge === null || kept === undefined ? null : await checkPasskey(c.env, challenge, kept, answer);
  if (counter === null) throw new RefusedError("This passkey doesn't work here");
  const token = newSecret();
  await value(c.env, "sign_in", c.var.email, challenge, answer.id, counter, await hashOf(`${c.var.email}:${token}`), c.env.PORTAL_KEY);
  setCookie(c, COOKIE, token, { path: "/", secure: true, httpOnly: true, sameSite: "Strict", maxAge: EIGHT_HOURS });
  return {};
}));

app.post("/passkey/start", answering(async (c) => {
  const { link } = await sent(c, addRequest.pick({ link: true }));
  const challenge = newSecret();
  const passkeys = items(await value(c.env, "challenge", c.var.email, challenge, await hashOf(link)));
  return creationOptions(c.env, c.var.email, challenge, passkeys);
}));

app.post("/passkey", answering(async (c) => {
  const { link, answer } = await sent(c, addRequest);
  const challenge = challengeIn(answer.response.clientDataJSON);
  const passkey = challenge === null ? null : await checkNewPasskey(c.env, challenge, answer);
  if (passkey === null) throw new RefusedError("This passkey doesn't work here");
  await value(c.env, "add_passkey", c.var.email, await hashOf(link), challenge, passkey.id, passkey.publicKey, passkey.counter);
  return {};
}));

app.post("/sign-out", async (c) => {
  await value(c.env, "sign_out", c.var.session);
  deleteCookie(c, COOKIE, { path: "/", secure: true });
  return c.redirect("/sign-in", 303);
});

// Finding a workspace ---------------------------------------------------------

const formOf = async (c: Ask): Promise<Form> =>
  Object.fromEntries(Object.entries(await c.req.parseBody()).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
const allOf = async (c: Ask, name: string): Promise<string[]> => {
  const { [name]: picked = [] } = await c.req.parseBody({ all: true });
  return (Array.isArray(picked) ? picked : [picked]).filter((one) => typeof one === "string");
};

app.get("/", async (c) => c.html(homePage(await rows<WaitingRequest>(c.env, "waiting", c.var.session))));

app.post("/find", async (c) => {
  const { text = "" } = await formOf(c);
  try {
    return await c.html(foundPage(text, await rows<FoundWorkspace>(c.env, "find", c.var.session, text)));
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    return c.html(homePage(await rows<WaitingRequest>(c.env, "waiting", c.var.session), `${error.message}.`), 422);
  }
});

// One workspace ---------------------------------------------------------------

/** What one step needs. It answers where to go on, or null for the page it started on. */
type Step = (c: Ask, id: string, form: Form) => Promise<string | null>;

const workspaceOf = (c: Ask, id: string) => json<Workspace>(c.env, "company", c.var.session, id, null);
/** Refuses a field that isn't there, like a browser does. */
function needed(form: Form, name: string, what: string): string {
  const text = form[name]?.trim() ?? "";
  if (text === "") throw new RefusedError(what);
  return text;
}
function timeIn(form: Form, name: string, timeZone: string): string {
  const instant = fromField(needed(form, name, "Pick a day and a time"), timeZone);
  if (instant === null) throw new RefusedError("Pick a day and a time");
  return instant;
}

app.get(`/company/:id{${ID}}`, async (c) => {
  const id = c.req.param("id");
  try {
    return await c.html(companyPage(await workspaceOf(c, id)));
  } catch (error) {
    // It wants a reason the first time in eight hours.
    if (error instanceof RefusedError && error.message === "Say why") return c.html(openPage(id, await value(c.env, "workspace_name", c.var.session, id)));
    throw error;
  }
});

app.post(`/company/:id{${ID}}`, async (c) => {
  const id = c.req.param("id");
  try {
    await value(c.env, "company", c.var.session, id, (await formOf(c)).why ?? "");
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    return c.html(openPage(id, await value(c.env, "workspace_name", c.var.session, id), `${error.message}.`), 422);
  }
  return c.redirect(`/company/${id}`, 303);
});

app.get(`/company/:id{${ID}}/changes`, async (c) => {
  const id = c.req.param("id");
  const before = new Date(c.req.query("before") ?? Number.NaN);
  const [workspace, changes] = await Promise.all([
    workspaceOf(c, id),
    rows<Change>(c.env, "changes", c.var.session, id, Number.isNaN(before.getTime()) ? null : c.req.query("before") ?? null),
  ]);
  return c.html(changesPage(workspace, changes));
});

app.get(`/company/:id{${ID}}/ask`, async (c) => c.html(askPage(await workspaceOf(c, c.req.param("id")), {})));

app.post(`/company/:id{${ID}}/ask`, async (c) => {
  const workspace = await workspaceOf(c, c.req.param("id"));
  const form = await formOf(c);
  try {
    const request = await value(
      c.env, "ask", c.var.session, workspace.id, needed(form, "person", "Say whose account it was"), needed(form, "from", "Say which address they wrote from"),
      form.new_email?.trim() || null, timeIn(form, "since", workspace.timezone), form.why ?? "",
    );
    return c.redirect(`/request/${request}`, 303);
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    return c.html(askPage(workspace, form as Record<string, string>, `${error.message}.`), 422);
  }
});

// One request -----------------------------------------------------------------

/** With `?again`, the page loads itself, which doesn't keep anybody signed in. */
const requestOf = (c: Ask, id: string) => json<SupportRequest>(c.env, "request", c.var.session, id, c.req.query("again") !== undefined);
const why = (form: Form) => form.why ?? "";

/** The database has written down what to do by now, so a start that failed can be tried again. */
async function start(c: Ask, run: string | null): Promise<null> {
  if (run === null || !(await startRestore(c.env, run))) {
    throw new RefusedError("It is written down, but Amazon didn't start it. Press “Start again”");
  }
  return null;
}

const STEPS: Record<string, Step> = {
  link: async (c, id, form) =>
    value(c.env, "send_link", c.var.session, id, form.kind ?? "", form.kind === "colleague" ? needed(form, "person", "Say whom to ask") : null, why(form)),
  "proof/card": async (c, id, form) => value(c.env, "record_proof", c.var.session, id, "card", why(form)),
  "proof/number": async (c, id, form) => value(c.env, "record_proof", c.var.session, id, "number", why(form)),
  asked: async (c, id, form) => value(c.env, "record_answer", c.var.session, id, form.email ?? null, form.answer ?? null, why(form)),
  lock: async (c, id, form) => value(c.env, "lock", c.var.session, id, why(form)),
  preview: async (c, id, form) => {
    const { timezone } = await requestOf(c, id);
    return start(c, await value(c.env, "preview", c.var.session, id, timeIn(form, "back_to", timezone), why(form)));
  },
  start: async (c, id) => start(c, (await requestOf(c, id)).run?.id ?? null),
  erased: async (c, id, form) => {
    const who = (form.who ?? "").split("\n").map((line) => line.trim()).filter((line) => line !== "")
      // (416) 555-0142 is how people write what the database keeps as +14165550142.
      .map((line) => (line.includes("@") ? line : line.replaceAll(/\D/gu, "").replace(/^1?(\d{10})$/u, "+1$1") || line));
    const missing = items(await value(c.env, "erased_by_owner", c.var.session, id, who, why(form)));
    if (missing.length > 0) throw new RefusedError(`The copy has no customer with ${missing.join(", ")}`);
    return start(c, (await requestOf(c, id)).run?.id ?? null);
  },
  "old-values": async (c, id, form) => start(c, await value(c.env, "use_old_values", c.var.session, id, form.use === "yes", why(form))),
  approve: async (c, id, form) => start(c, await value(c.env, "approve", c.var.session, id, form.counts ?? "{}", why(form))),
  "take-back": async (c, id, form) => start(c, await value(c.env, "take_back", c.var.session, id, why(form))),
  "give-back": async (c, id, form) => value(c.env, "give_back", c.var.session, id, why(form)),
  drop: async (c, id, form) => value(c.env, "drop_request", c.var.session, id, why(form)),
  correct: async (c, id, form) => {
    // Once the records are back, only the address can change, and the form has no more than that.
    const isAll = form.since !== undefined;
    const { timezone } = await requestOf(c, id);
    return value(
      c.env, "correct", c.var.session, id, isAll ? timeIn(form, "since", timezone) : null, isAll ? await allOf(c, "taken") : null, form.new_email?.trim() || null,
      form.second_step_lost === "yes", why(form),
    );
  },
};

const show = async (c: Ask, id: string, refused?: Refused): Promise<Html> => requestPage(await requestOf(c, id), refused);

app.get(`/request/:id{${ID}}`, async (c) => c.html(await show(c, c.req.param("id"))));

/** Does a step and shows the request again, with what was refused beside its button. */
const doing = (name: string, step: Step) => async (c: Ask) => {
  const id = c.req.param("id")!;
  const form = await formOf(c);
  try {
    await step(c, id, form);
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    return c.html(await show(c, id, { step: form.kind === undefined ? name : `${name}/${form.kind}`, problem: `${error.message}.`, typed: form.who ?? "", why: form.why ?? "" }), 422);
  }
  return c.redirect(`/request/${id}`, 303);
};

for (const [name, step] of Object.entries(STEPS)) app.post(`/request/:id{${ID}}/${name}`, doing(name, step));
app.post(`/request/:id{${ID}}/objection/:objection{${ID}}`, doing("objection", async (c, _, form) =>
  value(c.env, "clear_objection", c.var.session, c.req.param("objection")!, why(form))));

export default app;
