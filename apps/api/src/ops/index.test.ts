/** The support portal (D337): who gets in, where an action may start, and what each step asks. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { newPasskeyDevice } from "../test/passkey-device";
import type { Twist } from "../test/passkey-device";
import type { OpsEnv } from "./env";
import portal from "./index";
import type { Step, Request as SupportRequest } from "./types";

const asked = vi.hoisted(() => [] as { name: string; values: (string | null)[] }[]);
const answers = vi.hoisted(() => new Map<string, unknown>());

/** How many arguments each function of `support` takes, from the migrations. */
const MIGRATIONS = join(import.meta.dirname, "..", "..", "..", "..", "supabase", "migrations");
const TAKES = new Map(
  readdirSync(MIGRATIONS).filter((file) => file > "20270102150000").flatMap((file) =>
    [...readFileSync(join(MIGRATIONS, file), "utf8").matchAll(/create (?:or replace )?function support\.(\w+)\(([^)]*)\)/gu)]
      .map(([, name, list]) => [name, list.split(",").filter((one) => /\S/u.test(one)).length] as const)),
);

vi.mock("../db/connections", () => ({
  shareConnections: async (work: () => Promise<unknown>) => work(),
  runner: () => async (text: string, values: (string | null)[]) => {
    const [, name] = /support\.(\w+)\(/u.exec(text)!;
    if (TAKES.get(name) !== values.length) throw new Error(`support.${name} doesn't take ${values.length}`);
    asked.push({ name, values });
    const answer = answers.get(name);
    if (answer instanceof Error) throw answer;
    return { answer: answer === undefined || answer === null || typeof answer === "string" ? (answer ?? null) : JSON.stringify(answer) };
  },
}));

const SITE = "https://ops.loonext.com";
const env: OpsEnv = {
  OPS_ORIGIN: SITE, SUPPORT_DB: { connectionString: "postgres://" }, PORTAL_KEY: "the portal’s own", ACCESS_TEAM: "sample", ACCESS_AUDIENCE: "portal",
  RESTORE_KEY_ID: "sample", RESTORE_KEY_SECRET: "shown once",
  RESTORE_MACHINE: "arn:aws:states:us-east-2:000000000000:stateMachine:loonext-restore",
};
const COMPANY = "d3370000-0000-4000-8000-000000000001";
const REQUEST = "d3370000-0000-4000-8000-0000000000c1";
const RUN = "d3370000-0000-4000-8000-0000000000aa";
const ISSUER = "https://sample.cloudflareaccess.com";

let keys: Awaited<ReturnType<typeof generateKeyPair>>;
let access: string;
let started: unknown[];
let amazonAnswers: number;
beforeAll(async () => {
  keys = await generateKeyPair("RS256");
  access = await pass();
});
beforeEach(async () => {
  asked.length = 0;
  answers.clear();
  started = [];
  amazonAnswers = 200;
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: "one", alg: "RS256" };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.url === `${ISSUER}/cdn-cgi/access/certs`) return Response.json({ keys: [jwk] });
    if (request.url !== "https://states.us-east-2.amazonaws.com/") throw new Error(`Nobody may ask ${request.url}`);
    started.push(await request.json());
    return new Response("{}", { status: amazonAnswers });
  }));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function pass(changes: { email?: string; audience?: string; issuer?: string; type?: string; expires?: string; key?: CryptoKey } = {}) {
  const email = "email" in changes ? changes.email : "Helga@example.com";
  return new SignJWT({ type: changes.type ?? "app", ...(email !== undefined && { email }) })
    .setProtectedHeader({ alg: "RS256", kid: "one" }).setIssuedAt().setIssuer(changes.issuer ?? ISSUER)
    .setAudience(changes.audience ?? "portal").setExpirationTime(changes.expires ?? "1h").sign(changes.key ?? keys.privateKey);
}

const OURS = { origin: SITE, "sec-fetch-site": "same-origin" };
const get = async (path: string, headers: Record<string, string> = {}) =>
  portal.request(`${SITE}${path}`, { headers: { "cf-access-jwt-assertion": access, cookie: "__Host-support=sample", ...headers } }, env);
const press = async (path: string, form: Record<string, string> | [string, string][] = {}, headers: Record<string, string> = OURS) =>
  portal.request(`${SITE}${path}`, {
    method: "POST", body: new URLSearchParams(form), headers: { "cf-access-jwt-assertion": access, cookie: "__Host-support=sample", ...headers },
  }, env);
