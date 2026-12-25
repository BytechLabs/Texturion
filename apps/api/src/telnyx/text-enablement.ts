/**
 * Keep-your-number: TEXT-ENABLEMENT of an existing number (FEATURE-GAPS voice
 * wave, keep-your-number path B). The owner keeps VOICE on their current carrier
 * and Telnyx adds SMS to the number via a hosted-messaging order
 * (POST /v2/messaging_hosted_number_orders). This is the alternative to a full
 * port-in (path A, D16/PORTING) for owners who only want to text FROM their
 * advertised number without moving voice.
 *
 * Honest about timelines: a hosted-SMS order is carrier-reviewed (LOA + a recent
 * bill), typically a few business days, and messaging is not live until the
 * order reaches 'completed'. The state machine mirrors Telnyx's REAL order
 * status vocabulary (verified against team-telnyx/openapi,
 * MessagingHostedNumberOrder.status):
 *
 *   pending                        → pending
 *   provisioning, loa_file_successful → in-progress
 *   incomplete_documentation, loa_file_invalid,
 *   incorrect_billing_information  → action-required (fix + re-attach docs)
 *   carrier_rejected, ineligible_carrier,
 *   compliance_review_failed, failed → failed (raw status kept in last_error)
 *   deleted                        → cancelled
 *   successful                     → completed
 *
 * An UNKNOWN status keeps the row's current status (and warns) rather
 * than silently resetting to 'pending'.
 *
 * Number-ownership verification: the hosted-messaging API supports an optional
 * carrier verification step (spec-verified endpoints:
 * POST /v2/messaging_hosted_number_orders/{id}/verification_codes sends an
 * sms/call code to the number; POST .../validation_codes checks the code(s)).
 * {@link requestHostedVerificationCodes} / {@link submitHostedVerificationCode}
 * wrap them for the owner-facing routes. The row keeps one fact from it:
 * `ownership_verified_at`, which stops the order from expiring.
 *
 * The number itself is written to phone_numbers.number_e164 only when the
 * carrier completes the order (a trigger copies requested_number_e164 as the
 * row goes active). Until then the workspace holds a plan slot, not the number.
 *
 * The saga (mirrors the §4.3 number-provisioning saga discipline):
 *   S1  ensure the per-company messaging profile (reused: ensureMessagingProfile)
 *   S2  create the hosted-number order for the E.164, on the profile; persist
 *       telnyx_hosted_order_id IMMEDIATELY (crash-after-order protection).
 *       Skipped (with a clear last_error) while the subscription is not active
 *       — creating a NEW Telnyx order is a paid action; polling an EXISTING
 *       order is not and continues regardless.
 *   S2b attach the owner's LOA + recent bill to the order. The hosted API takes
 *       the FILES themselves (multipart loa/bill parts on POST
 *       /v2/messaging_hosted_number_orders/{id}/actions/file_upload), NOT
 *       document ids like porting's PATCH — so the documents (uploaded to
 *       POST /v2/documents by the route, ids on the row) are downloaded back
 *       from GET /v2/documents/{id}/download and re-posted to the order.
 *       Re-attached whenever Telnyx holds the order at 'action-required' with
 *       both docs on the row (self-healing for a failed attach).
 *   S3  poll/complete the order to 'completed' and flip the phone_numbers row to
 *       'active' (messaging live). Until then the number stays 'provisioning'.
 *
 * Cancel-race safety: every saga write carries `.neq(status,'cancelled')` so a
 * concurrent cancel/release can never be overwritten. When a write hits 0 rows
 * because the order was cancelled mid-flight, the saga converges instead of
 * throwing: it re-reads the row and — if a Telnyx order was JUST created (so
 * the cancel path's DELETE could not have seen it) — deletes that fresh Telnyx
 * order (404-tolerated). Likewise the number-activation write is guarded to
 * `status='provisioning'` so a released row can never flip back to 'active'.
 *
 * Attempt budget: a FAILED pass increments `attempts`; a successful pass resets
 * it to 0 (transient errors never permanently eat the budget). Exhausting
 * MAX_ENABLEMENT_ATTEMPTS lands the order at status='failed' with last_error
 * retained, visible to the owner (who can fix + resubmit), plus an error
 * report for the operator.
 *
 * The phone_numbers row (source='hosted') and text_enablement_orders row are
 * inserted by claim_text_enablement_slot BEFORE the saga runs (the atomic slot
 * claim, idempotent on the provisioning_key) — same insert-first idempotency the
 * provisioned/ported paths use.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { refuseAccountWide, TELNYX_TIMEOUT_MS, TelnyxApiError, telnyxRequest, telnyxUrl } from './client';
import type { TelnyxErrorItem } from './client';
import {
  ensureMessagingProfile,
  fetchProvisioningCompany,
} from "./provisioning";
import { getDb } from "../db";
import type { Env } from "../env";
import { pushNumberNotice } from "../notifications/number-notice";
import { captureException, workerEnv } from "../observability/capture";

export const MAX_ENABLEMENT_ATTEMPTS = 5;

/**
 * §4.3 double-order fail-safe (mirrors the numbers saga). The hosted-order create
 * is a paid, committing action, and resumeTextEnablement is re-entered by the
 * resubmit route AND the reconcile cron — with no lock, two concurrent passes
 * both POSTed messaging_hosted_number_orders and bought TWO carrier-reviewed
 * orders for one number. A per-row lease serializes them; a deterministic Telnyx
 * Idempotency-Key persisted before the POST collapses a crash-then-retry replay.
 */
