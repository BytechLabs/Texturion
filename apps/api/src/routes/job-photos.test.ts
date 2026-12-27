/**
 * #294 — the job photo page a customer opens with no account.
 *
 * This is the first consumer of D75's public-link primitive, and the person on the
 * other end of it is not our user. So most of what is asserted here is what the page
 * must NOT contain: the exclusions are the feature.
 */
import { beforeAll, describe, expect, it } from "vitest";

import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from '../test/routes-harness';
import type { SupabaseStub } from '../test/routes-harness';
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from '../test/support';
import type { TestAuth } from '../test/support';
import { Hono } from "hono";

import { NOTE_ONLY_MESSAGE } from '../auth/number-access';
import type { NumberAccessLevel } from '../auth/number-access';
import type { AppEnv } from "../context";
import { jobPhotoShareRoutes, PHOTO_LINK_EGRESS_BYTES, publicJobPhotoRoutes } from "./job-photos";

const env = completeEnv();
const COMPANY_ID = "5c5c5c5c-0000-4000-8000-00000000005c";
const MEMBER_ID = "6d6d6d6d-0000-4000-8000-00000000006d";
const TASK_ID = "7e7e7e7e-0000-4000-8000-00000000007e";
const NOTE_ID = "8f8f8f8f-0000-4000-8000-00000000008f";
const CONVERSATION_ID = "9a9a9a9a-0000-4000-8000-00000000009a";
const NUMBER_ID = "abababab-0000-4000-8000-0000000000ab";
const TOKEN = "a".repeat(43);

let auth: TestAuth;
const app = buildTestApp(jobPhotoShareRoutes);

/**
 * The public app mounted the way production mounts it: at the ROOT, with no auth
 * middleware anywhere near it.
 *
 * Not `buildTestApp`, which puts everything under /v1 behind `jwtAuth` — a public
 * route tested through that would be testing a route no customer can reach.
 */
const publicApp = new Hono<AppEnv>();
publicApp.route("/", publicJobPhotoRoutes);

beforeAll(async () => {
  auth = await createTestAuth(env);
});

/**
 * The crew side. `line` is the caller's level on the number of the conversation
 * the job hangs off; without it the job is a standalone task with no line.
 */
function crew(options: { role?: string; line?: NumberAccessLevel } = {}): SupabaseStub {
  const sb = supabaseStub(env);
  sb.on(
    "POST",
    "/rest/v1/rpc/api_authorize_request",
    membershipResponder(MEMBER_ID, options.role ?? "admin"),
  );
  const { line } = options;
  if (line === undefined) {
    sb.on("GET", "/rest/v1/tasks", () => [{ id: TASK_ID, conversation_id: null }]);
  } else {
    sb.on("GET", "/rest/v1/tasks", () => [
      { id: TASK_ID, conversation_id: CONVERSATION_ID },
    ]);
    sb.on("POST", "/rest/v1/rpc/member_number_levels", () => [
      { phone_number_id: NUMBER_ID, level: line },
    ]);
    sb.on("GET", "/rest/v1/conversations", () => [{ phone_number_id: NUMBER_ID }]);
  }
  sb.on("POST", "/rest/v1/rpc/api_revoke_public_links_for_subject", () => 0);
  sb.on("POST", "/rest/v1/rpc/api_mint_public_link", () => "link-1");
  sb.on("POST", "/rest/v1/audit_log", () => []);
  return sb;
}

/**
 * The public side. `resolved` is what the link primitive says about the token;
 * everything else is what the page would then be built from.
 */