const send = async (path: string, body: object) =>
  portal.request(`${SITE}${path}`, {
    method: "POST", body: JSON.stringify(body), headers: { "cf-access-jwt-assertion": access, "content-type": "application/json", ...OURS },
  }, env);
const refusal = (code: string, message: string) => Object.assign(new Error(message), { code });

const request = (changes: Partial<SupportRequest> = {}): SupportRequest => ({
  id: REQUEST, company_id: COMPANY, company_name: "Harbour Plumbing", timezone: "America/Toronto", user_id: "u1", person: "Dana Reyes",
  person_second_step: false, is_closed: false, asked_from: "dana.new@example.com", new_email: null, address_before: null, new_email_read_at: null, old_email: "dana@example.com",
  return_address: "dana@example.com", second_step_lost: false, state: "open", plan_ended: false, broke_in_at: "2027-01-02T15:00:00Z", taken_over: ["u1"],
  locked_at: "2027-01-05T15:00:00Z", given_back_at: null, created_at: "2027-01-05T14:00:00Z",
  proofs: (["card", "number"] as const).map((kind) => ({ kind, strong: false, made_at: "2027-01-05T14:30:00Z", recorded_by: "helga@example.com" })),
  objections: [], could_vouch: [], team: [], log: [], has_paid: true, has_number: true, old_email_lost: false, not_reached: [], from_before: [], payments_changed: false, files: null, proved: false, free_at: null,
  why_not_restore: null, why_not_give_back: null, run: null, ...changes,
});
const run = (changes: Partial<NonNullable<SupportRequest["run"]>>): SupportRequest["run"] => ({
  id: RUN, state: "compared", back_to: "2027-01-02T14:59:00Z", counts: { contacts: { gone: 2 } }, problem: null, working: false,
  approved_at: null, applied_at: null, undo_asked_at: null, unsure_too: false, erasures_asked: false, names: {}, team: [], ...changes,
});

it.each([
  ["no signature", async () => ""],
  ["another application's", async () => pass({ audience: "other" })],
  ["another team's", async () => pass({ issuer: "https://other.cloudflareaccess.com" })],
  ["one that is over", async () => pass({ expires: "-1m" })],
  ["one somebody else signed", async () => pass({ key: (await generateKeyPair("RS256")).privateKey })],
  ["a program's, without a person", async () => pass({ email: undefined })],
  ["another kind of token", async () => pass({ type: "org" })],
])("shows nothing without a pass from Cloudflare Access: %s", async (_, made) => {
  const token = await made();
  for (const path of ["/", "/sign-in", "/portal.js", `/request/${REQUEST}`]) {
    // oxlint-disable-next-line no-await-in-loop -- one after another is enough
    expect((await get(path, { "cf-access-jwt-assertion": token })).status).toBe(403);
  }
  expect(asked).toEqual([]);
});

it("shows nothing while its secrets are missing", async () => {
  for (const missing of [{ ACCESS_AUDIENCE: "" }, { ACCESS_TEAM: "" }]) {
    // oxlint-disable-next-line no-await-in-loop -- one after another is enough
    const response = await portal.request(`${SITE}/`, { headers: { "cf-access-jwt-assertion": access } }, { ...env, ...missing });
    expect(response.status).toBe(403);
  }
});

it("offers more ways to prove it when somebody from before said no", async () => {
  const objection = { id: RUN, email: "priya@example.com", is_old: true, made_at: "2027-01-05T14:00:00Z", cleared_at: null, said: null };
  const textOf = async (why_not_clear: string | null, more: Partial<SupportRequest> = {}) => {
    answers.set("request", request({ proofs: [], objections: [{ ...objection, why_not_clear }], ...more }));
    const response = await get(`/request/${REQUEST}`);
    return response.text();
  };
  const stuck = await textOf("It takes a third proof");
  expect(stuck).toContain("Dana Reyes has the business number");
  // No button that is refused anyway.
  expect(stuck).not.toContain("Set it aside</button>");
  await expect(textOf("It takes a third proof", { has_number: false })).resolves.not.toContain("Dana Reyes has the business number");
  const free = await textOf(null);
  expect(free).toContain("Set it aside</button>");
  expect(free).not.toContain("Dana Reyes has the business number");
  expect(free).toContain("so ask them first");
  const phoned = await textOf(null, { objections: [{ ...objection, said: "Priya never heard of it", why_not_clear: null }] });
  expect(phoned).toContain("They said it on the phone: Priya never heard of it");
  expect(phoned).not.toContain("so ask them first");
});

