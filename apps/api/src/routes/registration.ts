import type { SupabaseClient } from "@supabase/supabase-js";
import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from "zod";

import { requireCapability } from "../auth/company";
import { owesUsRegistration, registrationDraftComplete } from '../billing/registration-draft';
import type { RegistrationRow as DraftGateRow } from '../billing/registration-draft';
import { idempotencyKey } from "../billing/idempotency";
import { hasLiveSubscription } from '../billing/plans';
import type { LocalSubscriptionStatus } from '../billing/plans';
import { getStripe } from "../billing/stripe";
import type { AppEnv, MemberRole } from "../context";
import { getDb } from "../db";
import { getEnv } from '../env';
import type { Env } from '../env';
import { stateMachines } from "@loonext/shared";
import { ApiError, errorResponse } from "../http/errors";
import { parseJsonBody, parseWith } from "./core/http";
import { TelnyxApiError } from "../telnyx/client";
import { fetchRegistrationRows, refreshBrandFromRemote, submitRegistration, triggerBrandOtp, verifyBrandOtp } from '../telnyx/registration';
import type { RegistrationRow } from '../telnyx/registration';
import {
  brandDraftSchema,
  campaignDraftSchema,
  isSoleProprietorDraft,
  refuseWrongBrandDetails,
} from "../telnyx/wizard";
import { captureException, reportHandledFailure } from "../observability/capture";

/**
 * Registration routes (SPEC §7 route table, §4.2, §4.4). Mounted by the
 * integration layer under `/v1/registration`, behind the /v1 middleware chain
 * (JWT + company context). Roles per the §10 matrix: read = any member;
 * wizard writes/submission/OTP = owner or admin; enable-us = owner only.
 */
export const registrationRoutes = new Hono<AppEnv>();

interface RegistrationCompanyRow {
  id: string;
  name: string;
  country: string;
  us_texting_enabled: boolean;
  subscription_status: string;
  stripe_customer_id: string | null;
  registration_fee_paid_at: string | null;
}

async function fetchCompanyRow(
  db: SupabaseClient,
  companyId: string,
): Promise<RegistrationCompanyRow> {
  const { data, error } = await db
    .from("companies")
    .select(
      "id,name,country,us_texting_enabled,subscription_status," +
        "stripe_customer_id,registration_fee_paid_at",
    )
    .eq("id", companyId)
    // Match usage.ts + the billing jobs: a soft-deleted company is not_found
    // here rather than an actionable registration/billing target.
    .is("deleted_at", null)
    .limit(1);
  if (error) throw new Error(`companies lookup failed: ${error.message}`);
  const row = (data?.[0] ?? null) as unknown as RegistrationCompanyRow | null;
  if (!row) throw new ApiError("not_found", "Company not found.");
  return row;
}

/**
 * SPEC §7: GET returns "brand + campaign rows (status, rejection_reason,
 * timestamps)". The wizard `data` (which carries the full EIN/BN — SPEC §10)
 * is included only for owner/admin, who edit the wizard.
 */
function sanitizeRow(
  row: RegistrationRow | null,
  role: MemberRole,
): Record<string, unknown> | null {
  if (!row) return null;
  const data = { ...row.data };
  if (row.kind === "brand" && row.sole_proprietor) delete data.ein;
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    sole_proprietor: row.sole_proprietor,
    rejection_reason: row.rejection_reason,
    submission_count: row.submission_count,
    submitted_at: row.submitted_at,
    approved_at: row.approved_at,
    rejected_at: row.rejected_at,
    deactivated_at: row.deactivated_at,
    // #722: what this member may do to the row now, from the shared machine.
    allowed_actions: stateMachines.allowedActions(
      stateMachines.registrationMachine,
      row.status,
      role,
    ),
    ...(role === "owner" || role === "admin" ? { data } : {}),
  };
}

async function registrationResponse(
  db: SupabaseClient,
  companyId: string,
  role: MemberRole,
): Promise<Record<string, unknown>> {
  const { brand, campaign } = await fetchRegistrationRows(db, companyId);
  return {
    brand: sanitizeRow(brand, role),
    campaign: sanitizeRow(campaign, role),
  };
}