const TEXT_ENABLEMENT_LEASE_SECONDS = 180;

/** Atomic per-row lease claim (claim_text_enablement_lease). Null = held elsewhere. */
async function claimTextEnablementLease(
  db: SupabaseClient,
  orderId: string,
): Promise<TextEnablementOrderRow | null> {
  const { data, error } = await db.rpc("claim_text_enablement_lease", {
    p_row_id: orderId,
    p_lease_seconds: TEXT_ENABLEMENT_LEASE_SECONDS,
  });
  if (error) {
    throw new Error(`claim_text_enablement_lease failed: ${error.message}`);
  }
  return data ?? null;
}

/** Release the lease at end-of-pass; the persisted order id / key guard re-entry. */
async function releaseTextEnablementLease(
  db: SupabaseClient,
  orderId: string,
): Promise<void> {
  const { error } = await db
    .from("text_enablement_orders")
    .update({ provisioning_lease_until: null })
    .eq("id", orderId);
  // Best-effort: a failed release just means the lease expires on its own.
  if (error) {
    void captureException(
      workerEnv(),
      new Error(`text-enablement lease release failed: ${error.message}`),
      { source: "api" },
    );
  }
}

/** COALESCE-claim the deterministic Telnyx Idempotency-Key for this order's create. */
async function claimTextEnablementOrderKey(
  db: SupabaseClient,
  orderId: string,
): Promise<string> {
  const { data, error } = await db.rpc("claim_text_enablement_order_key", {
    p_row_id: orderId,
  });
  if (error) {
    throw new Error(`claim_text_enablement_order_key failed: ${error.message}`);
  }
  if (typeof data !== "string" || data.length === 0) {
    throw new Error("claim_text_enablement_order_key returned no key");
  }
  return data;
}

export interface TextEnablementOrderRow {
  id: string;
  company_id: string;
  phone_number_id: string;
  phone_e164: string;
  country: string;
  provisioning_key: string;
  telnyx_hosted_order_id: string | null;
  telnyx_hosted_number_id: string | null;
  telnyx_loa_document_id: string | null;
  telnyx_bill_document_id: string | null;
  status:
    | "pending"
    | "action-required"
    | "in-progress"
    | "completed"
    | "failed"
    | "cancelled";
  last_error: string | null;
  attempts: number;
  /**
   * Lifetime count of ownership-verification code SENDS for this order — the
   * durable security cap behind POST /:id/verification-codes (the per-number
   * VERIFY_RATE_LIMITER bounds the rate; this bounds the lifetime). Distinct
   * from `attempts` (the saga's poll budget, reset by resubmit).
   */
  verification_requests: number;
  /** Lifetime count of resubmits for this order (route-capped, never reset). */
  resubmit_count: number;
  /** When the workspace confirmed the number with a code sent to it. */
  ownership_verified_at: string | null;
  /** When an unconfirmed order ends. Null once confirmed or accepted by the carrier. */
  expires_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at?: string;
}

export const ORDER_COLUMNS =
  "id,company_id,phone_number_id,phone_e164,country,provisioning_key," +
  "telnyx_hosted_order_id,telnyx_hosted_number_id,telnyx_loa_document_id," +
  "telnyx_bill_document_id,status,last_error,attempts,verification_requests," +
  "resubmit_count,ownership_verified_at,expires_at,completed_at,cancelled_at," +
  "created_at,updated_at";