function visitor(options: {
  resolved?: Record<string, unknown>;
  taskTrashed?: boolean;
  conversationTrashed?: boolean;
  customerLocale?: string;
  notes?: Record<string, unknown>[];
  comments?: Record<string, unknown>[];
  files?: Record<string, unknown>[];
  /** #581/9: bytes already spent this period, to drive the download cap. */
  egressUsedBytes?: number;
  /** Bytes this link has already handed out. */
  linkUsedBytes?: number;
  /** Paths with no object in Storage. */
  gone?: string[];
} = {}): SupabaseStub {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_resolve_public_link", () =>
    options.resolved ?? {
      ok: true,
      outcome: "ok",
      link_id: "link-1",
      company_id: COMPANY_ID,
      subject_type: "task_photos",
      subject_id: TASK_ID,
    },
  );
  // One row serves both readers of this table: the page's business name, and the
  // billing period the download claim resolves the allowance window from.
  sb.on("GET", "/rest/v1/companies", () => [
    {
      name: "Acme Plumbing",
      plan: "starter",
      current_period_start: "2026-08-01T00:00:00Z",
    },
  ]);
  sb.on("GET", "/rest/v1/tasks", (call) => {
    const query = call.url.searchParams;
    return options.taskTrashed && query.get("deleted_at") === "is.null" ? [] : [{
      id: TASK_ID,
      contact: options.customerLocale ? { locale: options.customerLocale } : null,
      conversations: options.conversationTrashed
        ? { deleted_at: "2026-08-09T00:00:00Z", purged_at: null, contact: null }
        : null,
    }];
  });
  sb.on("GET", "/rest/v1/task_comments", () => options.comments ?? []);
  sb.on("GET", "/rest/v1/messages", () =>
    options.notes ?? [
      { id: NOTE_ID, work_phase: "after", created_at: "2026-08-08T15:00:00Z" },
    ],
  );
  // #581/9: the query now asks for `quarantined_at=is.null`, so the stub answers the
  // way PostgREST would rather than handing back every row regardless. A stub that
  // ignored the filter would report the page as safe whether or not it applied it.
  sb.on("GET", "/rest/v1/attachments", (call) => {
    const rows = options.files ?? [
      {
        id: "att-1",
        owner_id: NOTE_ID,
        content_type: "image/jpeg",
        storage_path: "c/note/att-1.jpg",
        size_bytes: 25_000_000,
        preview_path: null,
        preview_bytes: null,
        quarantined_at: null,
        created_at: "2026-08-08T15:00:05Z",
      },
    ];
    return call.url.searchParams.get("quarantined_at") === "is.null"
      ? rows.filter((row) => !row.quarantined_at)
      : rows;
  });
  // #581/9: the page claims its download egress like every other mint path.
  sb.on("POST", "/rest/v1/rpc/claim_public_link_egress", (call) => {
    const body = call.body as {
      p_objects: { bytes: number }[];
      p_limit_bytes: number;
      p_link_limit_bytes: number;
    };
    const claimed = body.p_objects.reduce((sum, object) => sum + object.bytes, 0);
    const used = options.egressUsedBytes ?? 0;
    const linkUsed = options.linkUsedBytes ?? 0;
    return {
      allowed: used + claimed <= body.p_limit_bytes && linkUsed + claimed <= body.p_link_limit_bytes,
    };
  });
  sb.on(
    "POST",
    /\/storage\/v1\/object\/sign\//,
    (call) => (call.body as { paths: string[] }).paths.map((path) =>
      options.gone?.includes(path)
        ? { error: "Object not found", path, signedURL: null }
        : { error: null, path, signedURL: `/object/sign/attachments/${path}?token=zzz` }),
  );
  return sb;
}

