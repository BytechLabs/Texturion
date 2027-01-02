/**
 * GET /v1/conversations/:id/attachments — the attachments gallery (D21 /
 * APP-FEATURES-V2 §4.2 / TASKS.md T7.2): a two-arm union of the MMS
 * message_attachments (JOINed through messages for the conversation scope) and
 * the generic D19 attachments table (note + task, conversation_id
 * denormalized), tagged with a `source`, merged/sorted (created_at, id) DESC in
 * the API layer, cursor-paginated, each item freshly signed. Only global fetch
 * (JWKS + PostgREST + Storage) is stubbed.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { decodeCursor } from "../http/pagination";
import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from '../test/support';
import type { FetchRoute, TestAuth } from '../test/support';
import { conversationsRoutes } from "./conversations";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const CONV_ID = "aaaaaaaa-1111-4222-8333-444444444444";
/** The files on notes and tasks, without the ones whose note is in the Trash. */
const FILES_RPC = "/rest/v1/rpc/api_files";
const PERIOD_START = "2026-07-01T00:00:00+00:00";
// #121: the FIXED 200 GB per-period pool — see EGRESS_ALLOWANCE_BYTES (#16).
const EGRESS_ALLOWANCE = 200 * 1024 * 1024 * 1024;

let auth: TestAuth;
const app = buildTestApp(conversationsRoutes);