it("says first whether it is locked, and leaves a no to the box about it", async () => {
  const objections = [{ id: RUN, email: "priya@example.com", is_old: false, made_at: "2027-01-05T14:00:00Z", cleared_at: null, said: null, why_not_clear: null }];
  const topOf = async (more: Partial<SupportRequest>) => {
    answers.set("request", request(more));
    const response = await get(`/request/${REQUEST}`);
    return (await response.text()).split('class="quiet"')[0];
  };
  await expect(topOf({})).resolves.toContain("Locked since Jan 5, 2027, 10:00 AM");
  const open = await topOf({ locked_at: null, objections });
  expect(open).toContain("Not locked");
  // The red box below says it, with who and when.
  expect(open).not.toContain("said no");
});

it("shows what was refused beside the button, with its part of the page open", async () => {
  answers.set("request", request());
  answers.set("drop_request", refusal("SU001", "Sample refusal"));
  const text = await (await press(`/request/${REQUEST}/drop`, { why: "They \"said\" so" })).text();
  const part = /<details open><summary>It wasn’t their account, close this request<\/summary>(.*?)<\/details>/su.exec(text)?.[1];
  expect(part).toContain('<p role="alert" class="bad">Sample refusal.</p>');
  expect(part).toContain('name="why" value="They &quot;said&quot; so"');
  expect(text.split("Sample refusal")).toHaveLength(2);
  expect(text.split("<details open>")).toHaveLength(2);
});

it("sums up what comes back, and shows only what needs a word with the owner", async () => {
  const team = [["Dana Reyes", true, true], ["Priya Nair", true, false], ["R. Hollis", false, false]] as const;
  answers.set("request", request({ run: run({
    counts: { contacts: { gone: 1000, erased: 1 }, tasks: { removed: 2, unsure: 3 }, tags: { gone: 5 }, company_members: { added: 1 } }, names: { tags: "Labels" },
    team: team.map(([name, active, owns]) => ({ user_id: name, name, role: "admin", active, owns })),
  }) }));
  const text = await (await get(`/request/${REQUEST}`)).text();
  const [before, ...after] = text.split(/<details ><summary>Every kind of record.*?<\/details>/su);
  expect(after).toHaveLength(1);
  const shown = (before + after.join("")).replaceAll(/<[^>]+>/gu, " ").replaceAll(/\s+/gu, " ");
  expect(shown).toContain("1,007 records come back Customers 1,000, Tasks 2");
  expect(shown).toContain("Changed, and nobody can tell by whom Tasks 3 Use the old values for these");
  expect(shown).toContain("Dana Reyes owns it. Priya Nair can open it too. R. Hollis can’t open it");
  expect(shown).not.toContain("stays erased");
  expect(text).toContain("Labels (tags)");
});

it("locks or takes the records back out while somebody says no", async () => {
  const objections = [{ id: RUN, email: "priya@example.com", is_old: false, made_at: "2027-01-05T14:00:00Z", cleared_at: null, said: null, why_not_clear: null }];
  const textOf = async (more: Partial<SupportRequest>) => {
    answers.set("request", request({ objections, ...more }));
    const response = await get(`/request/${REQUEST}`);
    return response.text();
  };
  const open = await textOf({ locked_at: null });
  expect(open).toContain("Lock it");
  expect(open).toContain("priya@example.com is right, close this request");
  const back = await textOf({ run: run({ state: "applied" }) });
  expect(back).toContain("Take them out");
  expect(back).toContain("Change how they sign in");
  expect(back).not.toContain("When they last had it");
  const out = await textOf({ run: run({ state: "applied", undo_asked_at: "2027-01-05T14:00:00Z" }) });
  expect(out).toContain("Taking the records back out");
  await expect(textOf({ address_before: "dana@example.com" })).resolves.toContain("dana@example.com signs in again, with a new password.");
});