/** GET /v1/registration — any member. */
registrationRoutes.get("/", async (c) => {
  const db = getDb(getEnv(c.env));
  return c.json(
    await registrationResponse(db, c.get("companyId"), c.get("role")),
  );
});

const wizardBodySchema = z
  .strictObject({
    brand: brandDraftSchema.optional(),
    campaign: campaignDraftSchema.optional(),
  })
  .refine((body) => body.brand !== undefined || body.campaign !== undefined, {
    error: "Provide brand and/or campaign wizard data.",
  });

/**
 * Editable statuses: `draft` (pre-submission) and `rejected` (fix-and-
 * resubmit, §4.4 R4). Submitted/pending/approved rows are immutable from the
 * wizard — 409.
 */
function assertEditable(
  row: RegistrationRow | null,
  what: string,
  role: MemberRole,
): void {
  if (
    row &&
    !stateMachines
      .allowedActions(
        stateMachines.registrationMachine,
        row.status,
        role,
      )
      .includes("edit")
  ) {
    throw new ApiError(
      "conflict",
      `The ${what} registration is ${row.status} and can no longer be edited.`,
    );
  }
}

async function upsertDraftRow(
  db: SupabaseClient,
  companyId: string,
  kind: "brand" | "campaign",
  existing: RegistrationRow | null,
  data: Record<string, unknown>,
  soleProprietor: boolean,
): Promise<void> {
  if (existing) {
    const lease = existing.brand_submission_lease_until;
    if (lease && Date.parse(lease) > Date.now()) {
      throw new ApiError("conflict", "The registration is being submitted. Refresh before editing it.", {
        key: "apiRefusals.registrationSubmissionInProgress",
      });
    }
    const { data: saved, error } = await db
      .from("messaging_registrations")
      .update({ data, sole_proprietor: soleProprietor })
      .eq("id", existing.id)
      .eq("status", existing.status)
      .filter("brand_submission_lease_until", lease ? "eq" : "is", lease ?? "null")
      .select("id");
    if (error) throw new Error(`wizard update failed: ${error.message}`);
    if (!saved?.length) {
      throw new ApiError("conflict", "The registration changed. Refresh before editing it.", {
        key: "apiRefusals.registrationChanged",
      });
    }
    return;
  }
  const { error } = await db.from("messaging_registrations").upsert(
    {
      company_id: companyId,
      kind,
      status: "draft",
      data,
      sole_proprietor: soleProprietor,
    },
    { onConflict: "company_id,kind", ignoreDuplicates: true },
  );
  if (error) throw new Error(`wizard insert failed: ${error.message}`);
}

/** PUT /v1/registration — save editable registration details. */
registrationRoutes.put("/", requireCapability("numbers.manage"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const companyId = c.get("companyId");
  const body = await parseJsonBody(c, wizardBodySchema);
  if (body.brand) refuseWrongBrandDetails(body.brand);

  const beforeSave = await fetchCompanyRow(db, companyId);
  if (beforeSave.subscription_status === "incomplete" || beforeSave.subscription_status === "incomplete_expired") {
    throw new ApiError("conflict", "Finish checkout before entering US texting registration details.", {
      key: "apiRefusals.registrationCheckoutRequired",
    });
  }

  const { brand, campaign } = await fetchRegistrationRows(db, companyId);

  // Resolve the sole-prop flag from the freshest brand data available: the
  // §4.2 cap and the campaign usecase both key on it.
  const soleProprietor = body.brand
    ? isSoleProprietorDraft(body.brand)
    : (brand?.sole_proprietor ?? false);

  if (body.brand) {
    assertEditable(brand, "brand", c.get("role"));
    await upsertDraftRow(db, companyId, "brand", brand, body.brand, soleProprietor);
  }
  if (body.campaign) {
    assertEditable(campaign, "campaign", c.get("role"));
    await upsertDraftRow(
      db,
      companyId,
      "campaign",
      campaign,
      body.campaign,
      soleProprietor,
    );
  }

  // Read payment after saving so either order of the save and the webhook can submit.
  const company = await fetchCompanyRow(db, companyId);
  if (
    company.registration_fee_paid_at !== null &&
    hasLiveSubscription(company.subscription_status as LocalSubscriptionStatus)
  ) {
    try {
      await submitRegistration(env, companyId);
    } catch (error) {
      void reportHandledFailure(env, "post-payment-registration-submit", error, {
        ids: { companyId },
      });
    }
  }

  return c.json(await registrationResponse(db, companyId, c.get("role")));
});

