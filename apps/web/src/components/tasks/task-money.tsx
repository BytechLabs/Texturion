"use client";

import { Banknote, ChevronDown, CircleMinus } from "lucide-react";
import Link from "next/link";

import { billingCurrencyOf, formatMoney } from "@loonext/shared";

import { usePaymentLine } from "@/components/thread/payment-lines";
import { useBillWork, useSettle } from "@/components/thread/to-bill";
import type { LineAction } from "@/components/thread/use-money";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useT } from "@/i18n/provider";
import type { MessageKey } from "@/i18n/provider";
import { usePayoutAccount } from "@/lib/api/payments";
import type { PaymentRequest } from "@/lib/api/payments";
import type { TaskDetail } from "@/lib/api/types";
import { threadHref } from "@/lib/inbox/thread-href";

import { FieldButton, FieldRow, FieldValue, PromptButton } from "./field-row";

/** Where the price they agreed to for finished work stands (D338), with the signs and words of the conversation. */
export function TaskMoney({ task }: { task: TaskDetail }) {
  if (task.to_bill) return <ToBill work={task.to_bill} />;
  if (task.payment) return <Asked payment={task.payment} />;
  return task.settled ? <LetGo work={task.settled} /> : null;
}

/** Somebody said that nothing is left to bill, and can say that there is. */
function LetGo({ work }: { work: NonNullable<TaskDetail["settled"]> }) {
  const t = useT();
  const currency = billingCurrencyOf(work.currency);
  const { putBack } = useSettle();
  return (
    <FieldRow icon={CircleMinus}>
      <MenuValue title={t("quotes.settledAt", { amount: formatMoney(work.amount_cents, currency, currency, t.locale) })} actions={[putBack(work.quote_id)]} />
    </FieldRow>
  );
}

/** Nobody has asked for all of it, so that is what is left to do about the task. */
function ToBill({ work }: { work: NonNullable<TaskDetail["to_bill"]> }) {
  const t = useT();
  const currency = billingCurrencyOf(work.currency);
  const account = usePayoutAccount();
  const bill = useBillWork();
  return (
    <FieldRow
      icon={Banknote}
      wraps
      // Not before it is known which of the two it is.
      action={!account.isPending && (
        <Button asChild size="sm">
          <Link href={threadHref(work.conversation_id, { askFor: work.quote_id })}>{t(askKey(account.data?.charges_enabled === true))}</Link>
        </Button>
      )}
    >
      <MenuValue
        title={t("quotes.toBill", { amount: formatMoney(work.amount_cents, currency, currency, t.locale) })}
        isBusy={bill.busyId === work.quote_id}
        actions={bill.ways(work)}
      />
    </FieldRow>
  );
}

/** Nobody quoted or asked for it (D345). The place is kept until it is known what they can do. */
export function AskForWork({ taskId, conversationId }: { taskId: string; conversationId: string }) {
  const t = useT();
  const account = usePayoutAccount();
  if (account.isError) return null;
  return (
    <PromptButton icon={Banknote} href={threadHref(conversationId, { askForTask: taskId })} className={account.isPending ? "invisible" : undefined}>
      {t(askKey(account.data?.charges_enabled ?? true))}
    </PromptButton>
  );
}

function askKey(canCharge: boolean): MessageKey {
  return canCharge ? "quotes.askForPayment" : "payments.recordAction";
}

function Asked({ payment }: { payment: PaymentRequest }) {
  const line = usePaymentLine()(payment);
  const signClass = line.tone === "failed" ? "text-app-clay" : (line.tone === "alert" ? "text-warning" : undefined);
  return (
    <FieldRow icon={line.icon} late={line.tone === "late"} iconClass={signClass}>
      <MenuValue title={line.title} isBusy={line.main?.busy} actions={[...(line.main?.actions ?? []), ...line.more]} />
    </FieldRow>
  );
}

/** Words that open what can be done about them, when there is anything. */
function MenuValue({ title, isBusy, actions }: { title: string; isBusy?: boolean; actions: LineAction[] }) {
  if (actions.length === 0) return <FieldValue>{title}</FieldValue>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <FieldButton disabled={isBusy}>
          {title}
          <ChevronDown className="size-4 shrink-0 text-app-muted-2" strokeWidth={1.75} aria-hidden />
        </FieldButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {actions.map((action) => (
          <DropdownMenuItem key={action.id} variant={action.destructive ? "destructive" : undefined} onSelect={() => action.onSelect()}>
            {action.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