it("says who can't be reached, and sends the link to a new address again until it is pressed", async () => {
  answers.set("request", request({ new_email: "dana.new@example.com", not_reached: ["priya@example.com"] }));
  const text = await (await get(`/request/${REQUEST}`)).text();
  expect(text).toContain("Ask priya@example.com before you hand it over</summary>");
  // Until somebody wrote down what they said, nothing offers the hand-over.
  answers.set("request", request({ run: run({ state: "applied" }), not_reached: ["priya@example.com"], why_not_give_back: "Ask whoever no email reaches first" }));
  const held = await (await get(`/request/${REQUEST}`)).text();
  expect(held).toContain('<button class="main">Save the answer</button>');
  expect(held).not.toMatch(/Hand it over|It can’t be handed over/u);
  // An address the person had themselves is called on a number from before.
  answers.set("request", request({ old_email: "dana@example.com", not_reached: ["dana@example.com"], from_before: ["dana@example.com", "raj@example.com"] }));
  const own = await (await get(`/request/${REQUEST}`)).text();
  expect(own).toMatch(/Call Dana Reyes before you hand it over.*Call a number the workspace had before/su);
  expect(own).toContain("Write down a no by phone");
  // Nobody presses a link that never arrived there.
  answers.set("request", request({ proofs: [], old_email: "dana@example.com", old_email_lost: true, log: [{ at: "2027-01-05T14:00:00Z", by: "h", action: "link_sent", reason: "a", details: { kind: "email" } }] }));
  const lost = await (await get(`/request/${REQUEST}`)).text();
  expect(lost).not.toContain("Waiting for dana@example.com");
  expect(lost).toMatch(/knows the card that pays.*Try dana@example.com again/su);
  answers.set("request", request({ proofs: [], could_vouch: [{ user_id: RUN, name: "Priya Nair", email: "priya@example.com", second_step: true, no_email: true }], old_email: "dana@example.com", old_email_lost: true }));
  const both = await (await get(`/request/${REQUEST}`)).text();
  expect(both).toMatch(/has the business number.*Ask somebody who ran it with Dana Reyes.*The last email didn’t arrive.*Try dana@example.com again/su);
  expect(own.match(/type="radio" name="email"[^>]*>/gu)).toHaveLength(1);
  expect(own).toContain('value="raj@example.com"');
  expect(text).toContain("Send the link to dana.new@example.com again");

  answers.set("request", request({ new_email: "dana.new@example.com", new_email_read_at: "2027-01-05T14:00:00Z" }));
  const pressed = await get(`/request/${REQUEST}`);
  await expect(pressed.text()).resolves.not.toContain("Send the link to dana.new@example.com again");
});

it("doesn't keep anybody signed in by a page that loads itself again", async () => {
  answers.set("request", request({ run: run({ state: "reading", counts: null, working: true }) }));
  const text = await (await get(`/request/${REQUEST}`)).text();
  const [, next] = /content="30; url=([^"]*)"/u.exec(text)!;
  await get(next);
  expect(asked.map(({ values }) => values[2])).toEqual(["false", "true"]);
});

it.each([
  ["another site", { origin: "https://elsewhere.example", "sec-fetch-site": "cross-site" }],
  ["another part of our own site", { origin: "https://app.loonext.com", "sec-fetch-site": "same-site" }],
  ["a page that hides where it is", { origin: "null", "sec-fetch-site": "same-origin" }],
  ["no page at all", {}],
])("does nothing that started on %s", async (_, headers) => {
  expect((await press(`/request/${REQUEST}/give-back`, { why: "sample" }, headers as Record<string, string>)).status).toBe(403);
  expect(asked).toEqual([]);
});

