/**
 * What customers owe, and money that didn't come through the link (D259).
 *
 *   GET  /v1/payment-requests                 who still owes, oldest first, and disputes to answer
 *   POST /v1/conversations/:id/payments       write down money taken, or owed
 *   POST /v1/payment-requests/:id/paid        paid by hand
 *   POST /v1/payment-requests/:id/unpaid      take that back: they owe it again, or the quote is to bill again
 *   POST /v1/payment-requests/:id/remind      text the customer again
 */
import { canRemindAboutPayment, estimateSegments, isMoneyOwed, PAID_BY_HAND, PAYMENT_DESCRIPTION_MAX, paymentAmountProblem, paymentAmountProblemCopy, paymentReminderSms, resolveLocale, roleHasCapability } from '@loonext/shared';
import type { BillingCurrency } from '@loonext/shared';
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";

import { recordAuditFromRequest } from "../audit/log";
import { requireCapability } from "../auth/company";
import { requireConversationAccess, resolveNumberAccess } from "../auth/number-access";
import { loadConnectAccount, readinessOf } from "../billing/connect";
import { englishAmountProblem } from "../billing/payment-amount-copy";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import type { Env } from "../env";
import { ApiError, errorResponse } from "../http/errors";
import { dispatchOutbound, gateOutboundSend, runPreSendGates } from "../messaging/send";
import { mintPublicLink } from "../public-links/tokens";
import { requireWorkHere, workToBill } from "../tasks/work-to-bill";
import { insertConversationEvents } from "./core/events";
import { parseJsonBody, pathUuid, unwrap } from "./core/http";
import { accountCurrency, createStripePaymentLink, DAY_MS, loadPaymentView, loadRequest, PAYMENT_RECEIPT_DAYS, PAYMENT_REQUEST_DAYS, REQUEST_COLUMNS, requestJson, setStripeLinkActive, workspaceCurrency } from "./payments";
import type { PaymentRequestRow, PaymentSendView } from "./payments";

type Db = ReturnType<typeof getDb>;
type StoredRequest = PaymentRequestRow & {
  stripe_payment_link_id: string | null;
  stripe_account_id: string | null;
  quote_id: string | null;
};

type OwedRow = PaymentRequestRow & {
  conversations: { phone_number_id: string | null };
  contact: { name: string | null; phone_e164: string } | null;
};

const STORED_COLUMNS = `${REQUEST_COLUMNS},stripe_payment_link_id,stripe_account_id,quote_id`;

export const moneyOwedRoutes = new Hono<AppEnv>();

moneyOwedRoutes.get("/payment-requests", requireCapability("conversations.read"), async (c) => {
  const db = getDb(getEnv(c.env));
  const companyId = c.get("companyId");
  const role = c.get("role");
  const access = await resolveNumberAccess(db, { companyId, userId: c.get("userId"), role });

  const withCustomer = () => {
    const query = db
      .from("payment_requests")
      .select(`${REQUEST_COLUMNS},conversations!inner(phone_number_id),contact:contacts!contact_id(name,phone_e164)`, { count: "exact" })
      .eq("company_id", companyId)
      .is("conversations.deleted_at", null)
      .is("conversations.purged_at", null)
      .limit(1000);
    return access.hiddenNumberIds?.length
      ? query.or(
          `phone_number_id.is.null,phone_number_id.not.in.(${access.hiddenNumberIds.join(",")})`,
          { referencedTable: "conversations" },
        )
      : query;
  };
  const [result, toAnswer, finished] = await Promise.all([
    withCustomer().in("status", ["requested", "expired"]).order("created_at", { ascending: true }),
    // Only whoever can answer one in Stripe has anything to do (D365).
    roleHasCapability(role, "billing.manage")
      ? withCustomer().eq("status", "paid").gt("dispute_answer_by", new Date().toISOString()).order("dispute_answer_by", { ascending: true })
      : null,
    workToBill(db, companyId),
  ]);
  const rows = unwrap<unknown>(result, "money owed list") as OwedRow[];
  const disputed = toAnswer ? (unwrap<unknown>(toAnswer, "disputes to answer") as OwedRow[]) : [];
  const withWays = ({ conversations, ...row }: OwedRow) => {
    const json = requestJson(row, role);
    return access.levelFor(conversations.phone_number_id) === "text" ? json : { ...json, allowed_actions: [] };
  };

  const totals = new Map<BillingCurrency, number>();
  for (const row of rows) {
    totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.amount_cents);
  }
  return c.json({
    data: rows.map(withWays),
    total: result.count ?? rows.length,
    totals: [...totals].map(([currency, amount_cents]) => ({ currency, amount_cents })),
    /** Soonest first. Not in the totals: nobody owes it, and the business may keep it. */
    to_answer: disputed.map(withWays),
    to_bill: await withCustomers(db, companyId, finished.flatMap(({ phone_number_id, ...one }) => {
      const level = access.levelFor(phone_number_id);
      return level === "none" ? [] : [{ ...one, can_ask: level === "text" && roleHasCapability(role, "conversations.send") }];
    })),
  });
});

