import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from "../test/routes-harness";
import type { SupabaseStub } from "../test/routes-harness";
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from "../test/support";
import type { FetchRoute, TestAuth } from "../test/support";
import { customerDocumentPageRoutes, customerDocumentRoutes } from "./customer-document";

const env = completeEnv();
const app = buildTestApp(customerDocumentRoutes).route("/", customerDocumentPageRoutes);
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const CONTACT_ID = "dddddddd-1111-4222-8333-444444444444";
const SAM = "5a5a5a5a-1111-4222-8333-444444444444";
const PATH = `/v1/contacts/${CONTACT_ID}/document`;

const PHOTO = {
  content_type: "image/jpeg",
  size_bytes: 5,
  storage_path: "mms-media/a/roof.jpg",
  quarantined_at: null,
};

function message(overrides: Record<string, unknown>) {
  return {
    direction: "inbound",
    body: "The roof is leaking",
    status: "received",
    automated: false,
    sent_by_user_id: null,
    created_at: "2026-12-02T14:05:00Z",
    message_attachments: [],
    ...overrides,
  };
}

function call(overrides: Record<string, unknown>) {
  return {
    direction: "inbound",
    outcome: "missed",
    answered_by_user_id: null,
    voicemail_transcript: null,
    voicemail_deleted_at: null,
    started_at: "2026-12-02T15:00:00Z",
    ...overrides,
  };
}

let auth: TestAuth;
let sb: SupabaseStub;
let role: string;
let member: Record<string, unknown> | null;
let contact: Record<string, unknown> | null;
let messages: Record<string, unknown>[];
let calls: Record<string, unknown>[];
let hasDownloadsLeft: boolean;

const storage: FetchRoute = (url) => {
  if (url.pathname === "/storage/v1/object/mms-media/a/roof.jpg") return new Response("photo");
  return url.pathname.startsWith("/storage/v1/")
    ? Response.json({ message: "Object not found" }, { status: 404 })
    : undefined;
};

beforeAll(async () => {
  auth = await createTestAuth(env);
});