// Telnyx hosted-order response shapes (only fields we read).
interface HostedOrderResponse {
  data?: {
    id?: string;
    status?: string;
    phone_numbers?: { id?: string; phone_number?: string }[];
  };
}

/**
 * Map a Telnyx hosted-order status onto our local enum. The input vocabulary
 * is the REAL MessagingHostedNumberOrder.status enum from the Telnyx OpenAPI
 * spec (see the module header) — an unknown value keeps the row's CURRENT
 * status (never a silent reset to 'pending') and warns with the raw
 * value so new vendor statuses surface to the operator.
 */
export function mapHostedStatus(
  raw: string | undefined,
  current: TextEnablementOrderRow["status"],
): TextEnablementOrderRow["status"] {
  switch ((raw ?? "").toLowerCase()) {
    case "successful": {
      return "completed";
    }
    case "pending": {
      return "pending";
    }
    case "provisioning":
    case "loa_file_successful": {
      return "in-progress";
    }
    case "incomplete_documentation":
    case "loa_file_invalid":
    case "incorrect_billing_information": {
      return "action-required";
    }
    case "carrier_rejected":
    case "ineligible_carrier":
    case "compliance_review_failed":
    case "failed": {
      return "failed";
    }
    case "deleted": {
      return "cancelled";
    }
    default: {
      void captureException(
        workerEnv(),
        `unknown Telnyx hosted-order status ${JSON.stringify(raw ?? null)} — keeping '${current}'`,
        { source: "api", level: "warning" },
      );
      return current;
    }
  }
}

/** Owner-visible copy for the terminal Telnyx failure statuses. */
const HOSTED_FAILURE_COPY: Record<string, string> = {
  carrier_rejected: "Carrier rejected the hosted-messaging order",
  ineligible_carrier: "This number's carrier doesn't support hosted messaging",
  compliance_review_failed:
    "The hosted-messaging order failed compliance review",
  failed: "The hosted-messaging order failed",
};

/** last_error for a 'failed' mapping — keeps the RAW Telnyx status visible. */
function hostedFailureError(raw: string | undefined): string {
  const key = (raw ?? "").toLowerCase();
  const copy = HOSTED_FAILURE_COPY[key] ?? "The hosted-messaging order failed";
  return `${copy} (Telnyx status: ${key || "unknown"})`;
}

async function readOrder(
  db: SupabaseClient,
  orderId: string,
): Promise<TextEnablementOrderRow> {
  const { data, error } = await db
    .from("text_enablement_orders")
    .select(ORDER_COLUMNS)
    .eq("id", orderId)
    .limit(1);
  if (error) {
    throw new Error(`text_enablement_orders lookup failed: ${error.message}`);
  }
  const row = (data?.[0] ?? null) as unknown as TextEnablementOrderRow | null;
  if (!row) throw new Error(`text_enablement_orders row ${orderId} vanished`);
  return row;
}

/** Unguarded write — cancel's own use only (it is the writer of 'cancelled'). */
async function updateOrder(
  db: SupabaseClient,
  orderId: string,
  patch: Record<string, unknown>,
): Promise<TextEnablementOrderRow> {
  const { data, error } = await db
    .from("text_enablement_orders")
    .update(patch)
    .eq("id", orderId)
    .select(ORDER_COLUMNS);
  if (error) {
    throw new Error(`text_enablement_orders update failed: ${error.message}`);
  }
  const row = (data?.[0] ?? null) as unknown as TextEnablementOrderRow | null;
  if (!row) throw new Error(`text_enablement_orders row ${orderId} vanished`);
  return row;
}

/**
 * Saga-side guarded write: never overwrite a cancel that landed mid-flight
 * (`.neq(status,'cancelled')`). On 0 rows the order was cancelled between the
 * saga's read and this write — re-read and converge: when a Telnyx order was
 * JUST created (`justCreatedTelnyxOrderId`), the concurrent cancel's DELETE
 * could not have seen it, so delete it here (404-tolerated); then return the
 * cancelled row instead of throwing.
 */
