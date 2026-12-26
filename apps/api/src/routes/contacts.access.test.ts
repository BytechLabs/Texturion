/** Who may export, restore and read contacts, and on which lines. */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from "../test/routes-harness";
import type { SupabaseStub } from "../test/routes-harness";
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from "../test/support";
import type { TestAuth } from "../test/support";
import { contactsRoutes } from "./contacts";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const MEMBER_ID = "0d9c8b7a-6f5e-4d3c-9b2a-1f0e9d8c7b6a";
const CONTACT_ID = "cccccccc-1111-4222-8333-444444444444";
const LINE = "99999999-8888-4777-8666-555555555555";
const OTHER_LINE = "99999999-8888-4777-8666-666666666666";
const VISIBLE = `(phone_number_id.is.null,phone_number_id.not.in.(${LINE}))`;

let auth: TestAuth;
const app = buildTestApp(contactsRoutes);

beforeAll(async () => {
  auth = await createTestAuth(env);
});
afterEach(() => vi.unstubAllGlobals());

function as(role: string, levels: { phone_number_id: string; level: string }[] = []): SupabaseStub {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(MEMBER_ID, role));
  sb.on("POST", "/rest/v1/rpc/member_number_levels", () => levels);
  return sb;
}

async function call(
  sb: SupabaseStub,
  path: string,
  options: { method?: string; body?: unknown } = {},
  bindings: Record<string, unknown> = {},
) {
  stubFetch(jwksRoute(auth), sb.route);
  return apiRequest(app, { ...env, ...bindings }, await auth.token(), `/v1${path}`, {
    companyId: COMPANY_ID,
    ...options,
  });
}

const row = {
  id: CONTACT_ID,
  phone_e164: "+14165550199",
  name: "Jo Smith",
  created_at: "2026-07-01T09:00:00+00:00",
  last_activity_at: null,
};

describe("exporting contacts", () => {
  it("needs the bulk contact permission", async () => {
    for (const role of ["read_only", "member"]) {
      const sb = as(role);
      expect((await call(sb, "/contacts/export")).status, role).toBe(403);
      expect(sb.find("GET", "/rest/v1/contacts")).toHaveLength(0);
    }
  });

  it("is limited per member and per workspace", async () => {
    for (const [binding, key] of [
      ["CONTACT_EXPORT_MEMBER_RATE_LIMITER", `contact-export:${COMPANY_ID}:${auth.subject}`],
      ["CONTACT_EXPORT_RATE_LIMITER", `contact-export:${COMPANY_ID}`],
    ]) {
      const limit = vi.fn().mockResolvedValue({ success: false });
      const sb = as("admin");
      const res = await call(sb, "/contacts/export", {}, { [binding]: { limit } });
      expect(res.status).toBe(429);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "rate_limited", message_key: "apiRefusals.exportsTooFast" },
      });
      expect(limit).toHaveBeenCalledWith({ key });
      expect(sb.find("GET", "/rest/v1/contacts")).toHaveLength(0);
      expect(sb.find("POST", "/rest/v1/audit_log")).toHaveLength(0);
    }
  });
});

describe("last activity", () => {
  it("comes from visible lines in the plain list", async () => {
    const sb = as("member", [{ phone_number_id: LINE, level: "none" }]);
    sb.on("GET", "/rest/v1/contacts", () => [row]);
    sb.on("GET", "/rest/v1/opt_outs", () => []);
    sb.on("GET", "/rest/v1/conversations", () => []);
    sb.on("GET", "/rest/v1/contact_tags", () => []);
    expect((await call(sb, "/contacts")).status).toBe(200);
    expect(sb.find("GET", "/rest/v1/conversations")[0].url.searchParams.get("or")).toBe(VISIBLE);
  });

  it("orders the sorted list by visible lines, and leaves everyone else on the plain function", async () => {
    for (const [levels, rpc] of [
      [[{ phone_number_id: LINE, level: "none" }], "api_sorted_contacts_on_visible_lines"],
      [[{ phone_number_id: LINE, level: "note" }], "api_sorted_contacts"],
      [[], "api_sorted_contacts"],
    ] as const) {
      const sb = as("member", [...levels]);
      sb.on("POST", `/rest/v1/rpc/${rpc}`, () => []);
      expect((await call(sb, "/contacts?sort=recent")).status).toBe(200);
      const body = sb.find("POST", `/rest/v1/rpc/${rpc}`)[0].body as Record<string, unknown>;
      expect(body.p_hidden_number_ids).toEqual(rpc === "api_sorted_contacts" ? undefined : [LINE]);
    }
  });
});