/** Finished work nobody has asked the money for, with who it was for (D338). */
async function withCustomers<Work extends { contact_id: string }>(db: Db, companyId: string, finished: Work[]) {
  if (finished.length === 0) return [];
  const contacts = unwrap<{ id: string; name: string | null; phone_e164: string }[]>(
    await db.from("contacts").select("id,name,phone_e164").eq("company_id", companyId)
      .in("id", [...new Set(finished.map((one) => one.contact_id))]),
    "customers to bill",
  );
  const byId = new Map(contacts.map(({ id, ...contact }) => [id, contact]));
  return finished.map((one) => ({ ...one, contact: byId.get(one.contact_id) ?? null }));
}

export const recordSchema = z.object({
  /** The phone's own id for it, so pressing twice or a lost answer writes it once. */
  id: z.uuid(),
  amount_cents: z.number().int(),
  description: z.string().trim().min(1).max(PAYMENT_DESCRIPTION_MAX),
  /** Null or left out: they still owe it. */
  paid_by: z.enum(PAID_BY_HAND).nullable().default(null),
  /** The quote it is for, so the work isn't asked for twice (D338). */
  quote_id: z.uuid().nullish(),
  /** The finished task it is for, when no quote says so (D345). */
  task_id: z.uuid().nullish(),
});

moneyOwedRoutes.post("/conversations/:id/payments", requireCapability("conversations.send"), async (c) => {
  const db = getDb(getEnv(c.env));
  const companyId = c.get("companyId");
  const conversationId = pathUuid(c, "id");
  const body = await parseJsonBody(c, recordSchema);
  const view = await requireMoneyAccess(c, db, conversationId);

  const existing = await loadRequest(db, companyId, body.id);
  if (existing) return c.json(requestJson(existing, c.get("role")));

  await requireWorkHere(db, companyId, view, body);
  const account = await loadConnectAccount(db, companyId);
  const currency = await workspaceCurrency(db, companyId, account);
  const problem = paymentAmountProblem(body.amount_cents);
  if (problem) {
    throw new ApiError("validation_failed", paymentAmountProblemCopy(problem, currency, englishAmountProblem));
  }

  const now = new Date();
  const [row] = unwrap<PaymentRequestRow[]>(
    await db
      .from("payment_requests")
      .insert({
        id: body.id,
        company_id: companyId,
        conversation_id: view.id,
        contact_id: view.contact_id,
        amount_cents: body.amount_cents,
        currency,
        description: body.description,
        quote_id: body.quote_id ?? null,
        task_id: body.task_id ?? null,
        created_by: c.get("userId"),
        // Only a link runs out, and this has none yet.
        expires_at: new Date(now.getTime() + PAYMENT_REQUEST_DAYS * DAY_MS).toISOString(),
        ...(body.paid_by && {
          status: "paid",
          paid_at: now.toISOString(),
          paid_by: body.paid_by,
          amount_received_cents: body.amount_cents,
        }),
      })
      .select(REQUEST_COLUMNS),
    "payment record insert",
  );
  await tellThread(c, db, row, body.paid_by ? "payment_paid" : "payment_requested",
    body.paid_by ? { paid_by: body.paid_by } : { written_down: true });
  await recordAuditFromRequest(db, c, {
    companyId,
    action: body.paid_by ? "payments.paid_by_hand" : "payments.amount_owed",
    targetType: "payment_request",
    targetId: row.id,
    after: { amount_cents: row.amount_cents, currency, paid_by: body.paid_by },
  });
  return c.json(requestJson(row, c.get("role")), 201);
});