async function updateOrderUnlessCancelled(
  env: Env,
  db: SupabaseClient,
  orderId: string,
  patch: Record<string, unknown>,
  justCreatedTelnyxOrderId?: string,
): Promise<TextEnablementOrderRow> {
  const { data, error } = await db
    .from("text_enablement_orders")
    .update(patch)
    .eq("id", orderId)
    .neq("status", "cancelled")
    .select(ORDER_COLUMNS);
  if (error) {
    throw new Error(`text_enablement_orders update failed: ${error.message}`);
  }
  const row = (data?.[0] ?? null) as unknown as TextEnablementOrderRow | null;
  if (row) return row;
  const current = await readOrder(db, orderId);
  if (current.status === "cancelled" && justCreatedTelnyxOrderId) {
    await deleteHostedOrder(env, justCreatedTelnyxOrderId);
  }
  return current;
}

const NUMBER_IN_USE_ERROR =
  "This number is already in service on Loonext, so texting couldn't be added here. Contact support if it's yours.";

/**
 * Flip the linked phone_numbers row to active once messaging is live. Guarded
 * to `status='provisioning'` so a row released by a concurrent cancel can
 * NEVER flip back to 'active'. 'skipped' = 0 rows and the row is not already
 * active: the caller must then skip completion and leave the order for the
 * cancel/release path to converge. 'number_in_use' = the number went live on
 * another row first.
 */
async function activateHostedNumber(
  db: SupabaseClient,
  order: TextEnablementOrderRow,
): Promise<"active" | "skipped" | "number_in_use"> {
  const { data, error } = await db
    .from("phone_numbers")
    .update({ status: "active", last_provision_error: null })
    .eq("id", order.phone_number_id)
    .eq("company_id", order.company_id)
    .eq("status", "provisioning")
    .select("id");
  if (error?.code === "23505") return "number_in_use";
  if (error) {
    throw new Error(`hosted number activate failed: ${error.message}`);
  }
  if ((data ?? []).length > 0) return "active";
  // 0 rows — the number left 'provisioning' out of band. Only an ALREADY
  // ACTIVE row (an earlier completed pass whose order write failed) may
  // proceed idempotently; a released/suspended row must never flip back.
  const { data: reread, error: rereadError } = await db
    .from("phone_numbers")
    .select("status")
    .eq("id", order.phone_number_id)
    .limit(1);
  if (rereadError) {
    throw new Error(`phone_numbers lookup failed: ${rereadError.message}`);
  }
  return (reread?.[0] as { status?: string } | undefined)?.status === "active"
    ? "active"
    : "skipped";
}

/** Activate the number and say what the order row should record. */
async function finishHostedOrder(
  env: Env,
  db: SupabaseClient,
  order: TextEnablementOrderRow,
  patch: Record<string, unknown>,
): Promise<TextEnablementPassResult> {
  const activation = await activateHostedNumber(db, order);
  // The number row left 'provisioning' out of band (released by a concurrent
  // cancel/release): that path owns convergence of the order row.
  if (activation === "skipped") return { kind: "reread" };
  if (activation === "number_in_use") {
    void captureException(
      env,
      `text-enablement order ${order.id} completed for a number that is live on another row`,
      { source: "api" },
    );
    return {
      kind: "update",
      patch: { ...patch, status: "failed", last_error: NUMBER_IN_USE_ERROR },
    };
  }
  return {
    kind: "update",
    patch: {
      ...patch,
      status: "completed",
      completed_at: new Date().toISOString(),
    },
  };
}

/** Release the linked provisioning row (never leave a dangling slot). */
async function releaseHostedPhoneRow(
  db: SupabaseClient,
  order: TextEnablementOrderRow,
): Promise<void> {
  const { error } = await db
    .from("phone_numbers")
    .update({ status: "released", released_at: new Date().toISOString() })
    .eq("id", order.phone_number_id)
    .eq("company_id", order.company_id)
    .neq("status", "released");
  if (error) {
    throw new Error(`hosted number release failed: ${error.message}`);
  }
}

/**
 * DELETE a Telnyx hosted-messaging order, tolerating a 404 (already gone).
 * DELETE is the documented cancel ("delete a messaging hosted number order and
 * all associated phone numbers") — the hosted-messaging API has no
 * /actions/cancel. Reused by cancel, the cancel-race convergence, and the
 * resubmit path (which deletes a dead order before creating a fresh one).
 */
export async function deleteHostedOrder(
  env: Env,
  telnyxHostedOrderId: string,
): Promise<void> {
  try {
    await telnyxRequest(env, {
      method: "DELETE",
      path: `/v2/messaging_hosted_number_orders/${telnyxHostedOrderId}`,
    });
  } catch (error) {
    if (!(error instanceof TelnyxApiError && error.status === 404)) {
      throw error;
    }
  }
}

