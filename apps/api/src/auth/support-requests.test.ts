/** The emails and phone lines the support portal asks for (D337). */
import { afterEach, expect, it, vi } from "vitest";

import { EMAIL_URL, sentEmail } from "../test/email-support";
import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";
import { releaseTelnyxCredentials } from "./revoke-sessions";
import { doSupportWork } from "./support-requests";

vi.mock("./revoke-sessions", () => ({ releaseTelnyxCredentials: vi.fn() }));

const env = completeEnv();
const ABOUT = {
  request_id: "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d", company_name: "Harbour Plumbing", timezone: "America/Toronto",
  person: "Dana Reyes", asked_from: "dana.new@example.com", return_address: "dana@example.com", free_at: null,
};
const mail = (id: number, template: string, more: object = {}) => ({ ...ABOUT, id, kind: "email", template, token: null, ...more });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function run(work: object[], refuses?: string) {
  const sb = supabaseStub(env);
  const sent: Awaited<ReturnType<typeof sentEmail>>[] = [];
  sb.on("POST", "/rest/v1/rpc/api_support_work", () => work);
  sb.on("POST", "/rest/v1/rpc/api_support_work_done", () => null);
  stubFetch(async (url, request) => {
    if (url.href !== EMAIL_URL) return undefined;
    const email = await sentEmail(request);
    if (email.to[0] === refuses) return new Response("no", { status: 400 });
    sent.push(email);
    return Response.json({ MessageId: "m" });
  }, sb.route);
  await doSupportWork(env);
  return { sent, done: sb.find("POST", "/rest/v1/rpc/api_support_work_done").map(({ body }) => body) };
}

it("tells every address in its own language, with a link of its own", async () => {
  const { sent, done } = await run([
    mail(1, "asked", { to: "dana@example.com", locale: "en", token: "first" }),
    mail(2, "asked", { to: "camille@example.com", locale: "fr-CA", token: "second" }),
  ]);
  expect(sent.map(({ to, subject }) => [to[0], subject])).toEqual([
    ["dana@example.com", "Somebody asked us to give back Harbour Plumbing"],
    ["camille@example.com", "Quelqu’un nous demande de rendre Harbour Plumbing"],
  ]);
  expect(sent[0].text).toContain(`Stop it: ${env.APP_ORIGIN}/recovery/first`);
  expect(sent[1].html).toContain(`${env.APP_ORIGIN}/recovery/second`);
  expect(done).toEqual([{ p_id: 1, p_reached: true }, { p_id: 2, p_reached: true }]);
});

it("writes to ourselves when somebody asks, objects or gets a workspace back", async () => {
  const { sent } = await run([
    mail(1, "alert_asked", { token: "a" }), mail(2, "alert_objected"), mail(9, "alert_answered", { token: "c" }), mail(3, "alert_given_back", { token: "b" }),
  ]);
  expect(new Set(sent.map(({ to }) => to[0]))).toEqual(new Set(["support@loonext.com"]));
  expect(sent[1].text).toContain("Look at it: https://ops.loonext.com/request/");
  expect(sent[2].text).toContain("Stop giving it back: ");
  expect(sent[3].text).toContain("with dana@example.com now");
});