/**
 * POST /v1/registration/submit — owner/admin (§7): first-submission recovery
 * and rejected-resubmit. Saving the last required draft or recording payment
 * normally submits the registration. This route is for recovery and is
 * gated on the fee having been paid (§4.2).
 */
registrationRoutes.post("/submit", requireCapability("numbers.manage"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const companyId = c.get("companyId");
  const company = await fetchCompanyRow(db, companyId);

  if (!owesUsRegistration(company)) {
    return errorResponse(
      c,
      "conflict",
      "US registration is not required for this company. Canadian companies enable it via POST /v1/registration/enable-us.",
    );
  }
  if (company.registration_fee_paid_at === null) {
    return errorResponse(
      c,
      "conflict",
      "The US registration fee has not been paid yet. Complete checkout first.",
    );
  }

  const result = await submitRegistration(env, companyId);
  if (result.action === "noop") {
    return errorResponse(c, "conflict", result.reason);
  }
  return c.json({
    action: result.action,
    ...(await registrationResponse(db, companyId, c.get("role"))),
  });
});

const otpBodySchema = z.strictObject({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "must be the 6-digit code"),
});

async function requireSolePropBrand(
  db: SupabaseClient,
  companyId: string,
): Promise<RegistrationRow> {
  const { brand } = await fetchRegistrationRows(db, companyId);
  if (!brand || !brand.sole_proprietor || !brand.telnyx_id) {
    throw new ApiError(
      "conflict",
      "No submitted Sole Proprietor brand to verify.",
    );
  }
  if (brand.status === "approved") {
    throw new ApiError("conflict", "This brand is already verified.");
  }
  return brand;
}

/**
 * Per-target bound on BOTH sole-prop OTP endpoints (SPEC §10 DoS posture),
 * mirroring the text-enablement verification posture.
 *
 * The mobile a PIN is sent to is a number the company has NOT proven it owns —
 * wizard.ts validates it as a +1 mobile and nothing more, because the OTP *is*
 * the ownership proof. So `resend` is an SMS-bombing primitive against an
 * arbitrary victim mobile, and `otp` accepts unlimited 6-digit guesses against
 * a PIN delivered to that victim. Both halves need the bound; only `resend`
 * had one.
 *
 * Keyed on the TARGET mobile with a per-action prefix (never the brand id): a
 * wizard edit that changes the number cannot reset the budget faster than the
 * window, and the send and check budgets never consume each other. Absent
 * binding (local dev/tests) → gate skipped, exactly like every other
 * VERIFY_RATE_LIMITER call site. This bounds the RATE; the durable
 * per-brand lifetime cap (MAX_OTP_RESENDS) bounds resend totals.
 */
async function otpRateLimit(
  c: Context<AppEnv>,
  env: Env,
  action: "resend" | "verify",
  brand: RegistrationRow,
): Promise<Response | null> {
  if (!env.VERIFY_RATE_LIMITER) return null;
  const mobile = brand.data.mobilePhone;
  const target =
    typeof mobile === "string" && mobile.length > 0 ? mobile : brand.id;
  const { success } = await env.VERIFY_RATE_LIMITER.limit({
    key: `brand-otp-${action}:${target}`,
  });
  if (success) return null;
  return errorResponse(
    c,
    "rate_limited",
    action === "resend"
      ? "Too many verification codes requested. Wait a minute and try again."
      : "Too many code attempts. Wait a minute and try again.",
  );
}

