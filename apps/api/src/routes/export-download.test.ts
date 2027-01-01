import { strFromU8, unzipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getDb } from "../db";
import { buildTestApp, supabaseStub } from "../test/routes-harness";
import type { SupabaseStub } from "../test/routes-harness";
import { completeEnv, stubFetch } from "../test/support";
import type { FetchRoute } from "../test/support";
import { exportDownloadRoutes, exportZipLinks } from "./export-download";

const env = completeEnv();
const app = buildTestApp().route("/", exportDownloadRoutes);
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const EXPORT_ID = "77777777-1111-4222-8333-444444444444";
const PREFIX = `${COMPANY_ID}/${EXPORT_ID}`;
const AN_HOUR = 60 * 60 * 1000;

const READY = {
  id: EXPORT_ID,
  company_id: COMPANY_ID,
  storage_prefix: PREFIX,
  stored_files: {
    "contacts-0001.csv": "lease-contacts-0001.csv",
    "contact_tags-0001.csv": "lease-contact_tags-0001.csv",
    "messages-0001.csv": "lease-messages-0001.csv",
    "messages-0002.csv": "lease-messages-0002.csv",
  },
  completed_at: "2026-12-25T02:30:00Z",
  zip_sizes: [2048] as number[] | null,
};

/** What storage holds, by bucket and path. */
const STORED: Record<string, string> = {
  [`exports/${PREFIX}/lease-contacts-0001.csv`]: "name\r\nMaria",
  [`exports/${PREFIX}/lease-contact_tags-0001.csv`]: "tag_id\r\n1",
  [`exports/${PREFIX}/lease-messages-0001.csv`]: "body\r\nHi",
  [`exports/${PREFIX}/lease-messages-0002.csv`]: "Bye",
  "attachments/a/roof.jpg": "roof",
  "attachments/b/roof.jpg": "other roof",
  "mms-media/m/1": "text photo",
};

function storedFile(overrides: Record<string, unknown>) {
  return {
    kind: "attachment",
    id: crypto.randomUUID(),
    folder: "Maria Alvarez",
    file_name: "roof.jpg",
    content_type: "image/jpeg",
    size_bytes: 1024,
    storage_path: "a/roof.jpg",
    created_at: "2026-12-24T01:00:00Z",
    ...overrides,
  };
}

let sb: SupabaseStub;
let allowed: boolean;
let found: Record<string, unknown>[];
let files: Record<string, unknown>[];

const storage: FetchRoute = (url) => {
  if (!url.pathname.startsWith("/storage/v1/object/")) return undefined;
  const body = STORED[url.pathname.replace("/storage/v1/object/", "")];
  return body === undefined
    ? Response.json({ message: "Object not found" }, { status: 404 })
    : new Response(body);
};