export const paidSchema = z.object({ paid_by: z.enum(PAID_BY_HAND) });

moneyOwedRoutes.post("/payment-requests/:id/paid", requireCapability("conversations.send"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const { paid_by: paidBy } = await parseJsonBody(c, paidSchema);
  const row = await requireStored(c, db);
  // Pressed twice, or the card got there first: the answer is what it is now.
  if (!isMoneyOwed(row)) {
    if (row.status === "paid") return c.json(requestJson(row, c.get("role")));
    return errorResponse(c, "conflict", "This payment was called off.", {
      key: "apiRefusals.paymentCalledOff",
    });
  }

  const now = new Date().toISOString();
  const [updated] = unwrap<PaymentRequestRow[]>(
    await db
      .from("payment_requests")
      .update({ status: "paid", paid_at: now, paid_by: paidBy, amount_received_cents: row.amount_cents, updated_at: now })
      .eq("company_id", c.get("companyId"))
      .eq("id", row.id)
      .in("status", ["requested", "expired"])
      .select(REQUEST_COLUMNS),
    "payment paid by hand",
  );
  if (!updated) return c.json(await current(c, db, row.id));

  // Nobody should be able to pay for it twice.
  await setStripeLinkActive(env, row.stripe_account_id, row.stripe_payment_link_id, false);
  await tellThread(c, db, updated, "payment_paid", { paid_by: paidBy });
  await recordAuditFromRequest(db, c, {
    companyId: c.get("companyId"),
    action: "payments.paid_by_hand",
    targetType: "payment_request",
    targetId: row.id,
    before: { status: row.status },
    after: { status: "paid", amount_cents: row.amount_cents, currency: row.currency, paid_by: paidBy },
  });
  return c.json(requestJson(updated, c.get("role")));
});

/** They still owe it: somebody takes back "Paid in cash", or "No longer owed". */
moneyOwedRoutes.post("/payment-requests/:id/unpaid", requireCapability("conversations.send"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const row = await requireStored(c, db);
  if (isMoneyOwed(row)) return c.json(requestJson(row, c.get("role")));

  const companyId = c.get("companyId");
  const wasDropped = row.status === "cancelled" && Boolean(row.cancelled_by);

  // Nobody was ever asked for it: it was written down against a quote, which says by itself what is still to bill (D338).
  const stays = row.quote_id === null || row.message_id !== null || row.reminded_at !== null || row.stripe_payment_link_id !== null;
  const now = new Date().toISOString();
  const takeBack = async () => {
    if (wasDropped) {
      return db.from("payment_requests")
        .update({ status: "requested", cancelled_at: null, cancelled_by: null, updated_at: now })
        .eq("company_id", companyId).eq("id", row.id).eq("status", "cancelled").select(REQUEST_COLUMNS);
    }
    const byHand = stays
      ? db.from("payment_requests")
        .update({ status: "requested", paid_at: null, paid_by: null, amount_received_cents: null, updated_at: now })
        .eq("company_id", companyId)
      : db.from("payment_requests").delete().eq("company_id", companyId);
    return byHand.eq("id", row.id).eq("status", "paid").in("paid_by", [...PAID_BY_HAND]).select(REQUEST_COLUMNS);
  };
  const [changed] = unwrap<unknown>(await takeBack(), "payment marked unpaid") as PaymentRequestRow[];
  const updated: PaymentRequestRow | undefined = stays || wasDropped || !changed
    ? changed
    : { ...changed, status: "cancelled", paid_at: null, paid_by: null, cancelled_at: now };
  if (!updated) {
    if (row.status === "cancelled") {
      return errorResponse(c, "conflict", "This payment was called off.", { key: "apiRefusals.paymentCalledOff" });
    }
    return errorResponse(c, "conflict", "A card payment can't be undone here. Refund it from Stripe instead.", {
      key: "apiRefusals.paymentByCardStays",
    });
  }
  await setStripeLinkActive(env, row.stripe_account_id, row.stripe_payment_link_id, true);
  await tellThread(c, db, updated, "payment_requested", { reopened: true });
  await recordAuditFromRequest(db, c, {
    companyId: c.get("companyId"),
    action: "payments.marked_unpaid",
    targetType: "payment_request",
    targetId: row.id,
    before: { status: row.status, paid_by: row.paid_by },
    after: { status: updated.status, amount_cents: row.amount_cents, currency: row.currency },
  });
  return c.json(requestJson(updated, c.get("role")));
});