beforeAll(async () => {
  auth = await createTestAuth(env);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function memberStub(conversations: Record<string, unknown>[] = [{ id: CONV_ID }]): SupabaseStub {
  const sb = supabaseStub(env);
  sb.on(
    "POST",
    "/rest/v1/rpc/api_authorize_request",
    membershipResponder(MEMBER_ID, "member"),
  );
  // #106: no access rules → the member caller is unrestricted.
  sb.on("POST", "/rest/v1/rpc/member_number_levels", () => []);
  // The conversation existence gate (findConversation).
  sb.on("GET", "/rest/v1/conversations", () => conversations);
  // #16 egress-claim stubs every non-empty page needs (mirrors the
  // egressStubs helper in routes/attachments.test.ts).
  sb.on("GET", "/rest/v1/companies", () => [
    { plan: "starter", current_period_start: PERIOD_START },
  ]);
  // #121: no company_modules stub — the allowance is fixed, so the retired
  // storage-budget resolution is never read (it would fail loudly).
  sb.on("POST", "/rest/v1/rpc/claim_signed_url_egress_objects", (call) => {
    const p = call.body as { p_objects: { bytes: number }[] };
    const claimed = p.p_objects.reduce((sum, o) => sum + o.bytes, 0);
    return { allowed: true, used_bytes: claimed, claimed_bytes: claimed };
  });
  return sb;
}

/** Storage's batch sign endpoint: a token derived from each object path. */
function stubSigning(sb: SupabaseStub): void {
  sb.on("POST", /^\/storage\/v1\/object\/sign\/[^/]+$/, (call) => {
    const bucket = call.path.split("/").pop();
    const { paths } = call.body as { paths: string[] };
    return paths.map((path) => ({
      error: null,
      path,
      signedURL: `/object/sign/${bucket}/${path}?token=sig`,
    }));
  });
}

/** Every object signed, as `bucket/path`, across all the batch sign calls. */
function signedObjects(sb: SupabaseStub): string[] {
  return sb.find("POST", /^\/storage\/v1\/object\/sign\//).flatMap((call) => {
    const bucket = call.path.split("/").pop();
    return (call.body as { paths: string[] }).paths.map(
      (path) => `${bucket}/${path}`,
    );
  });
}

/**
 * Answers Supabase a beat late and remembers, for each path, what was still in
 * flight when it was first asked: two reads are one wave only if they overlap.
 */
function overlapProbe(route: FetchRoute) {
  const inFlight = new Map<string, number>();
  const seen = new Map<string, string[]>();
  const probed: FetchRoute = async (url, request) => {
    const answer = route(url, request);
    if (answer === undefined) return undefined;
    const path = url.pathname;
    if (!seen.has(path)) seen.set(path, [...inFlight.keys()]);
    inFlight.set(path, (inFlight.get(path) ?? 0) + 1);
    try {
      const response = await answer;
      await new Promise((resolve) => { setTimeout(resolve, 5); });
      return response;
    } finally {
      const left = (inFlight.get(path) ?? 1) - 1;
      if (left > 0) inFlight.set(path, left);
      else inFlight.delete(path);
    }
  };
  const together = (a: string, b: string) =>
    (seen.get(a) ?? []).includes(b) || (seen.get(b) ?? []).includes(a);
  return { route: probed, together };
}

describe("GET /v1/conversations/:id/attachments (gallery union)", () => {
  it("unions MMS (joined) + generic (note/task) arms, tags source, sorts DESC, signs each", async () => {
    const sb = memberStub();
    // MMS arm (message_attachments joined through messages).
    sb.on("GET", "/rest/v1/message_attachments", () => [
      {
        id: "10000000-0000-4000-8000-000000000001",
        storage_path: `mms-media/${COMPANY_ID}/msg-1/0`,
        content_type: "image/jpeg",
        size_bytes: 4096,
        created_at: "2026-07-02T09:00:00+00:00",
      },
    ]);
    // Generic arm (note + task).
    sb.on("POST", FILES_RPC, () => [
      {
        id: "20000000-0000-4000-8000-000000000002",
        owner_type: "task",
        storage_path: `${COMPANY_ID}/task/t1/uuid-quote.pdf`,
        file_name: "quote.pdf",
        content_type: "application/pdf",
        size_bytes: 8192,
        created_at: "2026-07-02T11:00:00+00:00", // newest → first
      },
      {
        id: "30000000-0000-4000-8000-000000000003",
        owner_type: "note",
        storage_path: `${COMPANY_ID}/note/n1/uuid-site.png`,
        file_name: "site.png",
        content_type: "image/png",
        size_bytes: 2048,
        created_at: "2026-07-02T10:00:00+00:00",
      },
    ]);
    stubSigning(sb);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/attachments`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    const body = await res.json<{
      data: {
        id: string;
        source: string;
        kind: string;
        url: string;
        content_type: string;
      }[];
      next_cursor: string | null;
    }>();

    // Sorted (created_at, id) DESC: task(11:00) → note(10:00) → mms(09:00).
    expect(body.data.map((item) => item.source)).toEqual([
      "task",
      "note",
      "mms",
    ]);
    // kind: image/* → 'image', else 'file'.
    expect(body.data.map((item) => item.kind)).toEqual([
      "file",
      "image",
      "image",
    ]);
    // Every item carries a freshly-signed URL (never a storage_path).
    for (const item of body.data) {
      expect(item.url).toContain("token=sig");
      expect(item).not.toHaveProperty("storage_path");
    }

    // MMS arm was JOINed through messages for the conversation scope (SPEC §6:
    // message_attachments has no conversation_id column).
    const [mmsCall] = sb.find("GET", "/rest/v1/message_attachments");
    expect(mmsCall.url.searchParams.get("company_id")).toBe(`eq.${COMPANY_ID}`);
    expect(mmsCall.url.searchParams.get("messages.conversation_id")).toBe(
      `in.(${CONV_ID})`,
    );
    expect(mmsCall.url.searchParams.get("select")).toContain("messages!inner");
    // A photo on a text in the Trash is left out until the text is restored.
    expect(mmsCall.url.searchParams.get("messages.deleted_at")).toBe("is.null");
    const [genericCall] = sb.find("POST", FILES_RPC);
    expect(genericCall.body).toMatchObject({
      p_company_id: COMPANY_ID,
      p_conversation_ids: [CONV_ID],
      p_task_ids: [],
    });

    // MMS bucket signs mms-media (prefix stripped); generic signs attachments.
    expect(signedObjects(sb)).toEqual(
      expect.arrayContaining([
        `mms-media/${COMPANY_ID}/msg-1/0`,
        `attachments/${COMPANY_ID}/task/t1/uuid-quote.pdf`,
        `attachments/${COMPANY_ID}/note/n1/uuid-site.png`,
      ]),
    );
    // One Storage call per bucket and disposition, not one per item: the PDF
    // downloads, the two images render inline.
    const signs = sb.find("POST", /^\/storage\/v1\/object\/sign\//);
    expect(signs).toHaveLength(3);
    expect(signs.map((call) => call.body)).toEqual(
      expect.arrayContaining([
        { expiresIn: 3600, paths: [`${COMPANY_ID}/msg-1/0`] },
        { expiresIn: 300, paths: [`${COMPANY_ID}/task/t1/uuid-quote.pdf`] },
        { expiresIn: 300, paths: [`${COMPANY_ID}/note/n1/uuid-site.png`] },
      ]),
    );
    // Each item says how long its URL lives, so a client can hold it that long.
    const items = body.data as unknown as {
      source: string;
      url: string;
      ttl_seconds: number;
      expires_at: string;
    }[];
    expect(items.map((item) => item.ttl_seconds)).toEqual([300, 300, 3600]);
    for (const item of items) {
      expect(Date.parse(item.expires_at) - Date.now()).toBeGreaterThan(
        (item.ttl_seconds - 60) * 1000,
      );
    }
    expect(items[0].url).toMatch(/[?&]download(=|$)/);
    expect(items[1].url).not.toMatch(/[?&]download(=|$)/);

    // #16/#261: the whole page's egress was claimed in ONE call, keyed per
    // object, and it landed BEFORE the first sign call. Per object is what
    // makes re-opening the gallery free — a per-bucket subtotal cannot tell a
    // new photo from the same one asked for again.
    const claims = sb.find("POST", "/rest/v1/rpc/claim_signed_url_egress_objects");
    expect(claims).toHaveLength(1);
    const claimBody = claims[0].body as {
      p_company_id: string;
      p_since: string;
      p_limit_bytes: number;
      p_objects: { key: string; bucket: string; bytes: number }[];
    };
    expect(claimBody.p_company_id).toBe(COMPANY_ID);
    expect(claimBody.p_since).toBe(PERIOD_START);
    expect(claimBody.p_limit_bytes).toBe(EGRESS_ALLOWANCE);
    expect(claimBody.p_objects).toEqual(
      expect.arrayContaining([
        {
          key: `mms-media/${COMPANY_ID}/msg-1/0`,
          bucket: "mms-media",
          bytes: 4096,
        },
      ]),
    );
    // The generic arm's two objects, claimed under their own keys.
    expect(
      claimBody.p_objects
        .filter((o) => o.bucket === "attachments")
        .reduce((sum, o) => sum + o.bytes, 0),
    ).toBe(10_240);
    const order = sb.calls.map((call) => call.path);
    expect(order.indexOf("/rest/v1/rpc/claim_signed_url_egress_objects")).toBeLessThan(
      order.findIndex((path) => path.startsWith("/storage/v1/object/sign/")),
    );
  });

  it("402s usage_cap_reached over the egress allowance — nothing is signed (#16)", async () => {
    const sb = supabaseStub(env);
    sb.on(
      "POST",
      "/rest/v1/rpc/api_authorize_request",
      membershipResponder(MEMBER_ID, "member"),
    );
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => []);
    sb.on("GET", "/rest/v1/conversations", () => [{ id: CONV_ID }]);
    sb.on("GET", "/rest/v1/message_attachments", () => [
      {
        id: "10000000-0000-4000-8000-000000000001",
        storage_path: `mms-media/${COMPANY_ID}/msg-1/0`,
        content_type: "image/jpeg",
        size_bytes: 4096,
        created_at: "2026-07-02T09:00:00+00:00",
      },
    ]);
    sb.on("POST", FILES_RPC, () => []);
    sb.on("GET", "/rest/v1/companies", () => [
      { plan: "starter", current_period_start: PERIOD_START },
    ]);
    sb.on("POST", "/rest/v1/rpc/claim_signed_url_egress_objects", () => ({
      allowed: false,
      used_bytes: EGRESS_ALLOWANCE,
      claimed_bytes: 0,
    }));
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/attachments`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(402);
    const body = await res.json<{ error: { code: string } }>();
    expect(body.error.code).toBe("usage_cap_reached");
    expect(sb.find("POST", /^\/storage\//)).toHaveLength(0);
  });

  it("signs nothing when the egress claim errors (fail closed, #16)", async () => {
    const sb = supabaseStub(env);
    sb.on(
      "POST",
      "/rest/v1/rpc/api_authorize_request",
      membershipResponder(MEMBER_ID, "member"),
    );
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => []);
    sb.on("GET", "/rest/v1/conversations", () => [{ id: CONV_ID }]);
    sb.on("GET", "/rest/v1/message_attachments", () => [
      {
        id: "10000000-0000-4000-8000-000000000001",
        storage_path: `mms-media/${COMPANY_ID}/msg-1/0`,
        content_type: "image/jpeg",
        size_bytes: 4096,
        created_at: "2026-07-02T09:00:00+00:00",
      },
    ]);
    sb.on("POST", FILES_RPC, () => []);
    sb.on("GET", "/rest/v1/companies", () => [
      { plan: "starter", current_period_start: PERIOD_START },
    ]);
    sb.on(
      "POST",
      "/rest/v1/rpc/claim_signed_url_egress_objects",
      () => Response.json({ message: "boom" }, { status: 500 }),
    );
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/attachments`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(500);
    expect(sb.find("POST", /^\/storage\//)).toHaveLength(0);
  });

  it("paginates: over the limit yields a next_cursor pointing at the last item", async () => {
    const sb = memberStub();
    // Three generic items, limit=2 → one extra → next_cursor from item #2.
    sb.on("GET", "/rest/v1/message_attachments", () => []);
    sb.on("POST", FILES_RPC, () => [
      {
        id: "20000000-0000-4000-8000-000000000002",
        owner_type: "task",
        storage_path: `${COMPANY_ID}/task/t/a`,
        file_name: "a",
        content_type: "image/png",
        size_bytes: 1,
        created_at: "2026-07-02T13:00:00+00:00",
      },
      {
        id: "30000000-0000-4000-8000-000000000003",
        owner_type: "note",
        storage_path: `${COMPANY_ID}/note/n/b`,
        file_name: "b",
        content_type: "image/png",
        size_bytes: 1,
        created_at: "2026-07-02T12:00:00+00:00",
      },
      {
        id: "40000000-0000-4000-8000-000000000004",
        owner_type: "note",
        storage_path: `${COMPANY_ID}/note/n/c`,
        file_name: "c",
        content_type: "image/png",
        size_bytes: 1,
        created_at: "2026-07-02T11:00:00+00:00",
      },
    ]);
    stubSigning(sb);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/attachments?limit=2`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    const body = await res.json<{
      data: { id: string }[];
      next_cursor: string | null;
    }>();
    expect(body.data).toHaveLength(2);
    expect(body.next_cursor).not.toBeNull();
    const cursor = decodeCursor(body.next_cursor!);
    expect(cursor.ts).toBe("2026-07-02T12:00:00+00:00");
    expect(cursor.id).toBe("30000000-0000-4000-8000-000000000003");
    // Both arms over-fetched limit+1 = 3.
    expect(sb.find("POST", FILES_RPC)[0].body).toMatchObject({ p_limit: 3 });

    // The next page starts after the last item, in both arms.
    await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/attachments?limit=2&cursor=${encodeURIComponent(body.next_cursor!)}`,
      { companyId: COMPANY_ID },
    );
    expect(sb.find("POST", FILES_RPC)[1].body).toMatchObject({
      p_before_ts: cursor.ts,
      p_before_id: cursor.id,
    });
  });

  it("404s a conversation outside the caller's company before any arm fetch", async () => {
    const sb = supabaseStub(env);
    sb.on(
      "POST",
      "/rest/v1/rpc/api_authorize_request",
      membershipResponder(MEMBER_ID, "member"),
    );
    sb.on("GET", "/rest/v1/conversations", () => []); // not in this company
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/attachments`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(404);
    expect(sb.find("GET", "/rest/v1/message_attachments")).toHaveLength(0);
    expect(sb.find("POST", FILES_RPC)).toHaveLength(0);
  });

  it("returns an empty page with no signing when the conversation has no attachments", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/message_attachments", () => []);
    sb.on("POST", FILES_RPC, () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/attachments`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ data: [], next_cursor: null });
    expect(sb.find("POST", /^\/storage\//)).toHaveLength(0);
  });

  it("reads both arms and the period anchor in one wave", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/message_attachments", () => []);
    sb.on("POST", FILES_RPC, () => [
      {
        id: "20000000-0000-4000-8000-000000000002",
        owner_type: "note",
        storage_path: `${COMPANY_ID}/note/n/a.png`,
        file_name: "a.png",
        content_type: "image/png",
        size_bytes: 1,
        created_at: "2026-07-02T13:00:00+00:00",
      },
    ]);
    stubSigning(sb);
    const probe = overlapProbe(sb.route);
    stubFetch(jwksRoute(auth), probe.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/attachments`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    expect(
      probe.together("/rest/v1/message_attachments", FILES_RPC),
    ).toBe(true);
    expect(probe.together(FILES_RPC, "/rest/v1/companies")).toBe(true);
    expect(sb.find("GET", "/rest/v1/companies")).toHaveLength(1);
  });

  it("signs a file two rows share once, and gives both rows its URL", async () => {
    // A re-sent file is stored once and pointed at by both rows.
    const sb = memberStub();
    sb.on("GET", "/rest/v1/message_attachments", () => []);
    sb.on("POST", FILES_RPC, () =>
      ["20000000-0000-4000-8000-000000000002", "30000000-0000-4000-8000-000000000003"].map(
        (id, index) => ({
          id,
          owner_type: "note",
          storage_path: `${COMPANY_ID}/note/n/same.png`,
          file_name: "same.png",
          content_type: "image/png",
          size_bytes: 1,
          created_at: `2026-07-02T1${index}:00:00+00:00`,
        }),
      ),
    );
    stubSigning(sb);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/attachments`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    const body = await res.json<{ data: { url: string }[] }>();
    expect(body.data).toHaveLength(2);
    expect(body.data[0].url).toBe(body.data[1].url);
    expect(signedObjects(sb)).toEqual([`attachments/${COMPANY_ID}/note/n/same.png`]);
  });

  /** Two photos on notes: `gone.png` has no object in Storage, `here.png` has. */
  async function openWithOneLost(sign: (paths: string[]) => unknown) {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/message_attachments", () => []);
    sb.on("POST", FILES_RPC, () =>
      ["gone.png", "here.png"].map((name, index) => ({
        id: `20000000-0000-4000-8000-00000000000${index}`,
        owner_type: "note",
        storage_path: `${COMPANY_ID}/note/n/${name}`,
        file_name: name,
        content_type: "image/png",
        size_bytes: 1,
        created_at: `2026-07-0${index + 1}T13:00:00+00:00`,
      })),
    );
    sb.on("POST", /^\/storage\/v1\/object\/sign\/[^/]+$/, (call) => sign((call.body as { paths: string[] }).paths));
    stubFetch(jwksRoute(auth), sb.route);
    return apiRequest(app, env, await auth.token(), `/v1/conversations/${CONV_ID}/attachments`, { companyId: COMPANY_ID });
  }

  it("shows the other photos when one object is lost", async () => {
    const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
    const res = await openWithOneLost((paths) =>
      paths.map((path) =>
        path.endsWith("gone.png")
          ? { error: "Either the object does not exist or you do not have access to it", path, signedURL: null }
          : { error: null, path, signedURL: `/object/sign/attachments/${path}?token=sig` },
      ),
    );
    expect(res.status).toBe(200);
    const body = await res.json<{ data: { file_name: string }[] }>();
    expect(body.data.map((file) => file.file_name)).toEqual(["here.png"]);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it("fails the page when Storage itself doesn't answer, so nobody thinks the photos are lost", async () => {
    const res = await openWithOneLost(() => new Response("{}", { status: 503 }));
    expect(res.status).toBe(500);
  });
});

/**
 * #240 — a gallery is a wall of thumbnails, and fetching a 25 MB original for
 * each one was the single worst egress shape in the product.
 */
describe("the gallery serves derivatives", () => {
  it("shows the whole photo when its preview is gone", async () => {
    const sb = memberStub();
    const whole = `${COMPANY_ID}/note/n1/uuid-roof.jpg`;
    const preview = `${COMPANY_ID}/note/n1/preview-uuid-roof.jpg`;
    sb.on("GET", "/rest/v1/message_attachments", () => []);
    sb.on("POST", FILES_RPC, () => [
      {
        id: "40000000-0000-4000-8000-000000000004",
        owner_type: "note",
        storage_path: whole,
        preview_path: preview,
        preview_bytes: 184_320,
        file_name: "roof.jpg",
        content_type: "image/jpeg",
        size_bytes: 20_971_520,
        created_at: "2026-07-02T11:00:00+00:00",
      },
    ]);
    sb.on("POST", /^\/storage\/v1\/object\/sign\/[^/]+$/, (call) =>
      (call.body as { paths: string[] }).paths.map((path) =>
        path === preview
          ? { error: "Object not found", path, signedURL: null }
          : { error: null, path, signedURL: `/object/sign/attachments/${path}?token=sig` },
      ),
    );
    stubFetch(jwksRoute(auth), sb.route);
    const res = await apiRequest(app, env, await auth.token(), `/v1/conversations/${CONV_ID}/attachments`, { companyId: COMPANY_ID });
    expect(res.status).toBe(200);
    const { data } = await res.json<{ data: { url: string; variant: string }[] }>();
    expect(data.map((file) => file.variant)).toEqual(["original"]);
    expect(data[0].url).toContain(whole);
  });

  it("signs the preview, charges for the preview, and keeps size_bytes honest", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/message_attachments", () => []);
    sb.on("POST", FILES_RPC, () => [
      {
        id: "40000000-0000-4000-8000-000000000004",
        owner_type: "note",
        storage_path: `${COMPANY_ID}/note/n1/uuid-roof.jpg`,
        preview_path: `${COMPANY_ID}/note/n1/preview-uuid-roof.jpg`,
        preview_bytes: 184_320,
        file_name: "roof.jpg",
        content_type: "image/jpeg",
        size_bytes: 20_971_520,
        created_at: "2026-07-02T11:00:00+00:00",
      },
    ]);
    stubSigning(sb);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/attachments`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    const body = await res.json<{
      data: { url: string; variant: string; size_bytes: number }[];
    }>();
    expect(body.data[0].variant).toBe("preview");
    expect(body.data[0].url).toContain("preview-uuid-roof.jpg");
    // `size_bytes` stays the ORIGINAL's. It is what a "20 MB" label means and
    // what a download will cost — a grid that reported 180 KB would be lying
    // about the file, not about the thumbnail.
    expect(body.data[0].size_bytes).toBe(20_971_520);

    // And the page claimed what it served, not what the row weighs.
    const [claim] = sb.find(
      "POST",
      "/rest/v1/rpc/claim_signed_url_egress_objects",
    );
    expect(claim.body).toMatchObject({
      p_objects: [
        {
          key: `attachments/${COMPANY_ID}/note/n1/preview-uuid-roof.jpg`,
          bytes: 184_320,
        },
      ],
    });
  });

  it("falls back to the original for a row with no preview", async () => {
    // Everything uploaded before this shipped, plus every PDF and document —
    // which never get one, because a file row is not a picture.
    const sb = memberStub();
    sb.on("GET", "/rest/v1/message_attachments", () => []);
    sb.on("POST", FILES_RPC, () => [
      {
        id: "50000000-0000-4000-8000-000000000005",
        owner_type: "task",
        storage_path: `${COMPANY_ID}/task/t1/uuid-quote.pdf`,
        file_name: "quote.pdf",
        content_type: "application/pdf",
        size_bytes: 8192,
        created_at: "2026-07-02T11:00:00+00:00",
      },
    ]);
    stubSigning(sb);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/attachments`,
      { companyId: COMPANY_ID },
    );
    const body = await res.json<{
      data: { url: string; variant: string }[];
    }>();
    expect(body.data[0].variant).toBe("original");
    expect(body.data[0].url).toContain("uuid-quote.pdf");
  });

  it("lists a video without fetching or charging for it, until somebody plays it", async () => {
    const sb = memberStub();
    sb.on("GET", "/rest/v1/message_attachments", () => []);
    const file = (id: string, name: string, content_type: string) => ({
      id,
      owner_type: "note",
      storage_path: `${COMPANY_ID}/note/n1/${name}`,
      file_name: name,
      content_type,
      size_bytes: 8192,
      created_at: "2026-07-02T11:00:00+00:00",
    });
    sb.on("POST", FILES_RPC, () => [
      file("50000000-0000-4000-8000-000000000006", "pump.mp4", "video/mp4"),
      {
        ...file("50000000-0000-4000-8000-000000000004", "leak.mp4", "video/mp4"),
        preview_path: `${COMPANY_ID}/note/n1/preview-leak.mp4`,
        preview_bytes: 90_000,
      },
      file("50000000-0000-4000-8000-000000000005", "quote.pdf", "application/pdf"),
    ]);
    stubSigning(sb);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/attachments`,
      { companyId: COMPANY_ID },
    );
    const { data } = await res.json<{ data: { file_name: string; url: string }[] }>();
    expect(data.map((item) => item.file_name)).toEqual(["pump.mp4", "quote.pdf", "leak.mp4"]);
    expect(data[0].url).toBe("");
    expect(data[1].url).toContain("quote.pdf");
    // Its picture is, like a photo's.
    expect(data[2].url).toContain("preview-leak.mp4");
    const [claim] = sb.find("POST", "/rest/v1/rpc/claim_signed_url_egress_objects");
    const { p_objects } = claim.body as { p_objects: { bytes: number }[] };
    expect(p_objects.map((object) => object.bytes)).toEqual([8192, 90_000]);
  });

  it("says `original` for MMS media, which has no derivative", async () => {
    // Every inbound item is ≤1 MB by carrier limit (D28): the original IS the
    // bounded preview, and a second object would save a fraction of a fraction.
    const sb = memberStub();
    sb.on("GET", "/rest/v1/message_attachments", () => [
      {
        id: "60000000-0000-4000-8000-000000000006",
        storage_path: `mms-media/${COMPANY_ID}/msg-1/0`,
        content_type: "image/jpeg",
        size_bytes: 900_000,
        created_at: "2026-07-02T09:00:00+00:00",
      },
    ]);
    sb.on("POST", FILES_RPC, () => []);
    stubSigning(sb);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/attachments`,
      { companyId: COMPANY_ID },
    );
    const body = await res.json<{ data: { variant: string }[] }>();
    expect(body.data[0].variant).toBe("original");
  });

  it("holds the customer's files from their tasks and other conversations too", async () => {
    const contactId = "dddddddd-1111-4222-8333-444444444444";
    const earlierId = "bbbbbbbb-1111-4222-8333-444444444444";
    const taskId = "cccccccc-1111-4222-8333-444444444444";
    const sb = memberStub([
      { id: CONV_ID, contact_id: contactId, phone_number_id: null },
      { id: earlierId, contact_id: contactId, phone_number_id: null },
    ]);
    sb.on("GET", "/rest/v1/tasks", () => [{ id: taskId }]);
    sb.on("GET", "/rest/v1/message_attachments", () => []);
    sb.on("POST", FILES_RPC, () => []);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/conversations/${CONV_ID}/attachments`,
      { companyId: COMPANY_ID },
    );
    expect(res.status).toBe(200);
    expect(sb.find("GET", "/rest/v1/tasks")[0].url.searchParams.get("contact_id")).toBe(`eq.${contactId}`);
    expect(sb.find("POST", FILES_RPC)[0].body).toMatchObject({
      p_conversation_ids: [CONV_ID, earlierId],
      p_task_ids: [taskId],
    });
  });
});
