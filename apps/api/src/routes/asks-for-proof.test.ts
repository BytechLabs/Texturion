/** Every step that takes proof of who is asking, and what it answers without it. */
import { Hono } from "hono";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import type { AppEnv } from "../context";
import { completeEnv, createTestAuth, jwksRoute, stubFetch } from "../test/support";
import type { TestAuth } from "../test/support";
import { apiRequest, buildTestApp, membershipResponder, supabaseStub } from "../test/routes-harness";

import { apiKeysRoutes } from "./api-keys";
import { billingRoutes } from "./billing";
import { contactsRoutes } from "./contacts";
import { customerDocumentRoutes } from "./customer-document";
import { exportsRoutes } from "./exports";
import { ownershipRoutes } from "./ownership";
import { paymentAccountRoutes } from "./payments";
import { tasksRoutes } from "./tasks";
import { webhooksRoutes } from "./webhooks";

const env = completeEnv();
const COMPANY_ID = "8a1b3c5d-7e9f-4a2b-8c4d-6e8f0a2b4c6d";
const ID = "3c5d7e9f-1a2b-4c4d-8e8f-0a2b4c6d8e1f";
const HOOK = { url: "https://hooks.example.com/in", events: ["message.received"] };

let auth: TestAuth;
const app = buildTestApp(
  apiKeysRoutes, contactsRoutes, customerDocumentRoutes, exportsRoutes, ownershipRoutes,
  paymentAccountRoutes, tasksRoutes, webhooksRoutes, new Hono<AppEnv>().route("/billing", billingRoutes),
);

beforeAll(async () => {
  auth = await createTestAuth(env);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function world(isProved: boolean, company: Record<string, unknown> = {}) {
  const sb = supabaseStub(env);
  sb.on("POST", "/rest/v1/rpc/api_authorize_request", membershipResponder(ID, "owner"));
  sb.on("POST", "/rest/v1/rpc/api_missing_proof", () => (isProved ? null : "email"));
  sb.on("GET", "/rest/v1/companies", () => [
    { id: COMPANY_ID, stripe_customer_id: "cus_1", subscription_status: "active", ...company },
  ]);
  sb.on("GET", "/rest/v1/data_exports", () => [{ id: ID, kind: "workspace", status: "ready" }]);
  sb.on("GET", "/rest/v1/webhook_endpoints", () => [{ id: ID, ...HOOK, active: true }]);
  sb.on("PATCH", "/rest/v1/webhook_endpoints", ({ body }) => [{ id: ID, ...HOOK, ...(body as object) }]);
  sb.on("POST", "/rest/v1/audit_log", () => []);
  stubFetch(jwksRoute(auth), sb.route);
  return sb;
}

const send = async (method: string, path: string, body?: object) =>
  apiRequest(app, env, await auth.token(), `/v1${path}`, { method, companyId: COMPANY_ID, body });

it.each([
  ["POST", "/exports", undefined, "export_data"],
  ["GET", `/exports/${ID}`, undefined, "export_data"],
  ["GET", "/contacts/export", undefined, "export_data"],
  ["POST", `/contacts/${ID}/document`, {}, "export_data"],
  ["GET", "/tasks/export.csv", undefined, "export_data"],
  ["POST", "/billing/portal", undefined, "open_payments"],
  ["POST", "/payments/account/onboarding", undefined, "open_payments"],
  ["GET", "/payments/account/dashboard", undefined, "open_payments"],
  ["POST", "/api-keys", { name: "Website", scopes: ["contacts:read"] }, "connect_app"],
  ["POST", "/webhooks", HOOK, "connect_app"],
  ["PATCH", `/webhooks/${ID}`, { url: "https://other.example.com" }, "connect_app"],
  ["POST", `/webhooks/${ID}/secret`, undefined, "connect_app"],
  ["POST", "/company/ownership/backup", { member_id: ID }, "name_backup"],
])("%s %s does nothing without proof", async (method, path, body, prove) => {
  const sb = world(false);
  const res = await send(method, path, body);
  expect(res.status).toBe(403);
  await expect(res.json()).resolves.toMatchObject({
    error: { code: "confirmation_code_required", prove },
  });
  const wrote = sb.calls.filter((call) => call.method !== "GET" && call.method !== "HEAD");
  expect(wrote.map((call) => call.path)).toEqual([
    "/rest/v1/rpc/api_authorize_request",
    "/rest/v1/rpc/api_missing_proof",
  ]);
});

it("asks nothing for a change that sends no data anywhere new", async () => {
  world(false);
  const res = await send("PATCH", `/webhooks/${ID}`, { url: HOOK.url, active: false });
  expect(res.status).toBe(200);
});

it("lets somebody whose payment failed straight through to put it right", async () => {
  for (const subscription_status of ["past_due", "unpaid"]) {
    const sb = world(false, { subscription_status });
    await send("POST", "/billing/portal");
    expect(sb.find("POST", "/rest/v1/rpc/api_missing_proof")).toEqual([]);
  }
});