/**
 * `reminded_at` is claimed first, so two presses are one text, and put back
 * when nothing went out.
 */
moneyOwedRoutes.post("/payment-requests/:id/remind", requireCapability("conversations.send"), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const companyId = c.get("companyId");
  const row = await requireStored(c, db);
  const now = new Date();
  const refuse = () =>
    errorResponse(c, "conflict", "The customer doesn't need a reminder about this right now.", {
      key: "apiRefusals.paymentReminderUnavailable",
    });
  if (!canRemindAboutPayment(row, now)) return refuse();

  const view = await loadPaymentView(db, companyId, row.conversation_id);
  const from = view.phone_numbers.number_e164;
  if (!from || view.phone_numbers.status !== "active") {
    throw new ApiError("conflict", "This conversation's number can't send texts right now.", { key: "apiRefusals.conversationNumberCantText" });
  }
  const clearance = await runPreSendGates(env, companyId, view.contact_phone_e164);

  const mine = () => db.from("payment_requests").update({ reminded_at: now.toISOString() })
    .eq("company_id", companyId).eq("id", row.id).in("status", ["requested", "expired"]);
  const claimed = unwrap<{ id: string }[]>(
    await (row.reminded_at === null ? mine().is("reminded_at", null) : mine().eq("reminded_at", row.reminded_at)).select("id"),
    "payment reminder claim",
  );
  if (claimed.length === 0) return refuse();
  const release = async () => {
    const { error } = await db.from("payment_requests").update({ reminded_at: row.reminded_at })
      .eq("company_id", companyId).eq("id", row.id).eq("reminded_at", now.toISOString());
    if (error) console.error(`payment reminder release failed: ${error.message}`);
  };

  try {
    const url = await payLink(env, db, { companyId, userId: c.get("userId"), row, view, now });
    const text = paymentReminderSms({
      locale: resolveLocale(view.contacts?.locale ?? null, view.companies.locale ?? null),
      businessName: view.companies.name,
      amountCents: row.amount_cents,
      currency: row.currency,
      description: row.description,
      url,
    });
    const { message } = await gateOutboundSend(db, {
      env,
      companyId,
      conversationId: view.id,
      senderUserId: c.get("userId"),
      body: text,
      idempotencyKey: crypto.randomUUID(),
      segmentsEstimate: estimateSegments(text).segments,
    });
    // Said before it goes, so a refusal the moment after finds the request it belongs to.
    unwrap(
      await db.from("payment_requests").update({ reminder_message_id: message.id })
        .eq("company_id", companyId).eq("id", row.id).select("id"),
      "payment reminder text",
    );
    const sent = await dispatchOutbound(env, db, message, {
      from,
      to: view.contact_phone_e164,
      text,
      mediaUrls: [],
      clearance,
    });
    if (!sent.telnyx_message_id) {
      await release();
      return errorResponse(c, "conflict", "The reminder failed. Retry it in the conversation.", {
        key: "apiRefusals.paymentReminderFailed",
      });
    }
  } catch (error) {
    await release();
    throw error;
  }
  return c.json(await current(c, db, row.id));
});

