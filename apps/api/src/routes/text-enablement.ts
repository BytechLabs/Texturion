/**
 * Keep-your-number TEXT-ENABLEMENT routes (FEATURE-GAPS voice wave, path B).
 * Text-enable an existing landline/VoIP number the owner keeps on their current
 * carrier (Telnyx hosted-messaging order) — the alternative to a full port-in
 * (path A: /v1/port-requests, D16). Mounted under /v1/text-enablements behind
 * the /v1 middleware chain. Roles per the §10 matrix: read = any member;
 * create / documents / resubmit / verification = owner/admin; cancel = owner
 * only. Stable §7 error codes only.
 *
 * Honest timelines: a hosted-SMS order is carrier-reviewed (a few business days)
 * and texting is not live until the order reaches 'completed' — the status the
 * UI surfaces plainly. Besides the LOA + bill documents, Telnyx supports a
 * number-ownership verification step (a code sent to the number by sms/call):
 * exposed as POST /:id/verification-codes (request) and
 * POST /:id/verification-codes/verify (check). A confirmed number is recorded
 * on the order (ownership_verified_at); an unconfirmed order expires.
 *
 * Budgets (SPEC §10) on the Telnyx-committing actions:
 *   - RATE: VERIFY_RATE_LIMITER, 3/min per workspace and target number, and
 *     TEXT_ENABLEMENT_RATE_LIMITER, 5/min per workspace across every number.
 *   - ORDERS: claim_text_enablement_slot admits 5 different numbers and 10
 *     orders a day, and 20 numbers never confirmed over a workspace's lifetime.
 *   - CODES: counted in the database per order, per number across every order
 *     for it, and (for sends) per workspace per day.
 *   - RESUBMITS: 5 per order (bump_text_enablement_counter).
 */
import { lookupAreaCode, stateMachines } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from "zod";

import { requireCapability } from "../auth/company";
import { PLAN_LIMITS } from '../billing/plans';
import type { PlanId } from '../billing/plans';
import type { AppEnv, MemberRole } from "../context";
import { getDb } from "../db";
import { getEnv } from '../env';
import type { Env } from '../env';
import { ApiError, errorResponse } from "../http/errors";
import { findKeptNumber } from "../telnyx/kept-numbers";
import { uploadPortDocument } from "../telnyx/porting";
import { attachHostedOrderDocuments, cancelTextEnablement, deleteHostedOrder, expireTextEnablementOrders, ORDER_COLUMNS, requestHostedVerificationCodes, resumeTextEnablement, submitHostedVerificationCode } from '../telnyx/text-enablement';
import type { TextEnablementOrderRow } from '../telnyx/text-enablement';
import {
  assertBodyWithinLimit,
  parseJsonBody,
  parseWith,
  pathUuid,
} from "./core/http";

export const textEnablementRoutes = new Hono<AppEnv>();

interface CompanyRow {
  id: string;
  country: "US" | "CA";
  subscription_status: string;
  plan: PlanId | null;
  stripe_subscription_id: string | null;
}

async function fetchCompany(
  db: SupabaseClient,
  companyId: string,
): Promise<CompanyRow> {
  const { data, error } = await db
    .from("companies")
    .select("id,country,subscription_status,plan,stripe_subscription_id")
    .eq("id", companyId)
    .limit(1);
  if (error) throw new Error(`companies lookup failed: ${error.message}`);
  const row = (data?.[0] ?? null) as unknown as CompanyRow | null;
  if (!row) throw new ApiError("not_found", "Company not found.");
  return row;
}

/** Vendor ids stay server-side; expose only status + the honest fields. */
/** #722: what this member may do to the order now, from the shared machine. */
function orderActions(
  status: string,
  role: MemberRole,
): readonly string[] {
  return stateMachines.allowedActions(
    stateMachines.textEnablementMachine,
    status as stateMachines.TextEnablementState,
    role,
  );
}

function sanitize(row: TextEnablementOrderRow, role: MemberRole) {
  return {
    id: row.id,
    phone_e164: row.phone_e164,
    country: row.country,
    status: row.status,
    allowed_actions: orderActions(row.status, role),
    has_loa: row.telnyx_loa_document_id !== null,
    has_bill: row.telnyx_bill_document_id !== null,
    last_error: row.last_error,
    completed_at: row.completed_at,
    cancelled_at: row.cancelled_at,
    created_at: row.created_at,
  };
}