describe("minting a link (#294)", () => {
  it("gives back a url and an expiry, and records that it went out", async () => {
    const sb = crew();
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/tasks/${TASK_ID}/photos/share`,
      { method: "POST", companyId: COMPANY_ID },
    );

    expect(res.status).toBe(200);
    const body = await res.json<{ url: string; expires_at: string }>();
    expect(body.url).toContain("/photos/");
    expect(new Date(body.expires_at).getTime()).toBeGreaterThan(Date.now());

    // The token is minted for ONE object and ONE purpose (D75).
    const mint = sb.find("POST", "/rest/v1/rpc/api_mint_public_link")[0].body as Record<
      string,
      unknown
    >;
    expect(mint).toMatchObject({
      p_purpose: "photo_set",
      p_subject_type: "task_photos",
      p_subject_id: TASK_ID,
    });
    // An expiry is never null. A link nobody remembers is the failure D75 exists
    // to prevent, and it cannot be represented.
    expect(Boolean(mint.p_expires_at)).toBe(true);
    // #294: the moment a record of the inside of somebody's home became reachable
    // without a login.
    expect(
      (sb.find("POST", "/rest/v1/audit_log")[0].body as { action: string }).action,
    ).toBe("job_photos.shared");
  });

  it("leaves an earlier link working, since the customer may hold it", async () => {
    const sb = crew();
    stubFetch(jwksRoute(auth), sb.route);

    await apiRequest(app, env, await auth.token(), `/v1/tasks/${TASK_ID}/photos/share`, {
      method: "POST",
      companyId: COMPANY_ID,
    });

    expect(
      sb.find("POST", "/rest/v1/rpc/api_revoke_public_links_for_subject"),
    ).toHaveLength(0);
  });

  it("refuses a job that is not this workspace's, before minting anything", async () => {
    // A token must never outlive the thing it points at, so the check comes first.
    const sb = crew();
    sb.on("GET", "/rest/v1/tasks", () => []);
    const fresh = supabaseStub(env);
    fresh.on(
      "POST",
      "/rest/v1/rpc/api_authorize_request",
      membershipResponder(MEMBER_ID, "admin"),
    );
    fresh.on("GET", "/rest/v1/tasks", () => []);
    fresh.on("POST", "/rest/v1/rpc/api_mint_public_link", () => "link-1");
    stubFetch(jwksRoute(auth), fresh.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/tasks/${TASK_ID}/photos/share`,
      { method: "POST", companyId: COMPANY_ID },
    );

    expect(res.status).toBe(404);
    expect(fresh.find("POST", "/rest/v1/rpc/api_mint_public_link")).toHaveLength(0);
  });
});