it.each(["en", "fr-CA"])("has words for every email in %s, with nothing missing", async (locale) => {
  const templates = ["asked", "email", "colleague", "given_back", "given_back_told", "dropped", "objection_cleared", "no_written_down"];
  const { sent } = await run(templates.map((template, id) => mail(id, template, { to: `p${id}@example.com`, locale, token: "t" })));
  expect(sent).toHaveLength(templates.length);
  for (const { subject, text } of sent) {
    expect(subject).toMatch(/Harbour Plumbing|Dana Reyes/);
    expect(text).not.toMatch(/undefined|null|\[object/);
  }
});

it("doesn't say who wrote to us when the address may be the one of whoever got in", async () => {
  const { sent } = await run(["en", "fr-CA"].map((locale, id) => mail(id, "asked", { to: "new@example.com", locale, token: "t", asked_from: null, person: null })));
  for (const { text } of sent) expect(text).not.toMatch(/example\.com|null/);
});

it("has no button when the address can't stop it", async () => {
  const { sent } = await run(["en", "fr-CA"].map((locale, id) => mail(id, "given_back_told", { to: "old@example.com", locale, token: null })));
  for (const { text } of sent) expect(text).not.toMatch(/recovery|null|button|bouton/);
});

it("says that an email can't arrive when that address is blocked", async () => {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_support_work", () => [mail(1, "asked", { to: "gone@example.com", token: "t" })]);
  sb.on("POST", "/rest/v1/rpc/api_support_work_done", () => null);
  sb.on("GET", "/rest/v1/email_suppressions", () => [{ email: "gone@example.com" }]);
  stubFetch(sb.route);
  await doSupportWork(env);
  expect(sb.find("POST", "/rest/v1/rpc/api_support_work_done").map(({ body }) => body)).toEqual([{ p_id: 1, p_reached: false }]);
});

it("keeps a name somebody typed from becoming a link of its own", async () => {
  const { sent } = await run([mail(1, "asked", { to: "dana@example.com", token: "t", person: "see https://elsewhere.example now" })]);
  expect(sent[0].text).not.toContain("https://elsewhere.example");
});

it("leaves an email that didn't go out for the next try, and does the rest", async () => {
  const { done } = await run([
    mail(1, "asked", { to: "refused@example.com", token: "t" }), mail(2, "dropped", { to: "dana@example.com" }),
  ], "refused@example.com");
  expect(done).toEqual([{ p_id: 2, p_reached: true }]);
});

it("ends the phone lines of a locked workspace", async () => {
  const { done } = await run([{ ...ABOUT, id: 7, kind: "lines", ids: ["c1", "c2"] }]);
  expect(releaseTelnyxCredentials).toHaveBeenCalledWith(env, ["c1", "c2"], expect.any(String));
  expect(done).toEqual([{ p_id: 7, p_reached: true }]);
});

/** One minute's work on the files, and what the database is told. */
async function files(round: number, asked: string[], there: string[] = []) {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_support_work", () => [{ ...ABOUT, id: 9, kind: "files" }]);
  sb.on("POST", "/rest/v1/rpc/api_support_files", () => ({ round, company_id: "co", files: asked }));
  sb.on("POST", "/rest/v1/rpc/api_support_files_seen", () => null);
  stubFetch(sb.route);
  const sendBatch = vi.fn(async (_messages: unknown[]) => {});
  const head = vi.fn(async (key: string) => there.includes(key) ? { key, size: 7, httpMetadata: { contentType: "image/png" } } : null);
  await doSupportWork({ ...env, FILES: { head }, FILES_BACK: { sendBatch } } as unknown as typeof env);
  expect(sb.find("POST", "/rest/v1/rpc/api_support_work_done")).toEqual([]);
  return { sendBatch, head, told: sb.find("POST", "/rest/v1/rpc/api_support_files_seen").map(({ body }) => body) };
}

it("asks the keeper for the files of a restore, fifty in a message", async () => {
  const asked = Array.from({ length: 51 }, (_, index) => `attachments/co/${index}`);
  const { sendBatch, head, told } = await files(0, asked);
  expect(sendBatch).toHaveBeenCalledExactlyOnceWith([
    { body: { company: "co", files: asked.slice(0, 50) } }, { body: { company: "co", files: ["attachments/co/50"] } },
  ]);
  expect(head).not.toHaveBeenCalled();
  expect(told).toEqual([{ p_work: 9, p_seen: [], p_after: "attachments/co/50" }]);
});

it("looks later which of them arrived, and says when there are no more", async () => {
  const { sendBatch, told } = await files(1, ["attachments/co/a", "attachments/co/b"], ["attachments/co/b"]);
  expect(sendBatch).not.toHaveBeenCalled();
  expect(told).toEqual([{ p_work: 9, p_seen: [{ file: "attachments/co/b", size: 7, type: "image/png" }], p_after: "attachments/co/b" }]);
  expect((await files(0, [])).told).toEqual([{ p_work: 9, p_seen: [], p_after: null }]);
});