async function loadOrder(
  db: SupabaseClient,
  companyId: string,
  orderId: string,
): Promise<TextEnablementOrderRow | null> {
  const { data, error } = await db
    .from("text_enablement_orders")
    .select(ORDER_COLUMNS)
    .eq("id", orderId)
    .eq("company_id", companyId)
    .limit(1);
  if (error) {
    throw new Error(`text_enablement_orders lookup failed: ${error.message}`);
  }
  return (data?.[0] ?? null) as unknown as TextEnablementOrderRow | null;
}

const e164Schema = z
  .string()
  .trim()
  .regex(/^\+1[2-9]\d{2}[2-9]\d{6}$/, "must be a +1 US/CA E.164 number");

const createSchema = z.strictObject({ phone_e164: e164Schema });
const idempotencyKeySchema = z.uuid();

interface SlotResult {
  outcome:
    | "created"
    | "exists"
    | "plan_limit"
    | "sole_prop_cap"
    | "number_taken"
    | "daily_limit"
    | "lifetime_limit";
  number: Record<string, unknown> | null;
  order: (TextEnablementOrderRow & Record<string, unknown>) | null;
  /** On plan_limit: the RPC's effective cap (included + paid), for the copy. */
  max?: number;
}

/** Hono's `c.executionCtx` throws when there is no runtime context; probe it. */
function executionCtxOf(
  c: Context<AppEnv>,
): Context<AppEnv>["executionCtx"] | null {
  try {
    return c.executionCtx;
  } catch {
    return null;
  }
}

/**
 * POST /v1/text-enablements — owner/admin: text-enable an existing number.
 * Gate order: role → Idempotency-Key (client UUID) → US/CA local geographic
 * number matching the company country → active subscription → atomic slot claim
 * (claim_text_enablement_slot: company lock + count-vs-plan + sole-prop cap +
 * insert phone_numbers[source=hosted] + text_enablement_orders) → start the saga
 * (create the hosted order) in the background.
 */