/** POST /v1/registration/otp { code } — owner/admin (§4.2, §7). */
registrationRoutes.post("/otp", requireCapability("numbers.manage"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const companyId = c.get("companyId");
  const { code } = await parseJsonBody(c, otpBodySchema);
  const brand = await requireSolePropBrand(db, companyId);

  // A 6-digit PIN is 10^6 guesses; unbounded, that is a brute force against a
  // code SMSed to a mobile the caller has not proven they own.
  const limited = await otpRateLimit(c, env, "verify", brand);
  if (limited) return limited;

  try {
    await verifyBrandOtp(env, brand.telnyx_id!, code);
  } catch (error) {
    if (error instanceof TelnyxApiError && error.status < 500) {
      // Wrong or expired PIN (§7: 422 validation_failed).
      return errorResponse(
        c,
        "validation_failed",
        "That code is wrong or has expired. Request a new one and try again.",
        { key: "apiRefusals.codeWrongOrOld" },
      );
    }
    throw error;
  }

  // Verification flips the brand to VERIFIED on the Telnyx side; pull that
  // truth in now so the dashboard unblocks immediately (webhook + daily poll
  // remain the durable fallbacks).
  try {
    await refreshBrandFromRemote(env, brand);
  } catch (error) {
    void captureException(env, error, { source: "api" });
  }

  return c.json(await registrationResponse(db, companyId, c.get("role")));
});

/**
 * #38 lifetime resend ceiling per brand row. Each resend is a Telnyx-committing
 * SMS PIN delivery to the registered sole-prop mobile — the same class of
 * action the text-enablement track caps at 10 sends per order. Consumed via
 * bump_registration_otp_counter (guarded UPDATE ... RETURNING, race-safe)
 * AFTER the rate limiter (a 429'd request never burns budget) and BEFORE the
 * Telnyx call (fail-closed: a Telnyx failure still counts).
 */
const MAX_OTP_RESENDS = 10;

/**
 * POST /v1/registration/otp/resend — owner/admin: fresh PIN, new 24h window.
 * Bounded twice (#38, mirroring the text-enablement verification posture):
 * VERIFY_RATE_LIMITER (3/60s) keyed on the OTP TARGET mobile bounds the rate
 * — a wizard edit changing the number can never reset it faster than the
 * window — and the durable per-brand lifetime counter bounds the total.
 */
registrationRoutes.post("/otp/resend", requireCapability("numbers.manage"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const companyId = c.get("companyId");
  const brand = await requireSolePropBrand(db, companyId);

  // RATE: keyed on the sole-prop mobile the PIN is delivered to (brand row id
  // as the backstop when the draft somehow lacks one).
  const limited = await otpRateLimit(c, env, "resend", brand);
  if (limited) return limited;

  // LIFETIME: one unit of the brand row's durable resend budget, spent before
  // Telnyx is called.
  const { data: budget, error: budgetError } = await db.rpc(
    "bump_registration_otp_counter",
    {
      p_registration_id: brand.id,
      p_company_id: companyId,
      p_cap: MAX_OTP_RESENDS,
    },
  );
  if (budgetError) {
    throw new Error(
      `bump_registration_otp_counter failed: ${budgetError.message}`,
    );
  }
  const {allowed} = parseWith(z.object({ allowed: z.boolean() }), budget);
  if (!allowed) {
    return errorResponse(
      c,
      "conflict",
      "This brand has reached its verification-code limit. Contact support to finish verification.",
    );
  }

  try {
    await triggerBrandOtp(env, brand.telnyx_id!);
  } catch (error) {
    if (error instanceof TelnyxApiError && error.status < 500) {
      return errorResponse(
        c,
        "conflict",
        "Telnyx declined to resend the code for this brand.",
      );
    }
    throw error;
  }
  return c.json({ ok: true });
});

