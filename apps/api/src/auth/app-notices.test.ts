/**
 * The emails about an app that was let in. Who is told was written down by the
 * press itself. Held here: each is sent in its reader's words, what did not go
 * stays written down, and nothing the database says that this server does not
 * understand is sent to anybody.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { SAMPLE_BOT, SAMPLE_PERSON_APP } from "../../../../packages/shared/src/registered-apps-sample";
import { EMAIL_URL, sendKey, sentEmail } from "../test/email-support";
import { supabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";
import { APP_CONNECTIONS_PATH, sendAppNotices, sendAppNoticesOf } from "./account-notices";

vi.mock("../../../../packages/shared/data/registered-apps.json", async () => {
  const sample = await import("../../../../packages/shared/src/registered-apps-sample");
  return { default: [structuredClone(sample.SAMPLE_PERSON_APP), structuredClone(sample.SAMPLE_BOT)] };
});

const CLAIM = "/rest/v1/rpc/app_notices_claim";
const TOLD = "/rest/v1/rpc/app_notices_told";
const GIVE_UP = "/rest/v1/rpc/app_notices_give_up";
const ONCE = "/rest/v1/rpc/api_claim_email_send";
const CONNECTION_ID = "dddddddd-1111-4222-8333-444444444444";
const ids = ["eeeeeeee-1111-4222-8333-444444444441", "eeeeeeee-1111-4222-8333-444444444442", "eeeeeeee-1111-4222-8333-444444444443"];

type Row = Record<string, unknown>;
/** One email as the database hands it over: to the person who let their own app in, unless it says otherwise. */
const row = (over: Row = {}): Row => ({
  id: ids[0],
  email: "pressed@crew.test",
  locale: null,
  workspace: "Brightside  Plumbing",
  registered_app: SAMPLE_PERSON_APP.id,
  for_person: true,
  pressed: true,
  member: "pressed@crew.test",
  ...over,
});
const toTheOwner = (over: Row = {}) => row({ id: ids[1], email: "owner@crew.test", pressed: false, ...over });
const ofABot = (over: Row = {}) => row({ id: ids[2], email: "admin@crew.test", registered_app: SAMPLE_BOT.id, for_person: false, pressed: false, ...over });

interface Sent {
  to: string[];
  subject: string;
  text: string;
}

interface Setup {
  /** What the database says when asked which went. Left out, it is how many were named. */
  told?: (named: string[]) => unknown;
  /** What the database says of an email's key: null is "send it", an id is "that went", "" is "being sent". */
  once?: (key: string) => unknown;
  /** An address the email service refuses. */
  failsFor?: string;
  /** What the database says when asked to give old ones up. Left out, none was old. */
  gaveUp?: () => unknown;
}

function setup(claimed: unknown, options: Setup = {}) {
  const env = completeEnv();
  const sb = supabaseStub(env);
  sb.on("POST", CLAIM, () => claimed);
  sb.on("POST", TOLD, (req) => {
    const named = (req.body as { p_ids: string[] }).p_ids;
    return options.told ? options.told(named) : named.length;
  });
  sb.on("POST", GIVE_UP, () => (options.gaveUp ? options.gaveUp() : 0));
  sb.on("POST", ONCE, (req) => options.once?.((req.body as { p_key: string }).p_key) ?? null);
  sb.on("POST", "/rest/v1/rpc/api_finish_email_send", () => null);
  const sent: Sent[] = [];
  stubFetch(async (url, request) => {
    if (url.href !== EMAIL_URL) return undefined;
    const email = await sentEmail(request);
    // Refused, not busy: a busy service is tried again by itself, long after this test.
    if (email.to.includes(options.failsFor ?? "")) return Response.json({ message: "sample failure" }, { status: 400 });
    sent.push(email);
    return Response.json({ MessageId: "email_1" });
  }, sb.route);
  const told = () => sb.find("POST", TOLD).map((call) => call.body);
  return { env, sb, sent, told };
}

const fails = () => Response.json({ code: "57014", message: "sample failure", details: null, hint: null }, { status: 400 });