textEnablementRoutes.post("/", requireCapability("numbers.manage"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const companyId = c.get("companyId");

  const rawKey = c.req.header("Idempotency-Key");
  const parsedKey = idempotencyKeySchema.safeParse(rawKey);
  if (!parsedKey.success) {
    return errorResponse(
      c,
      "validation_failed",
      "Idempotency-Key header (a client-generated UUID) is required.",
      { key: "apiRefusals.idempotencyKeyRequired" },
    );
  }
  const body = await parseJsonBody(c, createSchema);
  const company = await fetchCompany(db, companyId);

  const entry = lookupAreaCode(body.phone_e164);
  if (!entry?.geographic) {
    return errorResponse(
      c,
      "validation_failed",
      "This number isn't a US or Canadian local number we can text-enable.",
      { key: "apiRefusals.textEnablementUnsupportedNumber" },
    );
  }
  if (entry.country !== company.country) {
    return errorResponse(
      c,
      "validation_failed",
      `This number is a ${entry.country} number; your company is registered in ${company.country}.`,
      {
        key: "apiRefusals.workspaceNumberCountry",
        vars: {
          numberCountry: entry.country,
          workspaceCountry: company.country,
        },
      },
    );
  }

  if (company.subscription_status !== "active" || company.plan === null) {
    return errorResponse(
      c,
      "subscription_inactive",
      "An active subscription is required to text-enable a number.",
    );
  }

  // Idempotent replay: same Idempotency-Key → return the existing order BEFORE
  // the dup-number conflict check (a retry must never 409 against its own row).
  const { data: existingByKey, error: keyError } = await db
    .from("text_enablement_orders")
    .select(ORDER_COLUMNS)
    .eq("company_id", companyId)
    .eq("provisioning_key", parsedKey.data)
    .limit(1);
  if (keyError) {
    throw new Error(`text_enablement_orders lookup failed: ${keyError.message}`);
  }
  if (existingByKey && existingByKey.length > 0) {
    return c.json(
      sanitize(existingByKey[0] as unknown as TextEnablementOrderRow, c.get("role")),
      200,
    );
  }

  const limited = await orderRateLimit(c, env, "order", companyId);
  if (limited) return limited;

  // No non-cancelled enablement may already exist for this number.
  const { data: existingByNumber, error: dupError } = await db
    .from("text_enablement_orders")
    .select("id")
    .eq("company_id", companyId)
    .eq("phone_e164", body.phone_e164)
    .neq("status", "cancelled")
    .limit(1);
  if (dupError) {
    throw new Error(`text_enablement_orders lookup failed: ${dupError.message}`);
  }
  if (existingByNumber && existingByNumber.length > 0) {
    return errorResponse(
      c,
      "conflict",
      "This number already has a text-enablement in progress.",
      { key: "apiRefusals.textEnablementAlreadyPending" },
    );
  }

  await expireTextEnablementOrders(env, {
    phoneE164: body.phone_e164,
    companyId,
  });

  if (await findKeptNumber(db, body.phone_e164)) return numberInUse(c);

  // #108/#110: text-enable a number INTO capacity the company already pays for
  // — no new charge. The RPC adds companies.paid_extra_numbers to the included
  // allowance UNDER its company-row lock, so the admit serializes against the
  // converge's credit decision (no Stripe read here at all). Buying NEW
  // capacity here stays out of scope (the honest 409 stands once paid is full).
  const included = PLAN_LIMITS[company.plan].numbers;
  const { data: slotData, error: slotError } = await db.rpc(
    "claim_text_enablement_slot",
    {
      p_company_id: companyId,
      p_provisioning_key: parsedKey.data,
      p_phone_e164: body.phone_e164,
      p_country: entry.country,
      p_included_numbers: included,
    },
  );
  if (slotError) {
    throw new Error(`claim_text_enablement_slot failed: ${slotError.message}`);
  }
  const slot = parseWith(
    z.object({
      outcome: z.enum([
        "created",
        "exists",
        "plan_limit",
        "sole_prop_cap",
        "number_taken",
        "daily_limit",
        "lifetime_limit",
      ]),
      number: z.record(z.string(), z.unknown()).nullable(),
      order: z.record(z.string(), z.unknown()).nullable(),
      // The RPC's effective cap (included + paid) — for the honest 409 copy.
      max: z.number().optional(),
    }),
    slotData,
  ) as SlotResult;

  if (slot.outcome === "number_taken") {
    // The number is live on Loonext (this company or another).
    return numberInUse(c);
  }
  if (slot.outcome === "daily_limit") {
    return errorResponse(
      c,
      "rate_limited",
      "You've started texting on several numbers today. Try again tomorrow.",
      { key: "apiRefusals.textEnablementDailyLimit" },
    );
  }
  if (slot.outcome === "lifetime_limit") {
    return errorResponse(
      c,
      "conflict",
      "Several numbers you asked for were never confirmed. Contact support to add another.",
      { key: "apiRefusals.textEnablementUnconfirmedLimit" },
    );
  }
  if (slot.outcome === "plan_limit") {
    const max = slot.max ?? included;
    return errorResponse(
      c,
      "conflict",
      // Paid extra capacity is already counted inside the RPC — hitting this
      // means every included AND paid slot is full. Buying more capacity here
      // is out of scope, so the honest remedy is releasing a number or
      // upgrading.
      `You're using all ${max} of your phone number${max === 1 ? "" : "s"}, and enabling texting on another needs a free slot. Release a number or upgrade first.`,
      { key: "apiRefusals.textEnablementNeedsFreeSlot", vars: { count: String(max) } },
    );
  }
  if (slot.outcome === "sole_prop_cap") {
    return errorResponse(
      c,
      "conflict",
      "Sole Proprietor registration allows 1 phone number.",
      { key: "apiRefusals.soleProprietorNumberLimit" },
    );
  }
  if (!slot.order) throw new Error("claim_text_enablement_slot returned no order");

  if (slot.outcome === "exists") {
    // Idempotent replay: same Idempotency-Key → return the existing order.
    return c.json(sanitize(slot.order as TextEnablementOrderRow, c.get("role")), 200);
  }

  // Start the saga (create the Telnyx hosted order) in the background; it never
  // throws for step failures (those land on the row for the reconcile cron), so
  // the 201 returns immediately with the order in 'pending'.
  const saga = resumeTextEnablement(env, slot.order);
  const ctx = executionCtxOf(c);
  if (ctx) ctx.waitUntil(saga.then(() => undefined));
  else await saga;

  return c.json(sanitize(slot.order as TextEnablementOrderRow, c.get("role")), 201);
});

function numberInUse(c: Context<AppEnv>): Response {
  return errorResponse(
    c,
    "conflict",
    "This number is already in service on Loonext and can't be text-enabled.",
    { key: "apiRefusals.textEnablementNumberInUse" },
  );
}

/** Per-workspace rate for the order actions, whatever number they are about. */
async function orderRateLimit(
  c: Context<AppEnv>,
  env: Env,
  action: "order" | "documents" | "send" | "check",
  companyId: string,
): Promise<Response | null> {
  if (!env.TEXT_ENABLEMENT_RATE_LIMITER) return null;
  const { success } = await env.TEXT_ENABLEMENT_RATE_LIMITER.limit({
    key: `te-${action}:${companyId}`,
  });
  if (success) return null;
  return errorResponse(
    c,
    "rate_limited",
    "Too many tries. Wait a minute and try again.",
    { key: "apiRefusals.tooManyTries" },
  );
}