/**
 * POST /v1/registration/enable-us — owner only (§4.2, §7, §10): CA companies
 * turning on US texting later. Requires a complete wizard draft (mirrors the
 * checkout gate). Creates the one-off $29 invoice with metadata
 * `{ purpose: 'us_registration', company_id }`, auto-charged to the default
 * payment method; the §9 `invoice.paid` handler stamps the fee and the
 * registration submission follows (R1). A company whose fee was already paid
 * (§2: charged at most once, ever) submits immediately with no new invoice.
 */
registrationRoutes.post("/enable-us", requireCapability("workspace.own"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const companyId = c.get("companyId");
  const company = await fetchCompanyRow(db, companyId);

  if (company.country !== "CA") {
    return errorResponse(
      c,
      "conflict",
      "US companies are registered automatically. This step is for Canadian companies.",
    );
  }
  if (company.us_texting_enabled) {
    return errorResponse(c, "conflict", "US texting is already enabled.", { key: "apiRefusals.usTextingAlreadyOn" });
  }
  if (!company.stripe_customer_id) {
    return errorResponse(
      c,
      "conflict",
      "Complete checkout before enabling US texting.",
      { key: "apiRefusals.usTextingPayFirst" },
    );
  }

  const { brand, campaign } = await fetchRegistrationRows(db, companyId);
  const gateRows: DraftGateRow[] = [brand, campaign].filter(
    (row): row is RegistrationRow => row !== null,
  );
  if (!registrationDraftComplete(gateRows)) {
    return errorResponse(
      c,
      "conflict",
      "Complete the registration wizard before enabling US texting.",
    );
  }

  const { error: enableError } = await db
    .from("companies")
    .update({ us_texting_enabled: true })
    .eq("id", companyId);
  if (enableError) {
    throw new Error(`us_texting_enabled update failed: ${enableError.message}`);
  }

  // §2: the fee is charged at most once per company, ever. Already paid
  // (e.g. canceled + resubscribed) → submit right away, no invoice.
  if (company.registration_fee_paid_at !== null) {
    const result = await submitRegistration(env, companyId);
    return c.json({
      us_texting_enabled: true,
      invoice_id: null,
      action: result.action,
    });
  }

  // §2 double-charge fail-safe: claim the fee charge atomically BEFORE invoicing.
  // registration_fee_paid_at is stamped only LATER, by the async invoice.paid
  // webhook — so two concurrent enable-us calls both saw it null and each
  // finalized a $29 invoice. This start-marker (set only when the fee is neither
  // in-flight nor paid) lets exactly ONE request create the invoice; the marker
  // is cleared on invoice.payment_failed (webhooks/stripe.ts) so a genuine retry
  // after a decline is never blocked.
  const startedAt = new Date().toISOString();
  const { data: claimed, error: claimError } = await db
    .from("companies")
    .update({ registration_fee_charge_started_at: startedAt })
    .eq("id", companyId)
    .is("registration_fee_charge_started_at", null)
    .is("registration_fee_paid_at", null)
    .select("id");
  if (claimError) {
    throw new Error(`registration fee claim failed: ${claimError.message}`);
  }
  if (!claimed || claimed.length === 0) {
    // Another request already started (or completed) the $29 charge — never
    // invoice twice. It resolves via that request's invoice + the invoice.paid
    // webhook (which submits the §4.4 registration).
    return c.json({
      us_texting_enabled: true,
      invoice_id: null,
      action: "charge_in_progress",
    });
  }

  const stripe = getStripe(env);
  // Keyed on THIS attempt, not on the company. The key exists so that one
  // request which crashes between the claim and the POSTs replays its own
  // invoice instead of creating a second, and the claim timestamp is stable
  // for exactly that span.
  //
  // A key that was stable per company outlived the attempt. Stripe keeps a key
  // for about a day, and a declined fee is rolled back so the owner can try
  // again within minutes: the second attempt replayed the FIRST attempt's
  // response, so no new invoice was created and no payment was attempted,
  // while the route reported success and left US texting on. The owner ended up
  // enabled, never charged, and never registered with the carriers.
  const feeKey = idempotencyKey(companyId, "us_registration_fee", startedAt);
  // #259: remembered OUTSIDE the try, because the rollback below has to be able
  // to withdraw an invoice this attempt already created.
  let createdInvoiceId: string | null = null;
  try {
    const invoice = await stripe.invoices.create(
      {
        customer: company.stripe_customer_id,
        collection_method: "charge_automatically",
        auto_advance: true,
        metadata: { purpose: "us_registration", company_id: companyId },
      },
      { idempotencyKey: feeKey },
    );
    if (!invoice.id) throw new Error("Stripe invoice create returned no id");
    createdInvoiceId = invoice.id;
    await stripe.invoiceItems.create(
      {
        customer: company.stripe_customer_id,
        invoice: invoice.id,
        pricing: { price: env.STRIPE_US_FEE_PRICE_ID },
      },
      { idempotencyKey: `${feeKey}:item` },
    );
    // Finalize now → Stripe attempts the default payment method immediately;
    // `invoice.paid` (§9) stamps the fee and triggers the §4.4 R1 submission.
    await stripe.invoices.finalizeInvoice(invoice.id, undefined, {
      idempotencyKey: `${feeKey}:finalize`,
    });

    return c.json({
      us_texting_enabled: true,
      invoice_id: invoice.id,
      action: "invoice_created",
    });
  } catch (invoiceError) {
    // #259: WITHDRAW THE INVOICE FIRST, or the rollback below invites a second
    // charge for the same $29.
    //
    // Only `invoices.create` failing means the charge never got off the ground.
    // A throw from invoiceItems.create or finalizeInvoice leaves a REAL invoice
    // on the customer, and it carries auto_advance: true — Stripe finalizes and
    // collects a draft on its own after about an hour. The rollback then
    // deliberately re-opens enable-us, and the retry mints a NEW key (feeKey is
    // scoped to this attempt's timestamp, for good reasons of its own), so it
    // creates a SECOND invoice. Both collect, and the later one reconciles to
    // nothing because registration_fee_paid_at is already stamped.
    //
    // The invoice.payment_failed handler in webhooks/stripe.ts already voids for
    // exactly this reason. This path reaches the same double-collection with no
    // payment failure at all, so it needs the same withdrawal.
    //
    // Void OR delete, because the state decides which is legal: Stripe voids a
    // finalized invoice and refuses a draft, which must be deleted instead. The
    // throw can leave either — finalizeInvoice can fail before or after Stripe
    // committed — so both are attempted, in that order.
    //
    // Best-effort and never rethrown: the customer already has a failure, and
    // losing the DB rollback on top would wedge enable-us forever. A withdrawal
    // that fails is reported to PostHog, where the $29 is a human's problem
    // rather than a silent one.
    if (createdInvoiceId !== null) {
      try {
        await stripe.invoices.voidInvoice(createdInvoiceId);
      } catch {
        try {
          await stripe.invoices.del(createdInvoiceId);
        } catch (withdrawError) {
          void captureException(
            env,
            withdrawError,
            { source: "api", extra: {
              note:
                "#259: could not withdraw the US-registration fee invoice after "
                + "a failed enable-us. It may still collect $29 while a retry "
                + "creates a second invoice.",
              companyId,
              invoiceId: createdInvoiceId,
            } },
          );
        }
      }
    }

    // Now the start-marker, so the owner can retry (otherwise a failed create
    // would wedge enable-us forever).
    const { error: rollbackError } = await db
      .from("companies")
      // Also undo us_texting_enabled (set true before the invoice above): a
      // failed invoice must leave enable-us all-or-nothing, not a company marked
      // US-enabled without ever being charged the $29 fee. Guarded on
      // registration_fee_paid_at is null so an already-paid company is untouched.
      .update({
        registration_fee_charge_started_at: null,
        us_texting_enabled: false,
      })
      .eq("id", companyId)
      .is("registration_fee_paid_at", null);
    if (rollbackError) void captureException(env, rollbackError, { source: "api" });
    throw invoiceError;
  }
});
