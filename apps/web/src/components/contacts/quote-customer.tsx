"use client";

import { FileText, ListChecks, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { QUOTE_EXPIRY_DAYS, roleHasCapability } from "@loonext/shared";

import { NewTaskButton, openNewTask } from "@/components/tasks/new-task";
import type { NewTaskContext } from "@/components/tasks/new-task";
import { ONE_PRICE, quotePrice, QuotePrices, readPrices } from "@/components/thread/quote-prices";
import type { TypedPrice } from "@/components/thread/quote-prices";
import { RemindChoice } from "@/components/thread/remind-choice";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useLocale, useT } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import { useLastQuoteReminded, useQuoteCustomer } from "@/lib/api/quotes";
import { useActiveCompany } from "@/lib/company/provider";
import { useNavigate } from "@/lib/use-navigate";

/**
 * What can be started for this customer from their own page. D233: a quote goes out as
 * a text in their conversation, which is where you land to watch for the answer.
 */
export function NewForCustomer({ contactId, customerName, optedOut, task }: {
  contactId: string;
  customerName: string;
  /** Nobody can text them a price. */
  optedOut: boolean;
  task: NewTaskContext;
}) {
  const t = useT();
  const { role } = useActiveCompany();
  // Null until it is first asked for.
  const [open, setOpen] = useState<boolean | null>(null);
  if (optedOut || !roleHasCapability(role, "conversations.send")) return <NewTaskButton context={task} />;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="sm">
            <Plus strokeWidth={1.75} aria-hidden />
            {t("inbox.newAction")}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={() => openNewTask(task)}>
            <ListChecks strokeWidth={1.75} aria-hidden />
            {t("tasks.newTask")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setOpen(true)}>
            <FileText strokeWidth={1.75} aria-hidden />
            {t("quotes.newQuote")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {open !== null && (
        <QuoteCustomerDialog contactId={contactId} customerName={customerName} open={open} onOpenChange={setOpen} />
      )}
    </>
  );
}

function QuoteCustomerDialog({
  contactId,
  customerName,
  open,
  onOpenChange,
}: {
  contactId: string;
  customerName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const navigate = useNavigate();
  const company = useCompany();
  const quote = useQuoteCustomer(contactId);
  const [prices, setPrices] = useState<readonly TypedPrice[]>(ONE_PRICE);
  const [work, setWork] = useState("");
  const [remind, setRemind] = useState<boolean | null>(null);
  const lastReminded = useLastQuoteReminded(open);
  const [error, setError] = useState<string | null>(null);

  const { amountCents, options, missing } = readPrices(prices, locale);
  const autoRemind = remind ?? lastReminded;
  const words = (cause: unknown) => (cause instanceof ApiError ? cause.message : t("quotes.createFailed"));

  function submit(sendNow: boolean) {
    if (amountCents === null || missing) {
      setError(t(missing ?? "quotes.needAmount"));
      return;
    }
    if (work.trim() === "") {
      setError(t("quotes.needDescription"));
      return;
    }
    setError(null);
    quote.mutate({ amountCents, options, description: work.trim(), autoRemind, sendNow }, {
      onSuccess: ({ quote: saved, sendError }) => {
        if (sendError) toast.error(words(sendError));
        onOpenChange(false);
        navigate(`/inbox/${saved.conversation_id}`);
      },
      onError: (cause) => setError(words(cause)),
    });
  }

  return (
    // What was typed stays when it is closed, in case the press was a slip.
    <Dialog open={open} onOpenChange={(next) => !quote.isPending && onOpenChange(next)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("quotes.quoteFor", { name: customerName })}</DialogTitle>
          <DialogDescription>{t(options ? "quotes.pricesExpireInDays" : "quotes.expiresInDays", { days: String(QUOTE_EXPIRY_DAYS) })}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            submit(true);
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="quote-work">{t("quotes.descriptionLabel")}</Label>
            <Textarea
              id="quote-work"
              rows={1}
              className="min-h-9 resize-none py-1.5"
              autoComplete="off"
              maxLength={2000}
              value={work}
              onChange={(event) => {
                setWork(event.target.value);
                setError(null);
              }}
            />
          </div>
          <QuotePrices
            id="quote-amount"
            prices={prices}
            onChange={(next) => {
              setPrices(next);
              setError(null);
            }}
          />
          <RemindChoice id="quote-remind" checked={autoRemind} onCheckedChange={setRemind} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => submit(false)} disabled={quote.isPending}>
              {t("quotes.saveDraft")}
            </Button>
            <Button type="submit" disabled={quote.isPending}>
              {quote.isPending && t("quotes.sending")}
              {!quote.isPending && (amountCents === null
                ? t("quotes.sendQuote")
                : t("quotes.sendFor", {
                    amount: quotePrice({ amount_cents: amountCents, options, currency: company.data?.billing_currency ?? "" }, t),
                  }))}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
