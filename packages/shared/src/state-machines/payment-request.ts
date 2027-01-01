import { capabilityActions, defineMachine } from "./define-machine";

/**
 * What a customer was asked for. paid is written by
 * api_mark_payment_request_paid (Stripe webhook) or by whoever took the money
 * (apps/api/src/routes/money-owed.ts), expired by expire_payment_requests,
 * cancelled by two routes in apps/api/src/routes/payments.ts. Refund and
 * dispute are thread events (conversation_event_type), not statuses.
 *
 * See docs/STATE-MACHINES.md.
 */
export type PaymentRequestState = "requested" | "paid" | "cancelled" | "expired";

const OWED_ACTIONS = [
  { action: "mark_paid", capability: "conversations.send" },
  { action: "remind", capability: "conversations.send" },
  { action: "cancel", capability: "conversations.send" },
] as const;

/** What a customer was asked for. */
export const paymentRequestMachine = defineMachine<PaymentRequestState>({
  id: "payment_request",
  authority: "internal",
  db: {
    kind: "check",
    columns: [{ table: "payment_requests", column: "status" }],
  },
  states: ["requested", "paid", "cancelled", "expired"],
  // Paid straight away is money taken by hand and written down (D259).
  initial: ["requested", "paid"],
  transitions: {
    requested: ["paid", "cancelled", "expired"],
    // Taking back a mark made by hand. The database refuses it for a card payment.
    paid: ["requested"],
    // Owed after all, or paid: a payment that lands after a cancel or expiry is
    // recorded (api_mark_payment_request_paid keeps the cancellation stamp).
    cancelled: ["requested", "paid"],
    // Only the link has run out, so a reminder can bring it back.
    expired: ["requested", "paid", "cancelled"],
  },
  entryEffects: {
    paid: ["thread_event_payment_paid"],
    cancelled: ["thread_event_payment_cancelled"],
  },
  actions: capabilityActions<PaymentRequestState>({
    requested: OWED_ACTIONS,
    expired: OWED_ACTIONS,
    paid: [{ action: "mark_unpaid", capability: "conversations.send" }],
    cancelled: [{ action: "mark_unpaid", capability: "conversations.send" }],
  }),
});