/** GET /v1/text-enablements — any member: list the company's enablements. */
textEnablementRoutes.get("/", async (c) => {
  const db = getDb(getEnv(c.env));
  const { data, error } = await db
    .from("text_enablement_orders")
    .select(ORDER_COLUMNS)
    .eq("company_id", c.get("companyId"))
    .order("created_at", { ascending: false });
  if (error) {
    throw new Error(`text_enablement_orders lookup failed: ${error.message}`);
  }
  const rows = (data ?? []) as unknown as (TextEnablementOrderRow &
    Record<string, unknown>)[];
  return c.json({ data: rows.map((row) => sanitize(row, c.get("role"))), next_cursor: null });
});

/** GET /v1/text-enablements/:id — any member: one enablement's state. */
textEnablementRoutes.get("/:id", async (c) => {
  const db = getDb(getEnv(c.env));
  const id = pathUuid(c, "id");
  const order = await loadOrder(db, c.get("companyId"), id);
  if (!order) return errorResponse(c, "not_found", "No such text-enablement.");
  return c.json(sanitize(order, c.get("role")));
});

// 5 MB — the Telnyx hosted-SMS per-file limit (STRICTER than porting's 10 MB;
// the file_upload action rejects larger documents, so the cap is enforced here
// before any Telnyx call).
const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

// Whole-request ceiling for the documents route: two 5 MB files + generous
// multipart overhead. Checked from Content-Length BEFORE formData() buffers
// the body (SPEC §10 DoS posture).
const MAX_DOCUMENTS_BODY_BYTES = 2 * MAX_DOCUMENT_BYTES + 1024 * 1024;

/** How long an order with both papers on file waits for the carrier. */
const PAPERS_ON_FILE_DAYS = 30;

/** The later of the order's own date and 30 days from when it was started. */
function expiryWithPapers(order: TextEnablementOrderRow): string | null {
  if (order.expires_at === null) return null;
  const withPapers =
    Date.parse(order.created_at) + PAPERS_ON_FILE_DAYS * 24 * 60 * 60 * 1000;
  return new Date(
    Math.max(withPapers, Date.parse(order.expires_at)),
  ).toISOString();
}

/** The upload window: before the carrier review starts, or after it rejects. */
function documentsUploadable(
  order: TextEnablementOrderRow,
  role: MemberRole,
): boolean {
  return orderActions(order.status, role).includes("upload_documents");
}

/**
 * PUT /v1/text-enablements/:id/documents — owner/admin: upload the signed LOA
 * and/or recent phone bill (multipart `loa` / `bill` file parts, at least one).
 * Mirrors the porting documents route (paid-first gate, upload to Telnyx
 * `POST /v2/documents` via the same helper, UUIDs stored on the order row) but
 * with the hosted-SMS 5 MB per-file cap.
 * PDF ONLY — stricter than porting, because the hosted-messaging file_upload
 * action both files feed is PDF-only. Once BOTH documents are on the row they
 * are attached to the hosted order (POST /v2/messaging_hosted_number_orders/
 * {id}/actions/file_upload — the hosted API takes files, not document ids);
 * when the hosted order does not exist yet (a failed create), the saga
 * attaches them on its next pass instead.
 */