it("can't be framed, kept by a browser or made to load anything else", async () => {
  answers.set("waiting", []);
  for (const response of [await get("/"), await get("/nowhere"), await press("/find", {}, {})]) {
    expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
});

async function addPasskey(twist: Twist = {}) {
  const phone = newPasskeyDevice(SITE);
  answers.set("challenge", "{}");
  const options = await (await send("/passkey/start", { link: "sample-link" })).json<Parameters<typeof phone.create>[0]>();
  const { type, id, rawId, response } = phone.create(options, twist).credential_response;
  return { phone, response: await send("/passkey", { link: "sample-link", answer: { type, id, rawId, response } }) };
}
async function signIn(phone: ReturnType<typeof newPasskeyDevice>, twist: Twist = {}) {
  const added = asked.findLast(({ name }) => name === "add_passkey")!.values;
  answers.set("challenge", `{${phone.id}}`);
  answers.set("passkey", [{ public_key: added[4], counter: 3 }]);
  const options = await (await send("/sign-in/start", {})).json<Parameters<typeof phone.answer>[0]>();
  const { type, id, rawId, response } = phone.answer(options, { counter: 4, ...twist }).credential_response;
  return send("/sign-in", { answer: { type, id, rawId, response } });
}

it("adds a passkey with a link, and signs in with it", async () => {
  const { phone, response } = await addPasskey();
  expect(response.status).toBe(200);
  const [challenge, added] = asked;
  expect(challenge.values[0]).toBe("helga@example.com");
  // The link itself never reaches the database, and the passkey answers what was asked.
  expect(challenge.values[2]).toMatch(/^[\da-f]{64}$/u);
  expect(added.values.slice(0, 4)).toEqual(["helga@example.com", challenge.values[2], challenge.values[1], phone.id]);

  const signed = await signIn(phone);
  expect(signed.status).toBe(200);
  const cookie = signed.headers.get("set-cookie")!;
  expect(cookie).toMatch(/^__Host-support=[\w-]{43}; Max-Age=28800; Path=\/; HttpOnly; Secure; SameSite=Strict$/u);
  const session = asked.find(({ name }) => name === "sign_in")!.values;
  expect(session.slice(2, 4)).toEqual([phone.id, "4"]);
  expect(session.at(-1)).toBe(env.PORTAL_KEY);

  // The same cookie is the same session, and only for the same person.
  answers.set("waiting", []);
  const sessionOf = async (token: string) => {
    await get("/", { cookie: cookie.split(";")[0], "cf-access-jwt-assertion": token });
    return asked.at(-1)!.values[0];
  };
  await expect(sessionOf(access)).resolves.toBe(session[4]);
  await expect(sessionOf(await pass({ email: "omar@example.com" }))).resolves.not.toBe(session[4]);
});

const WRONG: [string, Twist][] = [
  ["another site", { origin: "https://app.loonext.com" }],
  ["another site's passkey", { rpId: "app.loonext.com" }],
  ["a page inside another one", { crossOrigin: true }],
  ["a phone that didn't look who it is", { isUnlocked: false }],
  ["another kind of answer", { type: "payment.get" }],
];
it.each(WRONG)("takes no new passkey from %s", async (_, twist) => {
  expect((await addPasskey(twist)).response.status).toBe(422);
  expect(asked.map(({ name }) => name)).toEqual(["challenge"]);
});
it.each([...WRONG, ["an older copy of it", { counter: 3 }] as [string, Twist]])("signs nobody in with %s", async (_, twist) => {
  const { phone } = await addPasskey();
  const response = await signIn(phone, twist);
  expect(response.status).toBe(422);
  expect(response.headers.get("set-cookie")).toBeNull();
  expect(asked.some(({ name }) => name === "sign_in")).toBe(false);
});

it("asks for a sign-in when the session is over, and goes on inside the portal only", async () => {
  answers.set("lock", refusal("SU002", "Sign in again"));
  const response = await press(`/request/${REQUEST}/lock`, { why: "sample" });
  expect(response.status).toBe(303);
  const path = response.headers.get("location")!;
  expect(path).toBe(`/sign-in?next=${encodeURIComponent(`/request/${REQUEST}`)}`);
  await expect((await get(path)).text()).resolves.toContain(`data-next="/request/${REQUEST}"`);
  for (const next of ["//elsewhere.example", "https://elsewhere.example", String.raw`/\elsewhere.example`, `/request/${REQUEST}/../../sign-out`, `/request/${REQUEST}\n`]) {
    // oxlint-disable-next-line no-await-in-loop -- one after another is enough
    await expect((await get(`/sign-in?next=${encodeURIComponent(next)}`)).text()).resolves.toContain('data-next="/"');
  }
});

it("signs out at the database too", async () => {
  const response = await press("/sign-out");
  expect(asked.map(({ name }) => name)).toEqual(["sign_out"]);
  expect(response.headers.get("set-cookie")).toMatch(/^__Host-support=; Max-Age=0/u);
});

const SINCE = { since: "2027-01-02T10:00" };
it.each<[string, Record<string, string> | [string, string][], string, (string | null)[]]>([
  ["link", { kind: "email", why: "a" }, "send_link", [REQUEST, "email", null, "a"]],
  ["link", { kind: "new", why: "a" }, "send_link", [REQUEST, "new", null, "a"]],
  ["link", { kind: "colleague", person: COMPANY, why: "a" }, "send_link", [REQUEST, "colleague", COMPANY, "a"]],
  ["proof/card", { why: "a" }, "record_proof", [REQUEST, "card", "a"]],
  ["proof/number", { why: "a" }, "record_proof", [REQUEST, "number", "a"]],
  ["lock", { why: "a" }, "lock", [REQUEST, "a"]],
  ["give-back", { why: "a" }, "give_back", [REQUEST, "a"]],
  ["drop", { why: "a" }, "drop_request", [REQUEST, "a"]],
  [`objection/${RUN}`, { why: "a" }, "clear_objection", [RUN, "a"]],
  [
    "correct", [["since", SINCE.since], ["taken", "u1"], ["taken", "u2"], ["second_step_lost", "yes"], ["why", "a"]], "correct",
    [REQUEST, "2027-01-02T15:00:00.000Z", '{"u1","u2"}', null, "true", "a"],
  ],
  ["correct", { ...SINCE, new_email: " new@example.com " }, "correct", [REQUEST, "2027-01-02T15:00:00.000Z", "{}", "new@example.com", "false", ""]],
  // Once the records are back, the day and the list stay as they are.
  ["correct", { new_email: "new@example.com", why: "a" }, "correct", [REQUEST, null, null, "new@example.com", "false", "a"]],
  ["asked", { answer: "fine", email: "a@example.com", why: "a" }, "record_answer", [REQUEST, "a@example.com", "fine", "a"]],
  ["asked", { email: "a@example.com", why: "a" }, "record_answer", [REQUEST, "a@example.com", null, "a"]],
])("asks the database for %s, and goes back to the request", async (step, form, name, values) => {
  answers.set("request", request());
  const response = await press(`/request/${REQUEST}/${step}`, form);
  expect([response.status, response.headers.get("location")]).toEqual([303, `/request/${REQUEST}`]);
  const { values: [session, ...rest] } = asked.find((one) => one.name === name)!;
  expect(session).toMatch(/^[\da-f]{64}$/u);
  expect(rest).toEqual(values);
  expect(started).toEqual([]);
});

it.each<[string, Record<string, string>, string, (string | null)[]]>([
  ["preview", { back_to: "2027-01-02T09:59", why: "a" }, "preview", [REQUEST, "2027-01-02T14:59:00.000Z", "a"]],
  ["approve", { counts: '{"contacts":{"gone":2}}', why: "a" }, "approve", [REQUEST, '{"contacts":{"gone":2}}', "a"]],
  ["old-values", { use: "yes", why: "a" }, "use_old_values", [REQUEST, "true", "a"]],
  ["old-values", { use: "no", why: "a" }, "use_old_values", [REQUEST, "false", "a"]],
  ["take-back", { why: "a" }, "take_back", [REQUEST, "a"]],
  ["erased", { who: " a@example.com \n\n(416) 555-0100", why: "a" }, "erased_by_owner", [REQUEST, '{"a@example.com","+14165550100"}', "a"]],
])("writes down %s first, and then starts the restore with nothing but its id", async (step, form, name, values) => {
  answers.set("request", request({ run: run({}) }));
  answers.set(name, name === "erased_by_owner" ? "{}" : RUN);
  expect((await press(`/request/${REQUEST}/${step}`, form)).status).toBe(303);
  expect(asked.find((one) => one.name === name)!.values.slice(1)).toEqual(values);
  expect(started).toEqual([{ stateMachineArn: env.RESTORE_MACHINE, input: JSON.stringify({ request_id: RUN }) }]);
});

it("says so when Amazon didn't start it, and starts nothing the database refused", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 500 });
  answers.set("request", request({ run: run({}) }));
  answers.set("take_back", RUN);
  amazonAnswers = 400;
  const response = await press(`/request/${REQUEST}/take-back`, { why: "a" });
  vi.useRealTimers();
  expect(response.status).toBe(422);
  await expect(response.text()).resolves.toContain("Amazon didn&#39;t start it");

  started = [];
  answers.set("approve", refusal("SU001", "Two proofs are needed"));
  const refused = await press(`/request/${REQUEST}/approve`, { why: "a" });
  expect([refused.status, started]).toEqual([422, []]);
  await expect(refused.text()).resolves.toContain('<p role="alert" class="bad">Two proofs are needed.</p>');

  answers.set("erased_by_owner", '{"a@example.com"}');
  const unknown = await (await press(`/request/${REQUEST}/erased`, { who: "a@example.com", why: "a" })).text();
  expect(unknown).toContain("The copy has no customer with a@example.com");
  expect(started).toEqual([]);
});

