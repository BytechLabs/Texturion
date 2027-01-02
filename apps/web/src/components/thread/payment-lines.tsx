import { BadgeCheck, Ban, CircleAlert, CircleX, Hourglass, Send, TriangleAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import {
  formatMoney,
  PAID_BY_HAND,
  PAYMENT_REMINDER_GAP_MS,
  paymentRequestCancellable,
  paymentRequestLabel,
  roleHasCapability,
} from "@loonext/shared";
import type { PaidByHand, PaymentRequestState } from "@loonext/shared";

import type { LineAction, MoneyLine } from "@/components/thread/use-money";
import { PAID_BY_KEYS, PAID_WAY_KEYS } from "@/components/thread/payment-line";
import { usePaymentActions } from "@/components/thread/use-payment-actions";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { useRetryMessage } from "@/lib/api/messages";
import { usePaymentRequests } from "@/lib/api/payments";
import type { PaymentRequest } from "@/lib/api/payments";
import { useActiveCompany } from "@/lib/company/provider";
import { failedTitle } from "@/lib/failed-text";
import { browserTimezone, getFormatter } from "@/lib/format/time";
import { useNow } from "@/lib/use-now";

const DAY_MS = 86_400_000;

/** "Paid in cash" and the other ways somebody hands over money. */
export function paidWays(t: Translate, onPick: (way: PaidByHand) => void): LineAction[] {
  return PAID_BY_HAND.map((way) => ({
    id: way,
    label: t(PAID_WAY_KEYS[way]),
    short: t(PAID_BY_KEYS[way]),
    onSelect: () => onPick(way),
  }));
}

/**
 * Live, or settled within the last week: after that somebody has stopped
 * talking about it. What is still owed stays, however old it is (D259), and so
 * does a dispute their bank hasn't decided: most start weeks after the payment (D365).
 */
export function isWorthShowing(
  row: Pick<PaymentRequest, "state" | "created_at" | "paid_at" | "refunded_at" | "dispute" | "allowed_actions">,
  now: number = Date.now(),
): boolean {
  if (row.state === "requested" || row.allowed_actions?.includes("mark_paid")) return true;
  if (row.state === "disputed" && !row.dispute?.outcome) return true;
  const last = Math.max(...[row.created_at, row.paid_at, row.refunded_at, row.dispute?.closed_at].map((at) => (at ? Date.parse(at) : 0)));
  return now - last < 7 * DAY_MS;
}

const ICONS: Record<PaymentRequestState, LucideIcon> = {
  // The next step is theirs. The banknote is for work nobody has asked the money for yet.
  requested: Hourglass,
  expired: Hourglass,
  paid: BadgeCheck,
  cancelled: Ban,
  refunded: TriangleAlert,
  disputed: TriangleAlert,
};

/**
 * Owed for about a day, so they can be reminded, or already were. Money somebody
 * only wrote down can be asked for at once, and isn't late for that.
 */
export function isLate(row: PaymentRequest, now = Date.now()): boolean {
  if (now - Date.parse(row.created_at) < PAYMENT_REMINDER_GAP_MS) return false;
  if (!row.allowed_actions?.includes("mark_paid")) return false;
  return row.allowed_actions.includes("remind") || Boolean(row.reminded_at);
}

/** "$450 owed", with for how long once it is late. */
export function owedTitle(row: PaymentRequest, now: number, t: Translate): string {
  // An amount stays in one piece where the line has to wrap.
  const amount = formatMoney(row.amount_cents, row.currency, row.currency, t.locale).replaceAll(" ", "\u00A0");
  if (!isLate(row, now)) return t("payments.owes", { amount });
  const days = Math.max(1, Math.floor((now - Date.parse(row.created_at)) / DAY_MS));
  return t(days === 1 ? "thread.leadOwedDay" : "thread.leadOwedDays", { amount, days: String(days) });
}

/** What a payment says and what can be done about it, the same in the conversation and on its task. */
export function usePaymentLine(
  /** Puts words in the message box, for them to read before they go. */
  onWrite?: (text: string) => void,
  /** Saves their texts and calls, which is what a bank wants to see. */
  onExport?: () => void,
): (row: PaymentRequest) => MoneyLine {
  const t = useT();
  const { role } = useActiveCompany();
  // Somebody who can only read sees the money and can't act on it (#315).
  const canAct = roleHasCapability(role, "conversations.send");
  const actions = usePaymentActions();
  const retry = useRetryMessage();
  const now = useNow();

  return (row) => {
    const can = (action: string) => row.allowed_actions?.includes(action) ?? false;
    const owed = can("mark_paid");
    const failed = row.failed_text;
    const ways = owed ? paidWays(t, (way) => actions.markPaid(row, way)) : [];
    const again: LineAction[] = failed?.send_again && canAct
      ? [{ id: "again", label: t("thread.sendAgain"), onSelect: () => retry.mutate({ conversationId: row.conversation_id, messageId: failed.message_id }) }]
      : [];
    // Paid anyway, while the text that asked for it goes out again.
    const more: LineAction[] = again.length > 0 ? ways : [];
    if (can("remind") && !failed) more.push({ id: "remind", label: t("quotes.remind"), onSelect: () => actions.remind(row) });
    const receipt = row.receipt_text;
    if (receipt && canAct && onWrite) {
      more.push({ id: "receipt", label: t("payments.textReceipt"), afterClose: true, onSelect: () => onWrite(receipt) });
    }
    if (can("export_history") && onExport) {
      more.push({ id: "export", label: t("contacts.exportHistoryAction"), afterClose: true, onSelect: onExport });
    }
    if (can("mark_unpaid")) more.push({ id: "unpaid", label: t(row.state === "cancelled" ? "payments.owedAgain" : "payments.notPaid"), onSelect: () => actions.markUnpaid(row) });
    if (row.allowed_actions?.includes("cancel") ?? (canAct && paymentRequestCancellable(row))) {
      more.push({ id: "cancel", label: t("payments.cancelRequest"), onSelect: () => actions.cancel(row) });
    }
    function nextStep() {
      if (again.length > 0) return { label: retry.isPending ? t("quotes.sending") : again[0].label, busy: retry.isPending, actions: again };
      if (can("answer_dispute")) {
        const label = t("payments.payoutActionOpenStripe");
        return { label, busy: actions.openingStripe, actions: [{ id: "stripe", label, onSelect: actions.openStripe }] };
      }
      return owed ? { label: t("payments.markPaid"), busy: actions.busyId === row.id, actions: ways } : undefined;
    }
    return {
      id: row.id,
      rank: failed ? 0 : rankOf(row, owed),
      icon: failed ? CircleAlert : (wasReminded(row, can("remind")) ? Send : iconOf(row)),
      tone: failed ? "failed" : (isLate(row, now) ? "late" : toneOf(row)),
      title: titleOf(row, owed, now, t),
      state: stateNote(row, can("remind"), t),
      detail: row.description,
      main: nextStep(),
      more,
    };
  };
}

/** What this customer owes, and what they have just paid. */
export function usePaymentLines(
  conversationId: string,
  onWrite?: (text: string) => void,
  onExport?: () => void,
): MoneyLine[] {
  const requests = usePaymentRequests(conversationId);
  const lineOf = usePaymentLine(onWrite, onExport);
  return (requests.data?.payment_requests ?? []).filter((row) => isWorthShowing(row)).map((row) => lineOf(row));
}

/** Reminded, and too soon to do it again. */
function wasReminded(row: PaymentRequest, canRemind: boolean): boolean {
  return Boolean(row.reminded_at) && !canRemind && row.allowed_actions?.includes("mark_paid") === true;
}

function rankOf({ state, dispute }: PaymentRequest, owed: boolean): number {
  if (state === "disputed" && !dispute?.outcome) return 0;
  return owed || state === "requested" ? 2 : 6;
}

/** The triangle is for what somebody has to do something about. */
function iconOf({ state, dispute }: PaymentRequest) {
  if (state !== "disputed" || !dispute || dispute.answer_by) return ICONS[state];
  return dispute.outcome ? CircleX : Hourglass;
}

function toneOf({ state, dispute }: PaymentRequest): MoneyLine["tone"] {
  if (state === "disputed" && dispute && !dispute.answer_by) return undefined;
  if (state === "disputed" || state === "refunded") return "alert";
  return state === "paid" ? "good" : undefined;
}

/** "$450 owed for 6 days", "$450 paid", "Refunded, $450". */
function titleOf(row: PaymentRequest, owed: boolean, now: number, t: Translate): string {
  if (row.failed_text) {
    return t(failedTitle("request", row.failed_text), { amount: formatMoney(row.amount_cents, row.currency, row.currency, t.locale).replaceAll(" ", "\u00A0") });
  }
  if (owed || row.state === "requested") return owedTitle(row, now, t);
  const amount = formatMoney(row.amount_cents, row.currency, row.currency, t.locale);
  const back = row.amount_refunded_cents;
  if (row.state === "refunded" && back !== null && row.amount_cents > back) {
    return t("payments.refundedPart", { refunded: formatMoney(back, row.currency, row.currency, t.locale), amount });
  }
  if (row.state === "disputed" && row.dispute?.outcome) return t("payments.disputeLostAmount", { amount });
  return row.state === "paid"
    ? t("thread.leadPaid", { amount })
    : t("payments.lineIs", { state: t(paymentRequestLabel(row.state)), amount });
}

/** An answered dispute leaves nothing to do, so the conversation doesn't lead with it. */
export function leadState({ state, dispute }: PaymentRequest): string {
  return state === "disputed" && dispute && !dispute.answer_by ? "answered" : state;
}

/** Until when to answer, or how it ended (D365). */
export function disputeNote(dispute: NonNullable<PaymentRequest["dispute"]>, t: Translate): string {
  if (dispute.outcome) return t(dispute.outcome === "won" ? "payments.disputeWon" : "payments.disputeLost");
  if (!dispute.answer_by) return t("payments.disputeDeciding");
  return t("payments.disputeAnswerBy", { date: answerDay(dispute.answer_by, t.locale) });
}

/** "Jan 11". It is never more than a few weeks away, so the year goes without saying. */
export function answerDay(by: string, locale: string): string {
  const day = getFormatter(locale, browserTimezone(), { month: "short", day: "numeric" });
  return day.format(new Date(by)).replaceAll(" ", "\u00A0");
}

/** What the title leaves out: how it was paid, that they were reminded. */
function stateNote(row: PaymentRequest, canRemind: boolean, t: Translate): string {
  if (row.dispute) return disputeNote(row.dispute, t);
  if (row.state === "paid" && row.paid_by) return t(PAID_BY_KEYS[row.paid_by]);
  if (!row.failed_text && wasReminded(row, canRemind)) return t("quotes.reminded");
  return "";
}