textEnablementRoutes.put("/:id/documents", requireCapability("numbers.manage"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const companyId = c.get("companyId");
  const id = pathUuid(c, "id");
  const order = await loadOrder(db, companyId, id);
  if (!order) return errorResponse(c, "not_found", "No such text-enablement.");
  if (!documentsUploadable(order, c.get("role"))) {
    return errorResponse(
      c,
      "conflict",
      `This text-enablement is ${order.status}; documents can no longer be uploaded.`,
      { key: "apiRefusals.textEnablementCannotUpload" },
    );
  }
  // Paid-first (mirrors the porting documents route): the upload is a
  // Telnyx-committing action and must wait for an active subscription.
  const company = await fetchCompany(db, companyId);
  if (company.subscription_status !== "active") {
    return errorResponse(
      c,
      "subscription_inactive",
      "Documents can be uploaded once your subscription is active.",
    );
  }

  const limited = await orderRateLimit(c, env, "documents", companyId);
  if (limited) return limited;

  // Declared-size gate BEFORE formData() buffers the whole body (§10).
  assertBodyWithinLimit(c, MAX_DOCUMENTS_BODY_BYTES);

  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    return errorResponse(
      c,
      "validation_failed",
      "Expected multipart/form-data with loa and/or bill file parts.",
      { key: "apiRefusals.textEnablementUploadForm" },
    );
  }

  const patch: Record<string, unknown> = {};
  for (const field of ["loa", "bill"] as const) {
    const raw: unknown = form.get(field);
    if (raw === null || raw === undefined) continue;
    // A file part is a Blob/File (arrayBuffer + size + type); a plain text
    // field is a string. Duck-type rather than `instanceof File` (not a global
    // type in the Workers tsconfig, and FormDataEntryValue there is `string`).
    const file = raw as {
      arrayBuffer?: () => Promise<ArrayBuffer>;
      size?: number;
      type?: string;
      name?: string;
    };
    if (typeof raw === "string" || typeof file.arrayBuffer !== "function") {
      return errorResponse(
        c,
        "validation_failed",
        `${field} must be a file upload.`,
        { key: "apiRefusals.numberDocumentFileRequired", vars: { field } },
      );
    }
    const size = file.size ?? 0;
    if (size === 0 || size > MAX_DOCUMENT_BYTES) {
      return errorResponse(
        c,
        "validation_failed",
        `${field} must be a non-empty file under 5 MB (the carrier's hosted-SMS file limit).`,
        { key: "apiRefusals.numberDocumentSize", vars: { field, limit: "5" } },
      );
    }
    const contentType = file.type || "application/pdf";
    if (contentType !== "application/pdf") {
      return errorResponse(
        c,
        "validation_failed",
        `${field} must be a PDF (the carrier accepts only PDF for hosted-SMS documents).`,
        { key: "apiRefusals.textEnablementDocumentType", vars: { field } },
      );
    }
    const bytes = await file.arrayBuffer();
    // Same Documents-API machinery as porting; the bill is Telnyx's 'invoice'.
    const documentId = await uploadPortDocument(
      env,
      {
        file: bytes,
        filename: file.name || `${field}.pdf`,
        contentType,
      },
      field === "loa" ? "loa" : "invoice",
    );
    patch[
      field === "loa" ? "telnyx_loa_document_id" : "telnyx_bill_document_id"
    ] = documentId;
  }

  if (Object.keys(patch).length === 0) {
    return errorResponse(
      c,
      "validation_failed",
      "Provide a loa and/or bill file part.",
      { key: "apiRefusals.textEnablementUploadDocumentRequired" },
    );
  }

  if (
    (patch.telnyx_loa_document_id ?? order.telnyx_loa_document_id) &&
    (patch.telnyx_bill_document_id ?? order.telnyx_bill_document_id)
  ) {
    patch.expires_at = expiryWithPapers(order);
  }

  const { data, error } = await db
    .from("text_enablement_orders")
    .update(patch)
    .eq("id", id)
    .eq("company_id", companyId)
    .select(ORDER_COLUMNS);
  if (error) {
    throw new Error(`text_enablement_orders update failed: ${error.message}`);
  }
  const updated = (data?.[0] ?? null) as unknown as TextEnablementOrderRow | null;
  if (!updated) return errorResponse(c, "not_found", "No such text-enablement.");

  if (
    updated.telnyx_loa_document_id &&
    updated.telnyx_bill_document_id &&
    updated.telnyx_hosted_order_id
  ) {
    // Document ids are already persisted above, so a failure here (a 500)
    // loses nothing: a re-upload retries, and the saga re-attaches on any
    // action-required poll.
    await attachHostedOrderDocuments(env, updated);
  }
  return c.json(sanitize(updated, c.get("role")));
});

/**
 * POST /v1/text-enablements/:id/resubmit — owner/admin: try again after a
 * stall. Allowed from 'failed' (attempt budget exhausted or carrier-rejected)
 * or 'action-required' (documents fixed): clears last_error, returns the
 * attempt budget (attempts=0), moves the row back to 'pending' so the §11
 * reconcile cron polls it again, and re-runs the saga in the background.
 * A 'failed' order whose Telnyx hosted order exists is DEAD on the vendor side
 * (carrier_rejected et al. are terminal — Telnyx never re-reviews them), so
 * resubmit deletes it (404-tolerated) and clears the vendor ids: the saga's
 * create branch then makes a FRESH hosted order and re-attaches the
 * already-uploaded LOA/bill. Paid-first: resubmit is a Telnyx-committing
 * action → 402 while the subscription is not active. 409 conflict from any
 * status other than failed/action-required.
 * Lifetime budget (§10): each resubmit consumes one unit of the order's
 * durable resubmit_count (MAX_RESUBMITS; 409 conflict once spent). The cap is
 * intentionally NOT `attempts` — that is the saga's poll budget, which
 * resubmit resets; reusing it would let every resubmit refill the cap.
 * Consumed BEFORE any Telnyx side effect (fail-closed).
 */