it("keeps what the database said to itself when something broke", async () => {
  answers.set("request", refusal("42703", "column secret_thing of Dana doesn't exist"));
  const response = await get(`/request/${REQUEST}`);
  expect(response.status).toBe(500);
  await expect(response.text()).resolves.not.toMatch(/secret_thing|42703/u);
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/secret_thing|Dana/u);
});

// Everything in these pages was written by somebody else, maybe by whoever broke in.
const BAD = `"><script>alert(1)</script>'`;
it("shows what people wrote as words, never as a part of the page", async () => {
  const member = { user_id: "u1", name: BAD, email: BAD, role: BAD };
  answers.set("waiting", [{ request_id: REQUEST, name: BAD, step: "stopped", locked: true, created_at: "2027-01-05T14:00:00Z" }]);
  answers.set("find", [{ company_id: COMPANY, name: BAD, owner_email: BAD, state: BAD, request_id: null, step: null }]);
  answers.set("company", {
    id: COMPANY, name: BAD, created_at: "2026-01-05T14:00:00Z", plan: BAD, subscription: BAD, locked_at: null, closed_at: null, erased_on: null,
    timezone: "America/Toronto", owner: "u1", backup_owner: null, numbers: [{ number: BAD, status: BAD }],
    team: [{ ...member, active: true, joined_at: "2026-01-05T14:00:00Z", second_step: false, email_changed_at: null }], requests: [],
  });
  answers.set("changes", [{ at: "2027-01-05T14:00:00Z", user_id: "u1", action: BAD, place: BAD, before: { role: BAD }, after: { role: BAD } }]);
  const line = { at: "2027-01-05T14:00:00Z", by: BAD, action: BAD, reason: BAD, details: {} };
  const dirty: Partial<SupportRequest> = { company_name: BAD, person: BAD, asked_from: BAD, new_email: BAD, old_email: BAD, return_address: BAD, team: [member], log: [line], not_reached: [BAD], from_before: [BAD] };
  const pages: Response[] = [
    await get("/"), await press("/find", { text: BAD }), await get(`/company/${COMPANY}`), await get(`/company/${COMPANY}/changes`),
    await get(`/company/${COMPANY}/ask`), await press(`/company/${COMPANY}/ask`, { person: BAD, from: BAD, new_email: BAD, since: BAD }),
  ];
  answers.set("workspace_name", BAD);
  answers.set("company", refusal("SU001", "Say why"));
  pages.push(await get(`/company/${COMPANY}`));
  const states: Partial<SupportRequest>[] = [
    { proofs: [], could_vouch: [{ ...member, second_step: true, no_email: false }] },
    { objections: [{ id: RUN, email: BAD, is_old: true, made_at: line.at, cleared_at: null, said: BAD, why_not_clear: null }] },
    { run: run({ problem: BAD }) },
    { run: run({ state: "reading", problem: BAD }) },
    { run: run({ counts: { contacts: { gone: 1, erased_then: 1 }, [BAD]: { gone: 1 } }, names: { [BAD]: BAD }, team: [{ user_id: "u1", name: BAD, role: BAD, active: true, owns: false }] }) },
    { run: run({ state: "applied", counts: { ways_in: { failed: BAD } } }) },
    { why_not_give_back: BAD }, { state: "given_back", given_back_at: line.at },
  ];
  for (const state of states) {
    answers.set("request", request({ ...dirty, ...state }));
    // oxlint-disable-next-line no-await-in-loop -- each answer is for one page
    pages.push(await press(`/request/${REQUEST}/link`, { kind: "colleague", who: BAD }));
  }
  const texts = await Promise.all(pages.map(async (one) => one.text()));
  for (const text of texts) {
    expect(text).toContain("script&gt;");
    expect(text).not.toContain("<script>");
  }
});