/** What was reported as gone wrong with one email, so that somebody hears of it. */
const reports = (as = "app-connected-notice:") => {
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  return () => said.mock.calls.filter(([what]) => what === as).length;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("what is asked for", () => {
  it("is what is due, a batch of fifty, when the task runs", async () => {
    const { env, sb, sent, told } = setup([]);
    await sendAppNotices(env);
    expect(sb.find("POST", CLAIM).map((call) => call.body)).toEqual([{ p_limit: 50, p_connection_id: null }]);
    // Nothing written down: nobody is written to, and nothing is said to have gone.
    expect(sent).toEqual([]);
    expect(told()).toEqual([]);
  });

  it("is one connection's when the server that answered its press asks, which gives none up", async () => {
    const { env, sb } = setup([]);
    await sendAppNoticesOf(env, CONNECTION_ID);
    expect(sb.find("POST", CLAIM).map((call) => call.body)).toEqual([{ p_limit: 50, p_connection_id: CONNECTION_ID }]);
    expect(sb.find("POST", GIVE_UP)).toEqual([]);
  });
});

describe("what each email says", () => {
  it("tells the person who let their own app in, the others on the team, and everybody about a bot, each in their own words", async () => {
    const { env, sent, told } = setup([row(), toTheOwner(), ofABot()]);
    await sendAppNotices(env);
    expect(sent.map((one) => [one.to.join(","), one.subject])).toEqual([
      ["pressed@crew.test", "Sample Assistant is now connected to your Loonext account"],
      ["owner@crew.test", "Sample Assistant is now connected to an account in Brightside Plumbing"],
      ["admin@crew.test", "Sample Connector is now connected to Brightside Plumbing"],
    ]);
    const [theirs, owners, bots] = sent.map((one) => one.text);
    expect(theirs).toContain("You just let Sample Assistant see what you see in Brightside Plumbing.");
    expect(theirs).toContain("If this was not you, disconnect it, change your password");
    expect(owners).toContain("pressed@crew.test just let Sample Assistant see what they see in Brightside Plumbing.");
    expect(bots).toContain("Sample Connector was just connected to Brightside Plumbing.");
    expect(bots).toContain("If you were not expecting this, disconnect it.");
    // The address and nothing after it: a page that is not built is linked to by nothing.
    for (const text of [theirs, owners, bots]) expect(text.split(/\s+/)).toContain(`${env.APP_ORIGIN}${APP_CONNECTIONS_PATH}`);
    expect(told()).toEqual([{ p_ids: ids }]);
  });

  it("tells the person who let a bot in the same as everybody else", async () => {
    const { env, sent } = setup([ofABot({ pressed: true })]);
    await sendAppNotices(env);
    expect(sent.map((one) => one.subject)).toEqual(["Sample Connector is now connected to Brightside Plumbing"]);
  });

  it("says it in French to somebody who reads French, and in English to a language we do not write", async () => {
    const french = { locale: "fr-CA" };
    const { env, sent } = setup([row(french), toTheOwner(french), toTheOwner({ ...french, member: null }), ofABot(french), row({ locale: "de" })]);
    await sendAppNotices(env);
    expect(sent.map((one) => one.subject)).toEqual([
      "Sample Assistant est maintenant connecté à votre compte Loonext",
      "Sample Assistant est maintenant connecté à un compte de Brightside Plumbing",
      "Sample Assistant est maintenant connecté à un compte de Brightside Plumbing",
      "Sample Connector est maintenant connecté à Brightside Plumbing",
      "Sample Assistant is now connected to your Loonext account",
    ]);
    const texts = sent.slice(0, 4).map((one) => one.text);
    expect(texts[0]).toContain("Vous venez de permettre à Sample Assistant de voir ce que vous voyez dans Brightside Plumbing.");
    expect(texts[1]).toContain("pressed@crew.test vient de permettre à Sample Assistant de voir ce que cette personne voit dans Brightside Plumbing.");
    expect(texts[2]).toContain("Un membre de votre équipe vient de permettre à Sample Assistant");
    expect(texts[3]).toContain("Sample Connector vient d’être connecté à Brightside Plumbing.");
    expect(texts.join("\n")).not.toContain("just");
  });

  it("does not name a member whose address is gone", async () => {
    const { env, sent } = setup([toTheOwner({ member: null })]);
    await sendAppNotices(env);
    expect(sent[0].text).toContain("Somebody on your team just let Sample Assistant see what they see in Brightside Plumbing.");
  });

  it("names an app that has left our list by the id it had there", async () => {
    const { env, sent } = setup([ofABot({ registered_app: "sample_gone" })]);
    await sendAppNotices(env);
    expect(sent[0].subject).toBe("sample_gone is now connected to Brightside Plumbing");
  });
});

describe("what went and what did not", () => {
  it("sends each once whoever tries it again: its key is the row's own and the address's", async () => {
    const { env, sb } = setup([row(), toTheOwner()]);
    await sendAppNotices(env);
    expect(sb.find("POST", ONCE).map((call) => call.body)).toEqual([
      { p_key: sendKey(`app-connected:${ids[0]}`, "pressed@crew.test") },
      { p_key: sendKey(`app-connected:${ids[1]}`, "owner@crew.test") },
    ]);
  });

  it("leaves an email that was refused written down, and still sends the ones after it", async () => {
    const reported = reports();
    const { env, sent, told } = setup([row(), toTheOwner(), ofABot()], { failsFor: "owner@crew.test" });
    await sendAppNotices(env);
    expect(reported()).toBe(1);
    expect(sent.map((one) => one.to.join(","))).toEqual(["pressed@crew.test", "admin@crew.test"]);
    expect(told()).toEqual([{ p_ids: [ids[0], ids[2]] }]);
  });

  it("says nothing went when none did", async () => {
    const { env, sent, told } = setup([row()], { failsFor: "pressed@crew.test" });
    await sendAppNotices(env);
    expect(sent).toEqual([]);
    expect(told()).toEqual([]);
  });

  it("takes an email that went on an earlier try off, without sending it again", async () => {
    const reported = reports();
    const { env, sent, told } = setup([row(), toTheOwner()], {
      once: (key) => (key === sendKey(`app-connected:${ids[0]}`, "pressed@crew.test") ? "email_earlier" : null),
    });
    await sendAppNotices(env);
    expect(reported()).toBe(0);
    expect(sent.map((one) => one.to.join(","))).toEqual(["owner@crew.test"]);
    expect(told()).toEqual([{ p_ids: [ids[0], ids[1]] }]);
  });

  it("leaves an email that another try is still sending", async () => {
    const reported = reports();
    const { env, sent, told } = setup([row()], { once: () => "" });
    await sendAppNotices(env);
    expect(reported()).toBe(1);
    expect(sent).toEqual([]);
    expect(told()).toEqual([]);
  });
});

describe("what this server does not understand", () => {
  it("fails when the emails cannot be asked for", async () => {
    const { env, sent } = setup(fails());
    await expect(sendAppNotices(env)).rejects.toThrow("app notices claim failed");
    expect(sent).toEqual([]);
  });

  it.each([
    ["one row that is no list", row()],
    ["nothing", null],
  ])("sends nothing when the database hands over %s", async (_what, claimed) => {
    const { env, sent, told } = setup(claimed);
    await expect(sendAppNotices(env)).rejects.toThrow("app_notices_claim answered no list of rows");
    expect(sent).toEqual([]);
    expect(told()).toEqual([]);
  });

  it.each([
    ["a field more", row({ sample: 1 })],
    ["no address", row({ email: "" })],
    ["an address that is missing", row({ email: undefined })],
    ["an id that is none", row({ id: "sample" })],
    ["nothing on whose app it is", row({ for_person: null })],
    ["a word for who pressed", row({ pressed: "true" })],
    ["no app", row({ registered_app: "" })],
    ["no workspace", row({ workspace: null })],
    ["a member that is no text", row({ member: 7 })],
    ["no fields", "sample"],
  ])("sends a row with %s to nobody, still sends the others, and then fails", async (_what, strange) => {
    const { env, sent, told } = setup([strange, toTheOwner()]);
    await expect(sendAppNotices(env)).rejects.toThrow("app_notices_claim answered 1 rows this server does not understand");
    expect(sent.map((one) => one.to.join(","))).toEqual(["owner@crew.test"]);
    expect(told()).toEqual([{ p_ids: [ids[1]] }]);
  });

  it("says how many rows it did not understand", async () => {
    const { env, sent, told } = setup([row({ email: "" }), row({ id: 7 })]);
    await expect(sendAppNotices(env)).rejects.toThrow("app_notices_claim answered 2 rows this server does not understand");
    expect(sent).toEqual([]);
    expect(told()).toEqual([]);
  });

  it("fails when it cannot say which went", async () => {
    const { env } = setup([row()], { told: fails });
    await expect(sendAppNotices(env)).rejects.toThrow("app notices told failed");
  });

  it.each([0, 3, null, "2"])("fails when %j are said to be taken off and two went", async (answer) => {
    const { env } = setup([row(), toTheOwner()], { told: () => answer });
    await expect(sendAppNotices(env)).rejects.toThrow("app_notices_told answered a number this server does not understand");
  });
});

describe("what is given up", () => {
  it("is asked for by the task before it asks what is due, and nothing is said when none was old", async () => {
    const reported = reports("app-connected-notice-given-up:");
    const { env, sb } = setup([]);
    await sendAppNotices(env);
    expect(sb.calls.map((call) => call.path).filter((path) => path === GIVE_UP || path === CLAIM)).toEqual([GIVE_UP, CLAIM]);
    expect(reported()).toBe(0);
  });

  it("is reported when it is one email", async () => {
    const reported = reports("app-connected-notice-given-up:");
    const { env } = setup([], { gaveUp: () => 1 });
    await sendAppNotices(env);
    expect(reported()).toBe(1);
  });

  it("is reported to us with how many, and what is due is still sent", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const { env, sent } = setup([row()], { gaveUp: () => 3 });
    await sendAppNotices(env);
    expect(said.mock.calls.filter(([what]) => what === "app-connected-notice-given-up:").map(([, why]) => String(why))).toEqual([
      expect.stringContaining("3 emails about a connected app could not be sent for three days and were given up"),
    ]);
    expect(sent).toHaveLength(1);
  });

  it.each([
    ["the database cannot be asked", fails, "app notices give up failed"],
    ["it answers nothing", () => null, "app_notices_give_up answered a number this server does not understand"],
    ["it answers a word", () => "3", "app_notices_give_up answered a number this server does not understand"],
    ["it answers less than none", () => -1, "app_notices_give_up answered a number this server does not understand"],
    ["it answers a part of one", () => 1.5, "app_notices_give_up answered a number this server does not understand"],
  ])("still sends what is due when %s, and then fails", async (_what, gaveUp, why) => {
    const reported = reports("app-connected-notice-given-up:");
    const { env, sent, told } = setup([row()], { gaveUp });
    await expect(sendAppNotices(env)).rejects.toThrow(why);
    expect(sent).toHaveLength(1);
    expect(told()).toEqual([{ p_ids: [ids[0]] }]);
    expect(reported()).toBe(0);
  });
});