textEnablementRoutes.post("/:id/resubmit", requireCapability("numbers.manage"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const companyId = c.get("companyId");
  const id = pathUuid(c, "id");
  const order = await loadOrder(db, companyId, id);
  if (!order) return errorResponse(c, "not_found", "No such text-enablement.");
  if (!orderActions(order.status, c.get("role")).includes("resubmit")) {
    return errorResponse(
      c,
      "conflict",
      `Only a failed or action-required text-enablement can be resubmitted (this one is ${order.status}).`,
      { key: "apiRefusals.textEnablementCannotResubmit" },
    );
  }
  const company = await fetchCompany(db, companyId);
  if (company.subscription_status !== "active") {
    return errorResponse(
      c,
      "subscription_inactive",
      "An active subscription is required to resubmit a text-enablement.",
    );
  }
  const limited = await orderRateLimit(c, env, "order", companyId);
  if (limited) return limited;
  const { data: live, error: liveError } = await db
    .from("phone_numbers")
    .select("id")
    .eq("number_e164", order.phone_e164)
    .in("status", ["active", "suspended"])
    .limit(1);
  if (liveError) {
    throw new Error(`phone_numbers lookup failed: ${liveError.message}`);
  }
  if ((live ?? []).length > 0 || (await findKeptNumber(db, order.phone_e164))) return numberInUse(c);
  const withinCap = await consumeResubmit(db, order);
  if (!withinCap) {
    return errorResponse(
      c,
      "conflict",
      "This order has been resubmitted too many times. Cancel it and start again, or contact support.",
      { key: "apiRefusals.textEnablementResubmitLimit" },
    );
  }

  const reset: Record<string, unknown> = {
    last_error: null,
    attempts: 0,
    status: "pending",
  };
  if (order.status === "failed" && order.telnyx_hosted_order_id) {
    // The dead order can't be revived — remove it on Telnyx and detach it so
    // resumeTextEnablement's create branch starts a fresh one. Null the
    // idempotency key too, so the fresh create mints a FRESH key rather than
    // replaying the just-deleted order (§4.3 backstop).
    await deleteHostedOrder(env, order.telnyx_hosted_order_id);
    reset.telnyx_hosted_order_id = null;
    reset.telnyx_hosted_number_id = null;
    reset.telnyx_order_idempotency_key = null;
  }

  const { data, error } = await db
    .from("text_enablement_orders")
    .update(reset)
    .eq("id", id)
    .eq("company_id", companyId)
    // Double-click lock: a losing concurrent resubmit finds the row already
    // flipped off its expected status and matches 0 rows (the saga lease is the
    // primary double-order guard; this just stops a second saga launch).
    .eq("status", order.status)
    .select(ORDER_COLUMNS);
  if (error) {
    throw new Error(`text_enablement_orders update failed: ${error.message}`);
  }
  const resetRow = (data?.[0] ?? null) as unknown as TextEnablementOrderRow | null;
  if (!resetRow) return errorResponse(c, "not_found", "No such text-enablement.");

  // Same background pattern as create: the saga never throws for step
  // failures (they land on the row for the reconcile cron).
  const saga = resumeTextEnablement(env, resetRow);
  const ctx = executionCtxOf(c);
  if (ctx) ctx.waitUntil(saga.then(() => undefined));
  else await saga;

  return c.json(sanitize(resetRow, c.get("role")));
});

const verificationRequestSchema = z.strictObject({
  verification_method: z.enum(["sms", "call"]),
});
const verificationSubmitSchema = z.strictObject({
  code: z.string().trim().min(1).max(16),
});

/** Lifetime cap on ownership-verification code sends per order (§10). */
export const MAX_VERIFICATION_REQUESTS = 10;
/** The same, for one number across every order a workspace makes for it. */
export const MAX_CODE_SENDS_PER_NUMBER = 20;
/** Code sends a workspace gets in one UTC day, across every number. */
export const MAX_CODE_SENDS_PER_DAY = 20;
/** Codes a workspace may try on one order, and on one number over all orders. */
export const MAX_CODE_CHECKS = 30;
export const MAX_CODE_CHECKS_PER_NUMBER = 60;
/** Lifetime cap on resubmits per order (§10). */
export const MAX_RESUBMITS = 5;

