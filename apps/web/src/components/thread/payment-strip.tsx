"use client";

import { BadgeCheck, HandCoins, TriangleAlert, X } from "lucide-react";

import { formatMoney, paymentRequestCancellable, paymentRequestLabel, roleHasCapability } from '@loonext/shared';
import type { PaymentRequestState } from '@loonext/shared';

import { MarkPaidMenu } from "@/components/thread/mark-paid-menu";
import { PAID_BY_KEYS } from "@/components/thread/payment-line";
import { usePaymentActions } from "@/components/thread/use-payment-actions";
import { Button } from "@/components/ui/button";
import { usePaymentRequests } from '@/lib/api/payments';
import type { PaymentRequest } from '@/lib/api/payments';
import { useT } from '@/i18n/provider';
import type { Translate } from '@/i18n/provider';
import { useActiveCompany } from "@/lib/company/provider";
import { cn } from "@/lib/utils";

/**
 * #224 — what this thread is owed, and what it was paid.
 *
 * ## Why a strip beside the composer rather than a bubble in the transcript
 *
 * Same reasoning #233 settled for scheduled sends. A payment request is not a
 * message: the message that carried it is already in the transcript, in the
 * customer's own thread, exactly as they received it. What is NOT in the
 * transcript is the state — whether it was paid, refunded, or has expired —
 * and that state changes without anybody in the workspace doing anything. A
 * bubble would have to mutate after the fact, which is the one thing a
 * transcript must never do.
 *
 * ## What it shows, and what it hides
 *
 * Only requests that are still LIVE or were settled recently. A thread with two
 * years of paid deposits would otherwise grow a permanent wall of history above
 * the composer, and history is what the timeline is for. *Applying: Zen of
 * Clarity — the strip is absent entirely on almost every thread.*
 *
 * Something still owed stays here however old it is, with Paid and a reminder
 * beside it (D228): cash in hand is written down where it was agreed.
 *
 * Cancel is an X on the row, not a menu: it is reversible in the only sense
 * that counts (ask again), and it is only offered while the request is
 * genuinely cancellable. *Applying: Ethical Friction, calibrated — friction
 * belongs on the ask, which is customer-visible, not on calling it off.*
 *
 * ## #607: this now changes while somebody is looking at it
 *
 * The `payment.updated` broadcast refetches this list the moment the card
 * clears, so a row goes from Requested to Paid with nobody touching anything —
 * the one moment in this product worth watching for. The row keeps its `key`
 * across that, so React reuses the node and the tone crossfades instead of
 * snapping, which is the difference between reading as an event and reading as
 * a render glitch. *Applying: the Excitement Principle — a micro-interaction
 * inside a structure that does not move.*
 *
 * NO TOAST AND NO SOUND, and that is now a settled decision rather than an open
 * one (#607 A3). What the same broadcast also does is refresh the TIMELINE,
 * where every client narrates the payment in the same words — which is the
 * second surface this comment used to leave undecided. The strip states the
 * present, the timeline records the event; announcing it a third time over the
 * top of both would be the notification nobody asked for.
 */
export function PaymentStrip({ conversationId }: { conversationId: string }) {
  const t = useT();
  const { role } = useActiveCompany();
  // #315: an observer SEES the money — the strip is a read, and read_only holds
  // `conversations.read` precisely so it can follow the work. What it does not
  // get is the cancel, which acts as the business.
  const canAct = roleHasCapability(role, "conversations.send");
  const requests = usePaymentRequests(conversationId);
  const actions = usePaymentActions();

  const rows = (requests.data?.payment_requests ?? []).filter(isWorthShowing);
  // No skeleton and no empty state: reserving space on every thread for
  // something almost every thread does not have is a permanent cost.
  if (rows.length === 0) return null;

  return (
    <ul className="mx-auto flex max-w-[42rem] flex-col gap-1 px-1 pb-1.5">
      {rows.map((row) => (
        <PaymentRow
          key={row.id}
          row={row}
          canAct={canAct}
          t={t}
          actions={actions}
        />
      ))}
    </ul>
  );
}

/**
 * Live, or settled within the last week.
 *
 * The week is the window in which somebody is still talking about that money.
 * After it, the request is history and the timeline holds it.
 */