beforeEach(() => {
  role = "owner";
  member = { role: "owner" };
  contact = { id: CONTACT_ID, name: "Maria Alvarez", phone_e164: "+15065550111" };
  messages = [];
  calls = [];
  hasDownloadsLeft = true;
  sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", (request) => membershipResponder(MEMBER_ID, role)(request));
  sb.on("GET", "/rest/v1/contacts", () => (contact ? [contact] : []));
  sb.on("GET", "/rest/v1/company_members", () => (member ? [member] : []));
  sb.on("GET", "/rest/v1/companies", () => [
    { name: "Harbour Painting", timezone: "America/Halifax", plan: "starter", current_period_start: null, owner_user_id: MEMBER_ID },
  ]);
  sb.on("GET", "/rest/v1/profiles", () => [{ user_id: SAM, display_name: "Sam Rivera" }]);
  sb.on("GET", "/rest/v1/messages", () => messages);
  sb.on("GET", "/rest/v1/calls", () => calls);
  sb.on("POST", "/rest/v1/audit_log", () => []);
  sb.on("POST", "/rest/v1/rpc/claim_signed_url_egress_objects", () =>
    ({ allowed: hasDownloadsLeft, used_bytes: 0, claimed_bytes: 0 }));
  stubFetch(jwksRoute(auth), storage, sb.route);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function ask(body: Record<string, unknown> = {}): Promise<Response> {
  return apiRequest(app, env, await auth.token(), PATH, { method: "POST", companyId: COMPANY_ID, body });
}

async function link(body: Record<string, unknown> = {}): Promise<string> {
  const { url } = await (await ask(body)).json<{ url: string }>();
  return url.replace(env.API_ORIGIN, "");
}

async function open(body: Record<string, unknown> = {}): Promise<Response> {
  return app.request(await link(body), {}, env);
}

/** The document's words, one line per row, without its tags. */
async function lines(response: Response): Promise<string[]> {
  const html = (await response.text()).replace(/^[\s\S]*<body>/, "");
  return html
    .replaceAll("</td><td", "</td> | <td")
    .replaceAll(/<[^>]+>/g, "")
    .split("\n")
    .filter((line) => line.trim() !== "");
}

describe("POST /v1/contacts/:id/document", () => {
  it("records whose history was taken", async () => {
    const response = await ask({ from: "2026-12-01", to: "2026-12-31" });

    expect(response.status).toBe(200);
    expect(JSON.stringify(sb.find("POST", "/rest/v1/audit_log")[0].body)).toContain(
      `"after":{"scope":"conversation_history","contact_id":"${CONTACT_ID}","from":"2026-12-01","to":"2026-12-31"}`,
    );
  });

  it("refuses a member, who may read customers but not take them out", async () => {
    role = "member";
    expect((await ask()).status).toBe(403);
  });

  it("refuses dates in the wrong order and a customer who isn't there", async () => {
    expect((await ask({ from: "2026-12-31", to: "2026-12-01" })).status).toBe(422);
    contact = null;
    expect((await ask()).status).toBe(404);
    expect(sb.find("POST", "/rest/v1/audit_log")).toHaveLength(0);
  });
});

describe("GET /customer-document/:id", () => {
  it("puts texts and calls in order, with who, when and what", async () => {
    messages = [
      message({}),
      message({ direction: "outbound", body: "On my way", sent_by_user_id: SAM, created_at: "2026-12-02T14:30:00Z" }),
      message({ direction: "outbound", body: "We're closed", automated: true, sent_by_user_id: SAM, created_at: "2026-12-03T23:10:00Z" }),
      message({ direction: "outbound", body: "Hello?", status: "failed", created_at: "2026-12-03T23:20:00Z" }),
    ];
    calls = [
      call({ outcome: "answered", answered_by_user_id: SAM }),
      call({ outcome: "voicemail", voicemail_transcript: "Please call back", started_at: "2026-12-02T16:00:00Z" }),
      call({ direction: "outbound", started_at: "2026-12-02T17:00:00Z" }),
    ];

    await expect(lines(await open())).resolves.toEqual([
      "Texts and calls with Maria Alvarez",
      "(506) 555-0111",
      "Harbour Painting",
      "December 2, 2026 to December 3, 2026. Times are Atlantic Time.",
      "Wednesday, December 2, 2026",
      "10:05 AM | Maria Alvarez | The roof is leaking",
      "10:30 AM | Sam Rivera, Harbour Painting | On my way",
      "11:00 AM | Maria Alvarez | Called. Sam Rivera answered.",
      "12:00 PM | Maria Alvarez | Left a voicemail: Please call back",
      "1:00 PM | Harbour Painting | Called. No answer.",
      "Thursday, December 3, 2026",
      "7:10 PM | Harbour Painting (automatic) | We&#39;re closed",
      "7:20 PM | Harbour Painting | Hello? Not delivered",
      expect.stringMatching(/^Exported from Loonext on /),
    ]);
  });

  it("asks only for what passed between them, so the crew's notes stay private", async () => {
    await open({ from: "2026-12-01", to: "2026-12-31" });

    const asked = sb.find("GET", "/rest/v1/messages")[0].url.searchParams;
    expect(asked.get("direction")).toBe("in.(inbound,outbound)");
    expect(asked.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    expect(asked.get("conversations.contact_id")).toBe(`eq.${CONTACT_ID}`);
    // Midnight to midnight in the business's time zone, and the last day is included.
    expect(asked.getAll("created_at")).toEqual(["gte.2026-12-01T04:00:00.000Z", "lt.2027-01-01T04:00:00.000Z"]);
  });

  it("holds the photos themselves, and names a file it cannot show", async () => {
    messages = [message({
      body: null,
      message_attachments: [
        PHOTO,
        { ...PHOTO, storage_path: "mms-media/a/gone.jpg" },
        { ...PHOTO, content_type: "video/mp4" },
        { ...PHOTO, quarantined_at: "2026-12-02T15:00:00Z" },
      ],
    })];

    const response = await open();

    await expect(response.text()).resolves.toContain(
      `<img alt="Photo" src="data:image/jpeg;base64,${btoa("photo")}"> [Photo that could not be loaded] [Video] [Photo]`,
    );
    expect(response.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
  });

  it("still sends the words when the workspace has no downloads left", async () => {
    messages = [message({ message_attachments: [PHOTO] })];
    hasDownloadsLeft = false;

    const text = (await lines(await open())).join("\n");

    expect(text).toContain("The photos are left out");
    expect(text).toContain("The roof is leaking [Photo]");
  });

  it("escapes what strangers wrote", async () => {
    messages = [message({ body: "<script>alert(1)</script>" })];
    await expect((await open()).text()).resolves.toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("opens in the browser, or saves as a file named after the customer", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-24T16:00:00Z"), toFake: ["Date"] });
    expect((await open()).headers.get("Content-Disposition")).toMatch(/^inline; /);
    expect((await open({ save: true })).headers.get("Content-Disposition")).toContain(
      'attachment; filename="Maria Alvarez 2026-12-24.html"',
    );
  });

  it("is written in the reader's language, and says when there is nothing", async () => {
    await expect(lines(await open({ lang: "fr-CA" }))).resolves.toEqual(
      expect.arrayContaining(["Textos et appels avec Maria Alvarez", "Aucun texto ni appel à ces dates."]),
    );
  });

  it("ignores anything added after the signature", async () => {
    await app.request(`${await link()}&from=2026-12-20`, {}, env);
    expect(sb.find("GET", "/rest/v1/messages")[0].url.searchParams.getAll("created_at")).toEqual([]);
  });

  it("ends with the link, a change to it, the person's access, or the customer", async () => {
    const good = await link();
    const isOpen = async (path: string) => (await app.request(path, {}, env)).status === 200;

    await expect(isOpen(good.replace(CONTACT_ID, SAM))).resolves.toBe(false);
    await expect(isOpen(good.replace("lang=en", "lang=en&from=2020-01-01"))).resolves.toBe(false);
    await expect(isOpen(good.replace(/&signature=.*/, ""))).resolves.toBe(false);
    member = { role: "member" };
    await expect(isOpen(good)).resolves.toBe(false);
    member = null;
    await expect(isOpen(good)).resolves.toBe(false);
    member = { role: "owner" };
    contact = null;
    await expect(isOpen(good)).resolves.toBe(false);
    contact = { name: null, phone_e164: "+15065550111" };
    await expect(isOpen(good)).resolves.toBe(true);
    vi.useFakeTimers({ now: Date.now() + 2 * 60 * 60 * 1000, toFake: ["Date"] });
    await expect(isOpen(good)).resolves.toBe(false);
  });
});