/** Take one unit of a code budget. False when any of its caps is spent. */
async function consumeCodeBudget(
  db: SupabaseClient,
  order: TextEnablementOrderRow,
  action: "send" | "check",
): Promise<boolean> {
  const ids = { p_order_id: order.id, p_company_id: order.company_id };
  const { data, error } =
    action === "send"
      ? await db.rpc("claim_text_enablement_code_send", {
          ...ids,
          p_order_cap: MAX_VERIFICATION_REQUESTS,
          p_number_cap: MAX_CODE_SENDS_PER_NUMBER,
          p_daily_cap: MAX_CODE_SENDS_PER_DAY,
        })
      : await db.rpc("claim_text_enablement_code_check", {
          ...ids,
          p_order_cap: MAX_CODE_CHECKS,
          p_number_cap: MAX_CODE_CHECKS_PER_NUMBER,
        });
  if (error) {
    throw new Error(`code ${action} budget failed: ${error.message}`);
  }
  return parseWith(z.boolean(), data);
}

function codeBudgetSpent(c: Context<AppEnv>): Response {
  return errorResponse(
    c,
    "conflict",
    "Too many tries to confirm this number. Try again tomorrow, or contact support if it still doesn't work.",
    { key: "apiRefusals.textEnablementVerificationLimit" },
  );
}

/**
 * Atomically consume one of the order's resubmits (bump_text_enablement_counter:
 * a read-check-increment here would race two concurrent requests past the cap).
 * Returns false when they are used up.
 */
async function consumeResubmit(
  db: SupabaseClient,
  order: TextEnablementOrderRow,
): Promise<boolean> {
  const { data, error } = await db.rpc("bump_text_enablement_counter", {
    p_order_id: order.id,
    p_company_id: order.company_id,
    p_counter: "resubmit_count",
    p_cap: MAX_RESUBMITS,
  });
  if (error) {
    throw new Error(`bump_text_enablement_counter failed: ${error.message}`);
  }
  return parseWith(z.object({ allowed: z.boolean() }), data).allowed;
}

/**
 * Per-number bound on the ownership-verification endpoints (SPEC §10 DoS
 * posture). Requesting a code makes Telnyx SMS or CALL the order's number — a
 * number the company has NOT yet proven it owns — and the verify endpoint
 * accepts code guesses, so without a bound these are a call/SMS-bombing and
 * code-brute-force primitive against an arbitrary victim landline. The limiter
 * (VERIFY_RATE_LIMITER, 3/min) is keyed on the WORKSPACE and the TARGET
 * number with a per-endpoint prefix, never the order id, so a
 * cancel-and-recreate cycle can never reset the budget.
 *
 * #576 (4) added the workspace half. Keyed on the number alone, the bucket
 * belonged to the victim rather than to the caller: a workspace walking a list
 * of landlines got a fresh 3/min for each one, so the limiter bounded how often
 * ONE person could be bothered and said nothing about how many people one
 * workspace could bother. Both halves are wanted — the number's bucket protects
 * the person, the workspace's bounds the sender. Absent binding (local dev/tests) → gate skipped,
 * exactly like SEND_RATE_LIMITER at the dispatch choke point. The limiter
 * bounds the RATE only; consumeCodeBudget bounds the total. The same action
 * also passes a workspace-wide limiter first (orderRateLimit), so moving to
 * another number does not start a new allowance.
 */
async function verificationRateLimit(
  c: Context<AppEnv>,
  env: Env,
  action: "send" | "check",
  companyId: string,
  phoneE164: string,
): Promise<Response | null> {
  const workspaceLimited = await orderRateLimit(c, env, action, companyId);
  if (workspaceLimited) return workspaceLimited;
  if (!env.VERIFY_RATE_LIMITER) return null;
  const { success } = await env.VERIFY_RATE_LIMITER.limit({
    key: `te-verify-${action}:${companyId}:${phoneE164}`,
  });
  if (success) return null;
  return errorResponse(
    c,
    "rate_limited",
    action === "send"
      ? "Too many verification codes requested for this number. Wait a minute and try again."
      : "Too many code attempts. Wait a minute and try again.",
  );
}

/** Verification needs a live Telnyx order that is still under review. */
function verificationGate(
  c: Context<AppEnv>,
  order: TextEnablementOrderRow,
): Response | null {
  if (!order.telnyx_hosted_order_id) {
    return errorResponse(
      c,
      "conflict",
      "The hosted-messaging order hasn't been created yet; verification isn't available until it exists.",
      { key: "apiRefusals.textEnablementVerificationUnavailable" },
    );
  }
  if (
    order.status !== "pending" &&
    order.status !== "action-required" &&
    order.status !== "in-progress"
  ) {
    return errorResponse(
      c,
      "conflict",
      `This text-enablement is ${order.status}; ownership verification no longer applies.`,
      { key: "apiRefusals.textEnablementCannotVerify" },
    );
  }
  return null;
}