/**
 * The link a reminder carries: the one there was, or a first one for money
 * written down by hand. Null for a business that can't take cards.
 */
async function payLink(
  env: Env,
  db: Db,
  { companyId, userId, row, view, now }: { companyId: string; userId: string; row: StoredRequest; view: PaymentSendView; now: Date },
): Promise<string | null> {
  const account = await loadConnectAccount(db, companyId);
  if (!account || readinessOf(account) !== "ready") return null;
  let stripeLinkId = row.stripe_account_id === account.stripe_account_id ? row.stripe_payment_link_id : null;
  if (!stripeLinkId) {
    if (accountCurrency(account) !== row.currency) return null;
    ({ id: stripeLinkId } = await createStripePaymentLink(env, {
      account: account.stripe_account_id,
      amountCents: row.amount_cents,
      currency: row.currency,
      description: row.description,
      businessName: view.companies.name,
      requestId: row.id,
      companyId,
    }));
  }
  const expiresAt = new Date(now.getTime() + PAYMENT_REQUEST_DAYS * DAY_MS);
  const link = await mintPublicLink(db, {
    companyId,
    purpose: "payment",
    subjectType: "payment_request",
    subjectId: row.id,
    expiresAt: new Date(expiresAt.getTime() + PAYMENT_RECEIPT_DAYS * DAY_MS),
    actorUserId: userId,
  });
  // The link works again, so the request is waiting again.
  unwrap(
    await db
      .from("payment_requests")
      .update({
        status: "requested",
        stripe_account_id: account.stripe_account_id,
        stripe_payment_link_id: stripeLinkId,
        public_link_id: link.id,
        expires_at: expiresAt.toISOString(),
        updated_at: now.toISOString(),
      })
      .eq("company_id", companyId)
      .eq("id", row.id)
      .in("status", ["requested", "expired"])
      .select("id"),
    "payment reminder link",
  );
  return `${env.APP_ORIGIN.replace(/\/$/, "")}/pay/${link.token}`;
}

async function requireMoneyAccess(c: Context<AppEnv>, db: Db, conversationId: string): Promise<PaymentSendView> {
  const companyId = c.get("companyId");
  await requireConversationAccess(db, {
    companyId,
    userId: c.get("userId"),
    role: c.get("role"),
    conversationId,
    need: "text",
  });
  return loadPaymentView(db, companyId, conversationId);
}

async function requireStored(c: Context<AppEnv>, db: Db): Promise<StoredRequest> {
  const [row] = unwrap<unknown>(
    await db
      .from("payment_requests")
      .select(STORED_COLUMNS)
      .eq("company_id", c.get("companyId"))
      .eq("id", pathUuid(c, "id"))
      .limit(1),
    "payment request lookup",
  ) as StoredRequest[];
  if (!row) throw new ApiError("not_found", "No such payment request.", { key: "apiRefusals.paymentNotFound" });
  await requireMoneyAccess(c, db, row.conversation_id);
  return row;
}

async function current(c: Context<AppEnv>, db: Db, id: string) {
  const row = await loadRequest(db, c.get("companyId"), id);
  if (!row) throw new ApiError("not_found", "No such payment request.", { key: "apiRefusals.paymentNotFound" });
  return requestJson(row, c.get("role"));
}

async function tellThread(
  c: Context<AppEnv>,
  db: Db,
  row: PaymentRequestRow,
  type: "payment_paid" | "payment_requested",
  how: Record<string, unknown>,
): Promise<void> {
  await insertConversationEvents(db, [{
    company_id: c.get("companyId"),
    conversation_id: row.conversation_id,
    actor_user_id: c.get("userId"),
    type,
    payload: {
      payment_request_id: row.id,
      amount_cents: row.amount_cents,
      currency: row.currency,
      description: row.description,
      ...how,
    },
  }]);
}