it.each<[string, Partial<SupportRequest>]>([
  ["One proof, and you can lock it", { proofs: [] }],
  ["Waiting for dana@example.com to press the link", { proofs: [], log: [{ at: "2027-01-05T14:00:00Z", by: "h", action: "link_sent", reason: "a", details: { kind: "email" } }] }],
  ["Lock the workspace", { locked_at: null }],
  ["One more proof, and the records can come back", { proofs: request().proofs.slice(1) }],
  ["One more proof, and the records can come back", { proofs: (["colleague", "number"] as const).map((kind) => ({ ...request().proofs[0], kind })) }],
  ["See what a restore brings back", {}],
  ["See what a restore brings back", { run: run({ state: "undone" }) }],
  ["Reading the copy from Jan 2, 2027, 9:59 AM", { run: run({ state: "reading", counts: null, working: true }) }],
  ["It stopped", { run: run({ state: "reading", counts: null, problem: "No copy of that minute" }) }],
  ["Comparing again", { run: run({ counts: null }) }],
  ["2 customers were erased for good since", { run: run({ counts: { contacts: { erased_then: 2 } } }) }],
  ["Restore this from Jan 2, 2027, 9:59 AM?", { run: run({ counts: { contacts: { erased_then: 2 } }, erasures_asked: true }) }],
  ["Restoring the records", { run: run({ approved_at: "2027-01-05T16:00:00Z", working: true }) }],
  ["The records are back", { run: run({ state: "applied" }) }],
  ["Taking the records back out", { run: run({ state: "applied", undo_asked_at: "2027-01-05T17:00:00Z" }) }],
  ["helper@example.com said no on Jan 5, 2027, 10:00 AM", { run: run({ state: "applied" }), objections: [{ id: RUN, email: "helper@example.com", is_old: false, made_at: "2027-01-05T15:00:00Z", cleared_at: null, said: null, why_not_clear: null }] }],
  ["Tell Dana Reyes", { state: "given_back", given_back_at: "2027-01-06T15:00:00Z" }],
])("has one next step: %s", async (title, state) => {
  answers.set("request", request(state));
  const text = await (await get(`/request/${REQUEST}`)).text();
  expect(text).toContain(`<h2>${title}</h2>`);
  expect(text.split('class="main"').length - 1).toBeLessThanOrEqual(1);
});