export function isWorthShowing(
  row: Pick<PaymentRequest, "state" | "created_at" | "paid_at" | "allowed_actions">,
  now: number = Date.now(),
): boolean {
  if (row.state === "requested" || row.allowed_actions?.includes("mark_paid")) return true;
  const settled = row.paid_at ?? row.created_at;
  const age = now - new Date(settled).getTime();
  return age < 7 * 24 * 60 * 60 * 1000;
}

function PaymentRow({
  row,
  canAct,
  t,
  actions,
}: {
  row: PaymentRequest;
  canAct: boolean;
  t: Translate;
  actions: ReturnType<typeof usePaymentActions>;
}) {
  const can = (action: string) => row.allowed_actions?.includes(action) ?? false;
  const busy = actions.busyId === row.id;
  const tone = toneFor(row.state);
  const amount = formatMoney(row.amount_cents, row.currency, row.currency, t.locale);
  return (
    <li
      className={cn(
        "flex flex-wrap items-center gap-x-2 gap-y-1 rounded-app-ctrl border px-2.5 py-1.5 text-xs",
        // #607: the tone changes under the reader when a payment lands, so it
        // crossfades. Same duration and easing as the cancel button beside it —
        // one motion vocabulary per row. The global prefers-reduced-motion rule
        // in globals.css zeroes every transition-duration, so this needs no
        // opt-out of its own.
        "transition-colors duration-150 ease-out",
        tone === "attention"
          ? "border-app-amber/40 bg-app-amber/10 text-foreground"
          : (tone === "settled"
            ? "border-app-tint-line bg-app-tint/50 text-foreground"
            : "border-border bg-secondary/40 text-muted-foreground"),
      )}
    >
      <RowIcon state={row.state} />
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate">
          <span className="font-medium text-foreground">
            {t(paymentRequestLabel(row.state))}, {amount}
          </span>
          {", "}
          {row.description}
        </p>
        {row.state === "paid" && row.paid_by && (
          <p className="mt-0.5 text-[11px] text-muted-foreground">{t(PAID_BY_KEYS[row.paid_by])}</p>
        )}
        {row.state === "refunded" && row.amount_refunded_cents !== null && (
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {t("payments.refundedBack", {
              amount: formatMoney(row.amount_refunded_cents, row.currency, row.currency, t.locale),
            })}
          </p>
        )}
        {row.state === "disputed" && (
          <p className="mt-0.5 text-app-amber">
            {t("payments.disputedNote")}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        {can("remind") && (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => actions.remind(row)}>
            {t("quotes.remind")}
          </Button>
        )}
        {can("mark_paid") && (
          <MarkPaidMenu about={{ amount, description: row.description }} disabled={busy} onPick={(way) => actions.markPaid(row, way)} />
        )}
        {can("mark_unpaid") && (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => actions.markUnpaid(row)}>
            {t("payments.notPaid")}
          </Button>
        )}
        {(row.allowed_actions?.includes("cancel") ?? (canAct && paymentRequestCancellable(row))) && (
          <button
            type="button"
            onClick={() => actions.cancel(row)}
            disabled={busy}
            aria-label={t("payments.cancelAria", {
              amount,
              description: row.description,
            })}
            className="tap-target -mr-1 flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors duration-150 ease-out hover:bg-secondary hover:text-foreground disabled:opacity-45"
          >
            <X className="size-3.5" strokeWidth={1.75} />
          </button>
        )}
      </div>
    </li>
  );
}

/** Three tones, because there are three things a reader has to do about a row. */
export function toneFor(
  state: PaymentRequestState,
): "attention" | "settled" | "quiet" {
  if (state === "disputed" || state === "refunded") return "attention";
  if (state === "paid") return "settled";
  return "quiet";
}

function RowIcon({ state }: { state: PaymentRequestState }) {
  if (state === "paid") {
    return (
      <BadgeCheck
        className="mt-0.5 size-3.5 shrink-0 text-app-olive-deep"
        strokeWidth={1.75}
        aria-hidden
      />
    );
  }
  if (state === "disputed" || state === "refunded") {
    return (
      <TriangleAlert
        className="mt-0.5 size-3.5 shrink-0 text-app-amber"
        strokeWidth={1.75}
        aria-hidden
      />
    );
  }
  return (
    <HandCoins className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
  );
}