describe("adding a contact whose number is in the Trash", () => {
  function trashed(role: string, purged: boolean) {
    const sb = as(role);
    sb.on("POST", "/rest/v1/rpc/api_contact_number_owners", () => [
      { id: CONTACT_ID, name: null, phone_e164: "+14165550199", requested_phone: "+14165550199", deleted_at: "2026-12-01T00:00:00Z" },
    ]);
    sb.on("GET", "/rest/v1/contacts", () => (purged ? [] : [{ id: CONTACT_ID }]));
    sb.on("POST", "/rest/v1/contacts", () => [row]);
    return sb;
  }
  const add = { method: "POST", body: { phone_e164: "+14165550199", name: "Jo" } };

  it("is refused for a member, who may not restore it", async () => {
    const sb = trashed("member", false);
    const res = await call(sb, "/contacts", add);
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toMatchObject({
      error: { code: "forbidden", message_key: "apiRefusals.contactInTrash" },
    });
    expect(sb.find("POST", "/rest/v1/contacts")).toHaveLength(0);
  });

  it("works for somebody who may restore it, and once it was deleted forever", async () => {
    expect((await call(trashed("admin", false), "/contacts", add)).status).toBe(201);
    expect((await call(trashed("member", true), "/contacts", add)).status).toBe(201);
  });
});

describe("allowing texts again", () => {
  const rpc = "/rest/v1/rpc/api_change_manual_opt_out";
  const revoke = { method: "POST" };

  function lines(on: string[]) {
    const sb = as("member", [{ phone_number_id: LINE, level: "note" }]);
    sb.on("GET", "/rest/v1/conversations", () => on.map((id) => ({ phone_number_id: id })));
    sb.on("GET", "/rest/v1/phone_numbers", () => [{ id: LINE }]);
    sb.on("POST", rpc, () => ({ outcome: "changed", opt_out: { source: "manual", phone_e164: "+14165550199" } }));
    return sb;
  }

  it("needs a line the caller may text this customer from", async () => {
    for (const [on, status] of [[[LINE], 403], [[], 403], [[LINE, OTHER_LINE], 200]] as const) {
      const sb = lines([...on]);
      expect((await call(sb, `/contacts/${CONTACT_ID}/opt-out/revoke`, revoke)).status, on.join(" ")).toBe(status);
      expect(sb.find("POST", rpc)).toHaveLength(status === 200 ? 1 : 0);
    }
  });

  it("is offered on the contact only to somebody who may do it", async () => {
    for (const [on, optedOut, offered] of [
      [[LINE], true, false],
      [[LINE, OTHER_LINE], true, true],
      [[OTHER_LINE], false, false],
    ] as const) {
      const sb = lines([...on]);
      sb.on("GET", "/rest/v1/contacts", (match) =>
        match.url.searchParams.has("merged_into") ? [] : [{ ...row, merged_into: null }]);
      for (const table of ["contact_addresses", "contact_phones", "contact_tags", "companies"]) {
        sb.on("GET", `/rest/v1/${table}`, () => []);
      }
      sb.on("GET", "/rest/v1/opt_outs", () => (optedOut ? [{ id: "o1", source: "manual" }] : []));
      const res = await call(sb, `/contacts/${CONTACT_ID}`);
      expect(res.status).toBe(200);
      await expect(res.json()).resolves.toMatchObject({ can_opt_in: offered });
    }
  });

  it("leaves recording an opt-out open to a note-only member", async () => {
    expect((await call(lines([LINE]), `/contacts/${CONTACT_ID}/opt-out`, revoke)).status).toBe(201);
  });
});