beforeEach(() => {
  allowed = true;
  found = [READY];
  files = [];
  sb = supabaseStub(env);
  sb.on("GET", "/rest/v1/data_exports", () => found);
  sb.on("GET", "/rest/v1/companies", () => [
    { name: "Zoë’s Painting / Co.", timezone: "America/Halifax", plan: "starter", current_period_start: null },
  ]);
  sb.on("POST", "/rest/v1/rpc/api_workspace_export_zip_files", () => files);
  sb.on("POST", "/rest/v1/rpc/claim_signed_url_egress_objects", () =>
    ({ allowed, used_bytes: 0, claimed_bytes: 0 }));
  stubFetch(storage, sb.route);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function link(until = Date.now() + AN_HOUR): Promise<string> {
  const [first] = await exportZipLinks(env, getDb(env), READY, until);
  return first.url.replace(env.API_ORIGIN, "");
}

async function unzip(response: Response): Promise<Record<string, string>> {
  const zip = unzipSync(new Uint8Array(await response.arrayBuffer()));
  return Object.fromEntries(Object.entries(zip).map(([name, body]) => [name, strFromU8(body)]));
}

describe("GET /export-download/:id/:number", () => {
  it("sends one spreadsheet per table and the files in a folder per customer", async () => {
    files = [
      storedFile({}),
      // The same day and the same name as the first.
      storedFile({ storage_path: "b/roof.jpg", file_name: "Roof.jpg" }),
      storedFile({ kind: "mms", storage_path: "mms-media/m/1", file_name: null, folder: "+15065550111" }),
    ];

    const response = await app.request(await link(), {}, env);

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Disposition")).toBe(
      "attachment; filename=\"Zo__s Painting Co 2026-12-24.zip\"; " +
        "filename*=UTF-8''Zo%C3%AB%E2%80%99s%20Painting%20Co%202026-12-24.zip",
    );
    await expect(unzip(response)).resolves.toEqual({
      "Contacts.csv": "name\r\nMaria",
      "Contact tags.csv": "tag_id\r\n1",
      "Messages.csv": "body\r\nHi\r\nBye",
      "Photos and files/Maria Alvarez/2026-12-23 roof.jpg": "roof",
      "Photos and files/Maria Alvarez/2026-12-23 Roof (2).jpg": "other roof",
      "Photos and files/+15065550111/2026-12-23 photo.jpg": "text photo",
    });
  });

  it("names a file it could not read and still sends the rest", async () => {
    files = [storedFile({ storage_path: "gone.jpg", folder: null }), storedFile({})];

    const zip = await unzip(await app.request(await link(), {}, env));

    expect(zip["Files that could not be read.txt"]).toBe("Photos and files/No customer/2026-12-23 roof.jpg");
    expect(zip["Photos and files/Maria Alvarez/2026-12-23 roof.jpg"]).toBe("roof");
  });

  it("puts the spreadsheets in the first zip only", async () => {
    found = [{ ...READY, zip_sizes: [1024, 1024] }];
    files = [storedFile({})];
    const [, second] = await exportZipLinks(env, getDb(env), { ...READY, zip_sizes: [1024, 1024] }, Date.now() + AN_HOUR);

    const response = await app.request(second.url.replace(env.API_ORIGIN, ""), {}, env);

    await expect(unzip(response)).resolves.toEqual({
      "Photos and files/Maria Alvarez/2026-12-23 roof.jpg": "roof",
    });
    expect(sb.find("POST", "/rest/v1/rpc/api_workspace_export_zip_files")[0].body)
      .toMatchObject({ p_company: COMPANY_ID, p_zip: 2, p_zips: 2, p_before: READY.completed_at });
  });

  it("counts the files against the workspace's downloads and refuses when they are used up", async () => {
    files = [storedFile({})];
    allowed = false;

    const response = await app.request(await link(), {}, env);

    expect(response.status).toBe(402);
    expect(sb.find("POST", "/rest/v1/rpc/claim_signed_url_egress_objects")[0].body)
      .toMatchObject({ p_objects: [{ bucket: "attachments", bytes: 1024 }] });
  });

  it("refuses a link that has run out, was changed, or was never signed", async () => {
    const good = await link();
    for (const path of [
      await link(Date.now() - 1000),
      good.replace(`${EXPORT_ID}/1`, `${EXPORT_ID}/2`),
      good.replace(/until=\d+/, `until=${Date.now() + 10 * AN_HOUR}`),
      good.replace(/signature=.*/, ""),
    ]) {
      const response = await app.request(path, {}, env);
      expect(response.status, path).toBe(404);
    }
    expect(sb.find("GET", "/rest/v1/data_exports")).toHaveLength(0);
  });

  it("says in the reader's language how to get a new link once the export is gone", async () => {
    const good = await link();
    found = [];

    const response = await app.request(good, { headers: { "Accept-Language": "fr-CA" } }, env);

    expect(response.status).toBe(404);
    await expect(response.text()).resolves.toContain("Mettez l’application à jour");
    const lookup = sb.find("GET", "/rest/v1/data_exports")[0].url.searchParams;
    expect(lookup.get("erasure_revoked_at")).toBe("is.null");
    expect(lookup.get("kind")).toBe("eq.workspace");
  });
});