it("says on the start whose turn it is, for every step the database knows", async () => {
  const sql = readFileSync(join(MIGRATIONS, readdirSync(MIGRATIONS).find((file) => file.startsWith("20270102150000"))!), "utf8");
  const [body] = /create function support\.step\(.*?end \$\$;/su.exec(sql)!;
  const steps = [...new Set([...body.matchAll(/(?:return|then|else) '(\w+)'/gu)].map(([, step]) => step as Step))].concat("given_back", "dropped");
  expect(steps).toHaveLength(14);
  const list = async (step: Step) => {
    answers.set("waiting", [{ request_id: REQUEST, name: "Harbour Plumbing", step, locked: true, created_at: "2027-01-05T14:00:00Z" }]);
    const response = await get("/");
    expect(response.status).toBe(200);
    return /<h2>.*?<\/ul>/su.exec(await response.text())?.[0];
  };
  const signs: (string | undefined)[] = [];
  for (const step of steps) {
    // oxlint-disable-next-line no-await-in-loop -- each answer is for one page
    signs.push(await list(step));
  }
  expect(new Set(signs).size).toBe(steps.length);
  expect(signs).not.toContain(undefined);
});

it("finds a workspace together with the request that is open for it", async () => {
  const found = { company_id: COMPANY, name: "Harbour Plumbing", owner_email: "dana@example.com", state: "active", request_id: null, step: null };
  const textOf = async (more: object) => {
    answers.set("find", [{ ...found, ...more }]);
    const response = await press("/find", { text: "harbour" });
    return response.text();
  };
  await expect(textOf({})).resolves.toMatch(/href="\/company\/[^"]*">Harbour Plumbing<span>dana@example.com. Active/u);
  const taken = await textOf({ request_id: REQUEST, step: "lock" });
  expect(taken).toContain(`href="/request/${REQUEST}"`);
  expect(taken).toMatch(/Not locked.*Your turn: <strong>Lock it/su);
});

it("can be closed again once the records were taken back out", async () => {
  const textOf = async (state: "undone" | "applied") => {
    answers.set("request", request({ run: run({ state, approved_at: "2027-01-05T16:00:00Z" }) }));
    const response = await get(`/request/${REQUEST}`);
    return response.text();
  };
  await expect(textOf("undone")).resolves.toContain("It wasn’t their account, close this request");
  await expect(textOf("applied")).resolves.not.toContain("It wasn’t their account, close this request");
});

it("has words for every step in the log", async () => {
  const sql = readFileSync(join(MIGRATIONS, readdirSync(MIGRATIONS).find((file) => file.startsWith("20270102150000"))!), "utf8");
  const actions = [...sql.matchAll(/support\.note\([^;]*?\b(?:q|v_request|p_request|l)\.?\w*, '(\w+)'/gu)].map(([, action]) => action);
  expect(new Set(actions).size).toBeGreaterThan(10);
  // These aren't written as plainly there.
  for (const action of ["dropped", "unlocked", "objected", "code_tried", "files_back", "not_reached"]) {
    expect(sql).toContain(`'${action}'`);
    actions.push(action);
  }
  answers.set("request", request({ proofs: [], log: actions.map((action) => ({ at: "2027-01-05T14:00:00Z", by: "h", action, reason: null, details: { kind: "card" } })) }));
  const text = await (await get(`/request/${REQUEST}`)).text();
  const shown = [...text.split("What was done").at(-1)!.matchAll(/<li>([^<]*)/gu)].map(([, words]) => words);
  expect(shown).toHaveLength(actions.length);
  expect(shown.filter((words) => actions.includes(words))).toEqual([]);
});