/** Build a TelnyxApiError from a raw (non-JSON-client) response, like client.ts does. */
async function telnyxApiErrorFrom(
  response: Response,
  label: string,
): Promise<TelnyxApiError> {
  let errors: TelnyxErrorItem[] = [];
  try {
    const parsed = await response.json<{ errors?: unknown }>();
    if (Array.isArray(parsed.errors)) {
      errors = parsed.errors.filter(
        (item): item is TelnyxErrorItem =>
          item !== null && typeof item === "object",
      );
    }
  } catch {
    // Non-JSON error body — status alone still identifies the failure.
  }
  return new TelnyxApiError(response.status, errors, label);
}

/**
 * Fetch a stored document's bytes (GET /v2/documents/{id}/download). Raw fetch
 * rather than telnyxRequest because the response is the file, not JSON.
 */
async function downloadTelnyxDocument(
  env: Env,
  documentId: string,
): Promise<ArrayBuffer> {
  const path = `/v2/documents/${documentId}/download`;
  const label = `GET ${path}`;
  refuseAccountWide(env, path, label);
  const response = await fetch(
    telnyxUrl(env, path).toString(),
    {
      headers: { Authorization: `Bearer ${env.TELNYX_API_KEY}` },
      signal: AbortSignal.timeout(TELNYX_TIMEOUT_MS),
    },
  );
  if (!response.ok) throw await telnyxApiErrorFrom(response, label);
  return response.arrayBuffer();
}

/**
 * S2b — attach the LOA + bill to the Telnyx hosted order. Unlike porting
 * (document ids in the order PATCH), the hosted-messaging API wants the files
 * themselves: multipart `loa` + `bill` PDF parts on
 * `POST /v2/messaging_hosted_number_orders/{id}/actions/file_upload`. The two
 * documents live in Telnyx's Documents API (uploaded by the route, ids on the
 * row), so they are downloaded back and re-posted. Idempotent — re-attaching
 * replaces the files on the order. Raw fetch because telnyxUpload carries a
 * single `file` part; this action needs two named binary parts.
 */