/**
 * POST /v1/text-enablements/:id/verification-codes — owner/admin: ask Telnyx
 * to send a number-ownership verification code to the number (by 'sms' or a
 * voice 'call' — the owner still controls the line on their current carrier).
 * Spec-verified vendor endpoint:
 * POST /v2/messaging_hosted_number_orders/{id}/verification_codes. Each send
 * takes one unit of the code budget (409 conflict once spent). The budget is
 * consumed AFTER the rate limiter (a rate-limited request never burns it) and
 * BEFORE the Telnyx call (fail-closed: a Telnyx failure still counts).
 */
textEnablementRoutes.post(
  "/:id/verification-codes",
  requireCapability("numbers.manage"),
  async (c) => {
    const env = getEnv(c.env);
    const db = getDb(env);
    const id = pathUuid(c, "id");
    const body = await parseJsonBody(c, verificationRequestSchema);
    const order = await loadOrder(db, c.get("companyId"), id);
    if (!order) return errorResponse(c, "not_found", "No such text-enablement.");
    const gate = verificationGate(c, order);
    if (gate) return gate;
    const limited = await verificationRateLimit(
      c,
      env,
      "send",
      c.get("companyId"),
      order.phone_e164,
    );
    if (limited) return limited;
    if (!(await consumeCodeBudget(db, order, "send"))) return codeBudgetSpent(c);

    const { error } = await requestHostedVerificationCodes(
      env,
      order,
      body.verification_method,
    );
    if (error) {
      // Telnyx could not deliver a code this way (e.g. a landline can't
      // receive SMS) — surface it so the owner can try the other method.
      return errorResponse(
        c,
        "validation_failed",
        `The verification code couldn't be sent by ${body.verification_method}: ${error}`,
        { key: "apiRefusals.textEnablementCodeSendFailed" },
      );
    }
    return c.json({
      requested: true,
      verification_method: body.verification_method,
    });
  },
);

/**
 * POST /v1/text-enablements/:id/verification-codes/verify — owner/admin:
 * submit the code the owner received on the number. Spec-verified vendor
 * endpoint: POST /v2/messaging_hosted_number_orders/{id}/validation_codes.
 * 'verified' / 'already_verified' → 200; 'rejected' → 422.
 */
textEnablementRoutes.post(
  "/:id/verification-codes/verify",
  requireCapability("numbers.manage"),
  async (c) => {
    const env = getEnv(c.env);
    const db = getDb(env);
    const id = pathUuid(c, "id");
    const body = await parseJsonBody(c, verificationSubmitSchema);
    const order = await loadOrder(db, c.get("companyId"), id);
    if (!order) return errorResponse(c, "not_found", "No such text-enablement.");
    const gate = verificationGate(c, order);
    if (gate) return gate;
    const limited = await verificationRateLimit(
      c,
      env,
      "check",
      c.get("companyId"),
      order.phone_e164,
    );
    if (limited) return limited;

    if (!(await consumeCodeBudget(db, order, "check"))) return codeBudgetSpent(c);

    const outcome = await submitHostedVerificationCode(env, order, body.code);
    if (outcome === "rejected") {
      return errorResponse(
        c,
        "validation_failed",
        "That code didn't match. Request a new code and try again.",
        { key: "apiRefusals.textEnablementWrongCode" },
      );
    }
    const { error } = await db
      .from("text_enablement_orders")
      .update({
        ownership_verified_at: new Date().toISOString(),
        expires_at: null,
      })
      .eq("id", order.id)
      .eq("company_id", order.company_id);
    if (error) {
      throw new Error(`text_enablement_orders update failed: ${error.message}`);
    }
    return c.json({ verified: true });
  },
);

/**
 * POST /v1/text-enablements/:id/cancel — owner only: abandon a pending
 * enablement. 409 conflict if already completed/cancelled.
 */
textEnablementRoutes.post("/:id/cancel", requireCapability("workspace.own"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const id = pathUuid(c, "id");
  const order = await loadOrder(db, c.get("companyId"), id);
  if (!order) return errorResponse(c, "not_found", "No such text-enablement.");
  if (!orderActions(order.status, c.get("role")).includes("cancel")) {
    return errorResponse(
      c,
      "conflict",
      `This text-enablement is ${order.status} and can no longer be cancelled.`,
      { key: "apiRefusals.textEnablementCannotCancel" },
    );
  }
  const limited = await orderRateLimit(c, env, "order", order.company_id);
  if (limited) return limited;
  const updated = await cancelTextEnablement(env, order);
  return c.json(sanitize(updated, c.get("role")));
});