describe("withdrawing a link (#571 / #545)", () => {
  it("refuses a job that is not this workspace's, and revokes nothing", async () => {
    // The gap this closes: the DELETE took a task id from the path and revoked
    // that task's live links with no ownership check anywhere — the POST above
    // has one, and this had no counterpart. The reachable actor was somebody the
    // route's gate turns away in the AFFECTED workspace, such as a `read_only`
    // observer, acting from a workspace they own, because the app shows them
    // task ids and workspaces are self-serve.
    const sb = supabaseStub(env);
    sb.on(
      "POST",
      "/rest/v1/rpc/api_authorize_request",
      membershipResponder(MEMBER_ID, "admin"),
    );
    sb.on("GET", "/rest/v1/tasks", () => []);
    sb.on("POST", "/rest/v1/rpc/api_revoke_public_links_for_subject", () => 2);
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/tasks/${TASK_ID}/photos/share`,
      { method: "DELETE", companyId: COMPANY_ID },
    );

    // 404, not `{revoked: 0}`. A 200 saying nothing happened is indistinguishable
    // from a link that had already expired, and it would confirm the id exists.
    expect(res.status).toBe(404);
    expect(
      sb.find("POST", "/rest/v1/rpc/api_revoke_public_links_for_subject"),
    ).toHaveLength(0);
  });

  it("passes the workspace to the revoke, so the scope is enforced in the RPC too", async () => {
    // Belt and braces, deliberately. The handler check above makes the ANSWER
    // honest; the company id on the RPC call is what makes the scope
    // unbypassable by a future caller who forgets the lookup.
    // No second `sb.on` for the revoke RPC: this stub is FIRST-match-wins and
    // `crew()` already answers it with 0, so a re-registration here would simply
    // never run. The count is not what this test is about — the argument is.
    const sb = crew();
    stubFetch(jwksRoute(auth), sb.route);

    const res = await apiRequest(
      app,
      env,
      await auth.token(),
      `/v1/tasks/${TASK_ID}/photos/share`,
      { method: "DELETE", companyId: COMPANY_ID },
    );

    expect(res.status).toBe(200);
    const [call] = sb.find("POST", "/rest/v1/rpc/api_revoke_public_links_for_subject");
    expect(call.body).toMatchObject({
      p_company_id: COMPANY_ID,
      p_subject_type: "task_photos",
      p_subject_id: TASK_ID,
    });
  });
});

describe("who may share a job's photos (#294)", () => {
  // Sending the customer a link is sending them something, so it takes what
  // texting them takes: `conversations.send` and text access to the job's line.
  async function share(sb: SupabaseStub, method: "POST" | "DELETE"): Promise<Response> {
    stubFetch(jwksRoute(auth), sb.route);
    return apiRequest(app, env, await auth.token(), `/v1/tasks/${TASK_ID}/photos/share`, {
      method,
      companyId: COMPANY_ID,
    });
  }

  function linksTouched(sb: SupabaseStub): number {
    return (
      sb.find("POST", "/rest/v1/rpc/api_mint_public_link").length +
      sb.find("POST", "/rest/v1/rpc/api_revoke_public_links_for_subject").length
    );
  }

  const linkMethods = ["POST", "DELETE"] as const;

  it.each(linkMethods)(
    "%s: a member who can text on the job's line may",
    async (method) => {
      // The tech standing in front of the customer is the one who shares.
      const sb = crew({ role: "member", line: "text" });

      const res = await share(sb, method);

      expect(res.status).toBe(200);
      expect(sb.find("POST", "/rest/v1/rpc/member_number_levels")).toHaveLength(1);
    },
  );

  it.each(linkMethods)(
    "%s: a read-only observer may not",
    async (method) => {
      const sb = crew({ role: "read_only" });

      const res = await share(sb, method);

      expect(res.status).toBe(403);
      expect(linksTouched(sb)).toBe(0);
    },
  );

  it.each(linkMethods)(
    "%s: a bookkeeper may not",
    async (method) => {
      const sb = crew({ role: "bookkeeper" });

      const res = await share(sb, method);

      expect(res.status).toBe(403);
      expect(linksTouched(sb)).toBe(0);
    },
  );

  it.each(linkMethods)(
    "%s: a member held to notes on the job's line may not",
    async (method) => {
      const sb = crew({ role: "member", line: "note" });

      const res = await share(sb, method);

      expect(res.status).toBe(403);
      const body = await res.json<{ error: { message: string } }>();
      expect(body.error.message).toBe(NOTE_ONLY_MESSAGE);
      expect(linksTouched(sb)).toBe(0);
    },
  );

  it.each(linkMethods)(
    "%s: a member denied the job's line is told there is no such job",
    async (method) => {
      // The same answer as a wrong id, so a hidden line cannot be found by probing.
      const sb = crew({ role: "member", line: "none" });

      const res = await share(sb, method);

      expect(res.status).toBe(404);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "not_found", message: "No such task." },
      });
      expect(linksTouched(sb)).toBe(0);
    },
  );

  it("a member sharing a job with no conversation is not asked about a line", async () => {
    const sb = crew({ role: "member" });

    const res = await share(sb, "POST");

    expect(res.status).toBe(200);
    expect(sb.find("POST", "/rest/v1/rpc/member_number_levels")).toHaveLength(0);
    expect(sb.find("POST", "/rest/v1/rpc/api_mint_public_link")).toHaveLength(1);
  });
});

describe("what the customer's page contains (#294)", () => {
  it("shows the photos on a task nobody texted about, which are on its comments", async () => {
    const sb = visitor({
      notes: [],
      comments: [{ id: NOTE_ID, work_phase: "before", created_at: "2026-08-08T09:00:00Z" }],
    });
    stubFetch(sb.route);

    const res = await publicApp.request(`/photos/${TOKEN}`, {}, env);

    const body = await res.json<{ photos: { work_phase: string | null }[] }>();
    expect(body.photos.map((photo) => photo.work_phase)).toEqual(["before"]);
    const files = sb.find("GET", "/rest/v1/attachments")[0].url.searchParams;
    expect(files.get("owner_type")).toBe("in.(note,task_comment)");
  });

  it.each(["taskTrashed", "conversationTrashed"] as const)("does not read or sign photos: %s", async (trashed) => {
    const sb = visitor({ [trashed]: true });
    stubFetch(sb.route);

    const res = await publicApp.request(`/photos/${TOKEN}`, {}, env);

    expect(res.status).toBe(404);
    expect(sb.find("GET", "/rest/v1/messages")).toHaveLength(0);
    expect(sb.find("POST", /\/storage\/v1\/object\/sign\//)).toHaveLength(0);
  });

  it("serves the photos under the business's name", async () => {
    // The page appears under the BUSINESS's name, not ours. For many homeowners it
    // is the only thing they will ever see of this product.
    const sb = visitor({ customerLocale: "fr-CA" });
    stubFetch(sb.route);

    const res = await publicApp.request(`/photos/${TOKEN}`, {}, env);

    expect(res.status).toBe(200);
    const body = await res.json<{
      business_name: string;
      locale: string;
      photos: { work_phase: string | null; url: string }[];
    }>();
    expect(body.business_name).toBe("Acme Plumbing");
    expect(body.locale).toBe("fr-CA");
    expect(body.photos).toHaveLength(1);
    expect(body.photos[0].work_phase).toBe("after");
    expect(body.photos[0].url).toContain("token=");
  });

  it("#581/9: never a file the scanner pulled", async () => {
    // A quarantined file stops being downloadable for the CREW at the mint (#317),
    // and this page mints too — it was simply never told. Of everywhere to hand
    // somebody a file we have decided is dangerous, a link texted to a member of the
    // public is the worst: they have no relationship with us to explain it after.
    const sb = visitor({
      files: [
        {
          id: "att-clean",
          owner_id: NOTE_ID,
          content_type: "image/jpeg",
          storage_path: "c/note/clean.jpg",
          size_bytes: 900_000,
          preview_path: null,
          preview_bytes: null,
          quarantined_at: null,
          created_at: "2026-08-08T15:00:05Z",
        },
        {
          id: "att-bad",
          owner_id: NOTE_ID,
          content_type: "image/jpeg",
          storage_path: "c/note/bad.jpg",
          size_bytes: 900_000,
          preview_path: null,
          preview_bytes: null,
          quarantined_at: "2026-08-08T16:00:00Z",
          created_at: "2026-08-08T15:00:06Z",
        },
      ],
    });
    stubFetch(sb.route);

    const res = await publicApp.request(`/photos/${TOKEN}`, {}, env);

    expect(res.status).toBe(200);
    const body = await res.json<{ photos: { id: string }[] }>();
    expect(body.photos.map((photo) => photo.id)).toEqual(["att-clean"]);
  });

  it("#581/9: serves the small copy, and charges for the small copy", async () => {
    /**
     * A note carries up to 25 MB an image — that is the whole premise of #294, that
     * the photos worth keeping are the ones too big to text. This page is opened on a
     * phone, over mobile data. It was serving the originals, so a homeowner
     * downloaded the full set to look at their kitchen, and the same bytes came out
     * of the business's download allowance every time the link was opened.
     */
    const sb = visitor({
      files: [
        {
          id: "att-big",
          owner_id: NOTE_ID,
          content_type: "image/jpeg",
          storage_path: "c/note/original.jpg",
          size_bytes: 25_000_000,
          preview_path: "c/note/preview.jpg",
          preview_bytes: 180_000,
          quarantined_at: null,
          created_at: "2026-08-08T15:00:05Z",
        },
      ],
    });
    stubFetch(sb.route);

    const res = await publicApp.request(`/photos/${TOKEN}`, {}, env);
    expect(res.status).toBe(200);

    // Signed the preview, not the original.
    const signs = sb.find("POST", /\/storage\/v1\/object\/sign\//);
    expect(signs).toHaveLength(1);
    expect(signs[0].body).toMatchObject({ paths: ["c/note/preview.jpg"] });

    // And claimed what actually leaves. Charging 25 MB for a 180 KB file would spend
    // an allowance on bytes nobody downloaded.
    const claim = sb.find("POST", "/rest/v1/rpc/claim_public_link_egress")[0]
      .body as { p_objects: { bytes: number }[] };
    expect(claim.p_objects.map((object) => object.bytes)).toEqual([180_000]);
  });

  it.each([
    ["shows the whole photo when its small copy is gone", 0, ["c/note/att-1.jpg"]],
    ["leaves that photo out once the link has no downloads left for it", PHOTO_LINK_EGRESS_BYTES - 200_000, []],
  ])("%s", async (_, linkUsedBytes, shown) => {
    const sb = visitor({
      linkUsedBytes,
      gone: ["c/note/preview.jpg"],
      files: [
        {
          id: "att-1",
          owner_id: NOTE_ID,
          content_type: "image/jpeg",
          storage_path: "c/note/att-1.jpg",
          size_bytes: 25_000_000,
          preview_path: "c/note/preview.jpg",
          preview_bytes: 180_000,
          quarantined_at: null,
          created_at: "2026-08-08T15:00:05Z",
        },
      ],
    });
    stubFetch(sb.route);

    const res = await publicApp.request(`/photos/${TOKEN}`, {}, env);

    expect(res.status).toBe(200);
    const { photos } = await res.json<{ photos: { url: string }[] }>();
    expect(photos).toHaveLength(shown.length);
    for (const [index, path] of shown.entries()) expect(photos[index].url).toContain(path);
  });

  it("#581/9: over the download cap it says exactly what a bad token says", async () => {
    /**
     * THE EGRESS DECISION. The bytes have to be metered — a public token is the least
     * protected thing we hand out, so an unmetered page is the free side door round
     * the cap that every authenticated mint path is careful not to be.
     *
     * But the refusal must not reach the homeowner as a refusal. Its copy names the
     * business's plan allowance and says it is used up, which is the business's
     * private billing state read by a customer — and a second, distinguishable answer
     * is the oracle D75 forbids. "This link is real and that company is over its cap"
     * is not a thing a stranger with a guessed token may learn.
     */
    const sb = visitor({ egressUsedBytes: 200 * 1024 * 1024 * 1024 });
    stubFetch(sb.route);

    const res = await publicApp.request(`/photos/${TOKEN}`, {}, env);

    expect(res.status).toBe(404);
    const body = await res.json<{ error: { code: string; message: string } }>();
    expect(body.error.code).toBe("not_found");
    // Not one word about a plan, an allowance, or a period.
    for (const leak of ["plan", "allowance", "billing", "GB", "period"]) {
      expect(body.error.message, leak).not.toContain(leak);
    }
    // And nothing was signed on the way to saying it.
    expect(sb.find("POST", /\/storage\/v1\/object\/sign\//)).toHaveLength(0);
  });

  it("stops a link that has used its own downloads, and signs nothing", async () => {
    const sb = visitor({ linkUsedBytes: PHOTO_LINK_EGRESS_BYTES });
    stubFetch(sb.route);

    const res = await publicApp.request(`/photos/${TOKEN}`, {}, env);

    expect(res.status).toBe(404);
    expect((await res.json<{ error: { code: string } }>()).error.code).toBe("not_found");
    expect(sb.find("POST", "/rest/v1/rpc/claim_public_link_egress")[0].body).toMatchObject({
      p_link_id: "link-1",
      p_company_id: COMPANY_ID,
    });
    expect(sb.find("POST", /\/storage\/v1\/object\/sign\//)).toHaveLength(0);
  });

  it("#581/9: a very long job is bounded, and the page is told", async () => {
    // There was no limit at all: every note read, every image signed, one round trip
    // each in a sequential loop. Truncating silently would be worse than the bound —
    // somebody looking at "everything we did" has to know when it is not everything.
    const files = Array.from({ length: 205 }, (_, index) => ({
      id: `att-${String(index).padStart(3, "0")}`,
      owner_id: NOTE_ID,
      content_type: "image/jpeg",
      storage_path: `c/note/${index}.jpg`,
      size_bytes: 500_000,
      preview_path: `c/note/${index}-preview.jpg`,
      preview_bytes: 100_000,
      quarantined_at: null,
      created_at: `2026-08-08T15:00:00Z`,
    }));
    const sb = visitor({ files });
    stubFetch(sb.route);

    const res = await publicApp.request(`/photos/${TOKEN}`, {}, env);

    expect(res.status).toBe(200);
    const body = await res.json<{
      photos: unknown[];
      truncated: boolean;
    }>();
    expect(body.photos).toHaveLength(200);
    expect(body.truncated).toBe(true);

    /**
     * And the BOUND IS ON THE QUERY, which is the half that matters and the half a
     * count of the response cannot see. Trimming the array afterwards still means
     * every row of a thousand-photo job was read into a Worker and every note that
     * carried one was fetched first. Asserted on the request because that is where
     * the property lives.
     */
    const attachments = sb.find("GET", "/rest/v1/attachments")[0].url.searchParams;
    const limit = Number(attachments.get("limit"));
    expect(limit, "the attachment read is unbounded").toBeGreaterThan(0);
    expect(limit).toBeLessThanOrEqual(201);

    const notes = sb.find("GET", "/rest/v1/messages")[0].url.searchParams;
    const noteLimit = Number(notes.get("limit"));
    expect(noteLimit, "the note read is unbounded").toBeGreaterThan(0);
    expect(noteLimit).toBeLessThanOrEqual(500);
  });

  it("#581/9: an ordinary job is not marked truncated", async () => {
    const sb = visitor();
    stubFetch(sb.route);

    const res = await publicApp.request(`/photos/${TOKEN}`, {}, env);

    await expect(res.json()).resolves.toMatchObject({ truncated: false });
  });

  it("carries the no-index headers on the way out", async () => {
    // A snippet is where the customer's name would appear, so noarchive and
    // nosnippet matter as much as noindex.
    const sb = visitor();
    stubFetch(sb.route);

    const res = await publicApp.request(`/photos/${TOKEN}`, {}, env);

    expect(res.headers.get("X-Robots-Tag")).toContain("noindex");
    expect(res.headers.get("X-Robots-Tag")).toContain("noarchive");
    expect(res.headers.get("X-Robots-Tag")).toContain("nosnippet");
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
  });

  it("shows nothing but images — not the quote, not the invoice", async () => {
    // THE EXCLUSION THAT MATTERS MOST. A supplier invoice filed against the same
    // job reaching the customer is a leak, and nothing about "here are the photos"
    // suggests it would happen.
    const sb = visitor({
      files: [
        {
          id: "att-pdf",
          owner_id: NOTE_ID,
          content_type: "application/pdf",
          storage_path: "c/note/quote.pdf",
          created_at: "2026-08-08T15:00:00Z",
        },
        {
          id: "att-img",
          owner_id: NOTE_ID,
          content_type: "image/png",
          storage_path: "c/note/site.png",
          created_at: "2026-08-08T15:00:01Z",
        },
      ],
    });
    stubFetch(sb.route);

    const res = await publicApp.request(`/photos/${TOKEN}`, {}, env);

    const body = await res.json<{ photos: { id: string }[] }>();
    expect(body.photos.map((photo) => photo.id)).toEqual(["att-img"]);
  });

  it("never sends the note's words, the customer, or the crew member", async () => {
    // A note is where a tech writes something internal by construction. The photos
    // are the record being shared; the commentary around them is not. And the
    // customer already knows their own address — putting it on a URL that lives in
    // an SMS log adds risk and nothing else.
    const sb = visitor({
      notes: [
        {
          id: NOTE_ID,
          work_phase: "before",
          created_at: "2026-08-08T09:00:00Z",
          body: "customer seems confused about what she already paid for",
          sent_by_user_id: "u-priya",
        },
      ],
    });
    stubFetch(sb.route);

    const res = await publicApp.request(`/photos/${TOKEN}`, {}, env);

    const text = await res.text();
    expect(text).not.toContain("already paid for");
    expect(text).not.toContain("u-priya");
    // And the select never asked for the body in the first place.
    const asked = sb.find("GET", "/rest/v1/messages")[0].url.searchParams.get("select");
    expect(asked).not.toContain("body");
    expect(asked).not.toContain("sent_by_user_id");
  });

  it("puts them in the order the work happened", async () => {
    const sb = visitor({
      notes: [
        { id: "n-after", work_phase: "after", created_at: "2026-08-08T16:00:00Z" },
        { id: "n-before", work_phase: "before", created_at: "2026-08-08T09:00:00Z" },
      ],
      files: [
        {
          id: "att-after",
          owner_id: "n-after",
          content_type: "image/jpeg",
          storage_path: "c/a.jpg",
          created_at: "2026-08-08T16:00:00Z",
        },
        {
          id: "att-before",
          owner_id: "n-before",
          content_type: "image/jpeg",
          storage_path: "c/b.jpg",
          created_at: "2026-08-08T09:00:00Z",
        },
      ],
    });
    stubFetch(sb.route);

    const res = await publicApp.request(`/photos/${TOKEN}`, {}, env);

    const body = await res.json<{ photos: { id: string }[] }>();
    expect(body.photos.map((photo) => photo.id)).toEqual(["att-before", "att-after"]);
  });
});

describe("a link that does not work (#294)", () => {
  const failures = [
    ["expired", { ok: false, outcome: "expired" }],
    ["revoked", { ok: false, outcome: "revoked" }],
    ["spent", { ok: false, outcome: "used_up" }],
    ["the wrong purpose", { ok: false, outcome: "wrong_purpose" }],
    ["never existed", { ok: false, outcome: "not_found" }],
  ] as const;

  it.each(failures)(
    "says the same thing for a link that %s",
    async (_value1, resolved) => {
      // A holder who can tell these apart has been handed an oracle (D75).
      const sb = visitor({ resolved });
      stubFetch(sb.route);

      const res = await publicApp.request(`/photos/${TOKEN}`, {}, env);

      expect(res.status).toBe(404);
      await expect(res.json()).resolves.toMatchObject({ error: { code: "not_found" } });
      // And nothing was read about a workspace it could not verify access to.
      expect(sb.find("GET", "/rest/v1/companies")).toHaveLength(0);
      expect(sb.find("GET", "/rest/v1/attachments")).toHaveLength(0);
    },
  );

  it("never asks the database about a token of the wrong shape", async () => {
    // Hashing arbitrary input to run a query is free work an attacker controls
    // the volume of.
    const sb = visitor();
    stubFetch(sb.route);

    const res = await publicApp.request("/photos/short", {}, env);

    expect(res.status).toBe(404);
    expect(sb.find("POST", "/rest/v1/rpc/api_resolve_public_link")).toHaveLength(0);
  });
});