export async function attachHostedOrderDocuments(
  env: Env,
  order: TextEnablementOrderRow,
): Promise<void> {
  if (!order.telnyx_hosted_order_id) {
    throw new Error("cannot attach documents: no telnyx_hosted_order_id");
  }
  if (!order.telnyx_loa_document_id || !order.telnyx_bill_document_id) {
    throw new Error(
      "cannot attach documents: both the LOA and bill must be uploaded first",
    );
  }
  const [loa, bill] = await Promise.all([
    downloadTelnyxDocument(env, order.telnyx_loa_document_id),
    downloadTelnyxDocument(env, order.telnyx_bill_document_id),
  ]);
  const form = new FormData();
  // Plain filenames — Telnyx rejects special characters in hosted-doc names.
  form.append("loa", new Blob([loa], { type: "application/pdf" }), "loa.pdf");
  form.append("bill", new Blob([bill], { type: "application/pdf" }), "bill.pdf");
  const path = `/v2/messaging_hosted_number_orders/${order.telnyx_hosted_order_id}/actions/file_upload`;
  refuseAccountWide(env, path, `POST ${path}`);
  const response = await fetch(telnyxUrl(env, path).toString(), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.TELNYX_API_KEY}`,
      Accept: "application/json",
      // No Content-Type: fetch sets multipart/form-data + boundary.
    },
    body: form,
    signal: AbortSignal.timeout(TELNYX_TIMEOUT_MS),
  });
  if (!response.ok) throw await telnyxApiErrorFrom(response, `POST ${path}`);
}

export type HostedVerificationMethod = "sms" | "call";
export type HostedValidationOutcome =
  | "verified"
  | "rejected"
  | "already_verified";

interface VerificationCodesResponse {
  data?: {
    phone_number?: string;
    verification_code_id?: string;
    type?: string;
    error?: string;
  }[];
}

interface ValidationCodesResponse {
  data?: {
    order_id?: string;
    phone_numbers?: { phone_number?: string; status?: string }[];
  };
}

/**
 * Number-ownership verification, step 1: ask Telnyx to send a verification
 * code to the number being hosted (sms or a voice call — the owner still
 * controls the line on their current carrier). Spec-verified endpoint:
 * POST /v2/messaging_hosted_number_orders/{id}/verification_codes. Returns the
 * per-number error Telnyx reported (e.g. a landline that can't receive SMS),
 * or null when the code was sent. No local state — the Telnyx order is the
 * source of truth for verification.
 */
export async function requestHostedVerificationCodes(
  env: Env,
  order: TextEnablementOrderRow,
  method: HostedVerificationMethod,
): Promise<{ error: string | null }> {
  if (!order.telnyx_hosted_order_id) {
    throw new Error(
      "cannot request verification codes: no telnyx_hosted_order_id",
    );
  }
  const response = await telnyxRequest<VerificationCodesResponse>(env, {
    method: "POST",
    path: `/v2/messaging_hosted_number_orders/${order.telnyx_hosted_order_id}/verification_codes`,
    body: { phone_numbers: [order.phone_e164], verification_method: method },
  });
  const entry =
    (response.data ?? []).find(
      (item) => item.phone_number === order.phone_e164,
    ) ??
    response.data?.[0] ??
    null;
  return { error: entry?.error ?? null };
}

/**
 * Number-ownership verification, step 2: check the code the owner received.
 * Spec-verified endpoint:
 * POST /v2/messaging_hosted_number_orders/{id}/validation_codes. Returns
 * Telnyx's per-number outcome ('verified' | 'rejected' | 'already_verified').
 */
export async function submitHostedVerificationCode(
  env: Env,
  order: TextEnablementOrderRow,
  code: string,
): Promise<HostedValidationOutcome> {
  if (!order.telnyx_hosted_order_id) {
    throw new Error(
      "cannot validate a verification code: no telnyx_hosted_order_id",
    );
  }
  const response = await telnyxRequest<ValidationCodesResponse>(env, {
    method: "POST",
    path: `/v2/messaging_hosted_number_orders/${order.telnyx_hosted_order_id}/validation_codes`,
    body: {
      verification_codes: [{ phone_number: order.phone_e164, code }],
    },
  });
  const entry =
    (response.data?.phone_numbers ?? []).find(
      (item) => item.phone_number === order.phone_e164,
    ) ??
    response.data?.phone_numbers?.[0] ??
    null;
  const status = entry?.status;
  if (
    status === "verified" ||
    status === "rejected" ||
    status === "already_verified"
  ) {
    return status;
  }
  throw new Error(
    `hosted-order code validation returned no outcome for ${order.phone_e164}`,
  );
}

type TextEnablementPassResult =
  | { kind: "return"; order: TextEnablementOrderRow }
  | { kind: "reread" }
  | { kind: "update"; patch: Record<string, unknown> };

/**
 * S2+S3 for one order: create the hosted order (persist id first), attach the
 * documents when both are on the row, then read the order status. On
 * 'completed' activate the number. Record step failures for reconciliation.
 * Hold the lease through the final read or write, whose failures propagate.
 * Cancel-guarded writes let a concurrent cancellation win.
 */
export async function resumeTextEnablement(
  env: Env,
  initialOrder: TextEnablementOrderRow,
): Promise<TextEnablementOrderRow> {
  const db = getDb(env);

  // §4.3 double-order fail-safe: claim the per-row lease at the single chokepoint
  // both the resubmit route and the reconcile cron funnel through. Exactly one
  // execution runs the saga; the rest return the order untouched — so ONE hosted
  // number never places TWO carrier-reviewed orders. Released at end-of-pass; a
  // crash mid-lease is healed by expiry + the persisted order id / idempotency key.
  const leased = await claimTextEnablementLease(db, initialOrder.id);
  if (!leased) return initialOrder;

  try {
    const result = await runTextEnablementPass(env, db, leased);
    if (result.kind === "return") return result.order;
    if (result.kind === "reread") return await readOrder(db, leased.id);
    const updated = await updateOrderUnlessCancelled(env, db, leased.id, result.patch);
    if (updated.status === "failed" && leased.status !== "failed") {
      await pushNumberNotice(env, db, {
        companyId: updated.company_id,
        kind: "textingFailed",
        number: updated.phone_e164,
      });
    }
    return updated;
  } finally {
    await releaseTextEnablementLease(db, leased.id);
  }
}

async function runTextEnablementPass(
  env: Env,
  db: SupabaseClient,
  initialOrder: TextEnablementOrderRow,
): Promise<TextEnablementPassResult> {
  let order = initialOrder;
  try {
    const company = await fetchProvisioningCompany(db, order.company_id);

    // S2: create the hosted-messaging order (once). Persist the order id
    // immediately so a crash after create is recoverable, never a double-order.
    const orderId = order.telnyx_hosted_order_id;
    if (!orderId) {
      // Paid-first: creating a NEW Telnyx order is a committing action and
      // waits for an active subscription (polling an EXISTING order does not).
      // Not a failure — no attempt consumed; the reconcile cron retries after
      // billing is restored.
      if (company.subscription_status !== "active") {
        return {
          kind: "update",
          patch: {
            last_error:
              "Subscription is not active; the hosted-messaging order will be created once billing is restored.",
          },
        };
      }
      const profileId = await ensureMessagingProfile(env, db, company);
      // Deterministic key persisted BEFORE the POST — a crash-then-retry replays
      // THIS order rather than buying a second (the lease's cross-isolate backstop).
      const idempotencyKey = await claimTextEnablementOrderKey(db, order.id);
      const created = await telnyxRequest<HostedOrderResponse>(env, {
        method: "POST",
        path: "/v2/messaging_hosted_number_orders",
        idempotencyKey,
        body: {
          messaging_profile_id: profileId,
          phone_numbers: [order.phone_e164],
        },
      });
      const createdId = created.data?.id ?? null;
      if (!createdId) {
        throw new Error("hosted-number order create returned no id");
      }
      const createdStatus = mapHostedStatus(created.data?.status, order.status);
      const alreadyComplete = createdStatus === "completed";
      order = await updateOrderUnlessCancelled(
        env,
        db,
        order.id,
        {
          telnyx_hosted_order_id: createdId,
          telnyx_hosted_number_id: created.data?.phone_numbers?.[0]?.id ?? null,
          // 'completed' is written only after the number is live.
          status: alreadyComplete ? "in-progress" : createdStatus,
          // A successful pass returns the attempt budget.
          attempts: 0,
          last_error:
            createdStatus === "failed"
              ? hostedFailureError(created.data?.status)
              : null,
        },
        createdId,
      );
      // Cancelled mid-flight: the guarded write converged (fresh Telnyx order
      // deleted) — return the cancelled row untouched.
      if (order.status === "cancelled") return { kind: "return", order };
      // S2b: documents uploaded before the order existed (an earlier create
      // failed) — attach them now the order is real (unless it is already dead).
      if (
        order.status !== "failed" &&
        order.telnyx_loa_document_id &&
        order.telnyx_bill_document_id
      ) {
        await attachHostedOrderDocuments(env, order);
      }
      // A synchronously-successful create can already be complete.
      if (alreadyComplete) {
        return await finishHostedOrder(env, db, order, { expires_at: null });
      }
      return { kind: "return", order };
    }

    // S3: poll the existing order; complete when the carrier finishes.
    const fetched = await telnyxRequest<HostedOrderResponse>(env, {
      method: "GET",
      path: `/v2/messaging_hosted_number_orders/${orderId}`,
    });
    const rawStatus = fetched.data?.status;
    const status = mapHostedStatus(rawStatus, order.status);
    if (status === "cancelled") {
      // Telnyx reports the order 'deleted' (our cancel/release, or a portal-
      // side delete) — converge like cancel: free the slot, mark cancelled.
      await releaseHostedPhoneRow(db, order);
      return {
        kind: "update",
        patch: { status: "cancelled", cancelled_at: new Date().toISOString() },
      };
    }
    // Telnyx holds an order at action-required while the LOA/bill are missing
    // or invalid (incomplete_documentation / loa_file_invalid /
    // incorrect_billing_information); when both docs are already on the row,
    // (re-)attach — self-healing for an attach that failed on an earlier pass
    // or documents the carrier bounced.
    if (
      status === "action-required" &&
      order.telnyx_loa_document_id &&
      order.telnyx_bill_document_id
    ) {
      await attachHostedOrderDocuments(env, order);
    }
    const patch: Record<string, unknown> = {
      status,
      // A successful poll resets the budget — only FAILED passes consume it.
      attempts: 0,
      // A terminal carrier failure keeps the RAW Telnyx status visible to the
      // owner; every other status clears the stale error.
      last_error: status === "failed" ? hostedFailureError(rawStatus) : null,
    };
    // Backfill the hosted-number id if the create response lacked it (needed
    // to delete the hosted number on release once the order completes).
    const polledNumberId = fetched.data?.phone_numbers?.[0]?.id ?? null;
    if (!order.telnyx_hosted_number_id && polledNumberId) {
      patch.telnyx_hosted_number_id = polledNumberId;
    }
    // The carrier accepted the paperwork, so the order no longer runs out.
    if (status === "in-progress" || status === "completed") {
      patch.expires_at = null;
    }
    if (status === "completed") {
      return await finishHostedOrder(env, db, order, patch);
    }
    return { kind: "update", patch };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    void captureException(env, error, { source: "api" });
    const attempts = order.attempts + 1;
    const patch: Record<string, unknown> = {
      last_error: message.slice(0, 2000),
      attempts,
    };
    if (attempts >= MAX_ENABLEMENT_ATTEMPTS) {
      // The stall must be VISIBLE to the owner, not only an error report: the
      // order lands 'failed' with last_error retained (resubmit resets both).
      patch.status = "failed";
      void captureException(
        env,
        `text-enablement exhausted ${attempts} attempts for order ${order.id}`,
        { source: "api" },
      );
    }
    return { kind: "update", patch };
  }
}

/**
 * §11-style reconcile for hosted text-enablement orders (webhooks/polling): poll
 * every non-terminal order under the attempt budget and advance it. Idempotent;
 * safe to run on a cron. Returns a small summary.
 */
export async function reconcileTextEnablement(
  env: Env,
): Promise<{ polled: number; completed: number; expired: number }> {
  const db = getDb(env);
  const summary = { polled: 0, completed: 0, expired: 0 };
  const { data, error } = await db
    .from("text_enablement_orders")
    .select(ORDER_COLUMNS)
    .in("status", ["pending", "action-required", "in-progress"]);
  if (error) {
    throw new Error(`text_enablement_orders lookup failed: ${error.message}`);
  }
  for (const order of (data ?? []) as unknown as TextEnablementOrderRow[]) {
    if (order.attempts >= MAX_ENABLEMENT_ATTEMPTS) continue;
    summary.polled += 1;
    const result = await resumeTextEnablement(env, order);
    if (result.status === "completed") summary.completed += 1;
  }
  // After the poll, which clears the date on orders the carrier has accepted.
  summary.expired = await expireTextEnablementOrders(env);
  return summary;
}

const EXPIRED_ORDER_MESSAGE =
  "This request ended because the number wasn't confirmed in time. You can start again whenever you're ready.";

/**
 * Cancel unconfirmed orders that have run out. With `asking`, also end other
 * workspaces' orders for that number that are a day old with no papers and no
 * confirmation, so a request nobody is following up gives way.
 */
export async function expireTextEnablementOrders(
  env: Env,
  asking?: { phoneE164: string; companyId: string },
): Promise<number> {
  const db = getDb(env);
  const { data: ids, error } = await db.rpc("lapsed_text_enablement_orders", {
    p_phone_e164: asking?.phoneE164 ?? null,
    p_company_id: asking?.companyId ?? null,
  });
  if (error) {
    throw new Error(`lapsed_text_enablement_orders failed: ${error.message}`);
  }
  let expired = 0;
  for (const id of (ids ?? []) as string[]) {
    try {
      const order = await readOrder(db, id);
      if (order.ownership_verified_at || order.status === "cancelled") continue;
      await cancelTextEnablement(env, order, EXPIRED_ORDER_MESSAGE);
      expired += 1;
    } catch (error_) {
      // One order the carrier won't let go of must not hold up the others.
      void captureException(env, error_, { source: "api" });
    }
  }
  return expired;
}

/**
 * Cancel a pending text-enablement order: ask Telnyx to cancel the hosted order
 * (DELETE, tolerating a 404), release the still-provisioning phone_numbers row,
 * and mark the order cancelled. Used by the abandon path; releaseNumberRow's
 * hosted branch converges the same way (same DELETE, re-issued there to avoid a
 * module cycle with provisioning.ts).
 */
export async function cancelTextEnablement(
  env: Env,
  order: TextEnablementOrderRow,
  reason?: string,
): Promise<TextEnablementOrderRow> {
  const db = getDb(env);
  if (order.telnyx_hosted_order_id) {
    await deleteHostedOrder(env, order.telnyx_hosted_order_id);
  }
  // Release the provisioning number row (never leave a dangling slot).
  await releaseHostedPhoneRow(db, order);
  return updateOrder(db, order.id, {
    status: "cancelled",
    cancelled_at: new Date().toISOString(),
    ...(reason ? { last_error: reason } : {}),
  });
}
