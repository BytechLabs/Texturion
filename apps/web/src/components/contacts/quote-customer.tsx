"use client";

import { FileText } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { billingCurrencyOf, formatMoney, parseMoneyInputToCents, QUOTE_EXPIRY_DAYS, roleHasCapability } from "@loonext/shared";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLocale, useT } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import { useQuoteCustomer } from "@/lib/api/quotes";
import { useActiveCompany } from "@/lib/company/provider";
import { useNavigate } from "@/lib/use-navigate";

/**
 * D231: a price for this customer, from their own page. It goes out as a text in
 * their conversation, which is where you land to watch for the answer.
 */
export function QuoteCustomerButton({ contactId, customerName }: { contactId: string; customerName: string }) {
  const t = useT();
  const { role } = useActiveCompany();
  // Null until it is first asked for.
  const [open, setOpen] = useState<boolean | null>(null);
  if (!roleHasCapability(role, "conversations.send")) return null;
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <FileText strokeWidth={1.75} aria-hidden />
        {t("quotes.newQuote")}
      </Button>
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
  const [amount, setAmount] = useState("");
  const [work, setWork] = useState("");
  const [error, setError] = useState<string | null>(null);

  const cents = parseMoneyInputToCents(amount, locale);
  const currency = billingCurrencyOf(company.data?.billing_currency);
  const words = (cause: unknown) => (cause instanceof ApiError ? cause.message : t("quotes.createFailed"));

  function submit(sendNow: boolean) {
    if (cents === null || cents <= 0) {
      setError(t("quotes.needAmount"));
      return;
    }
    if (work.trim() === "") {
      setError(t("quotes.needDescription"));
      return;
    }
    setError(null);
    quote.mutate({ amountCents: cents, description: work.trim(), sendNow }, {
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
          <DialogDescription>{t("quotes.expiresInDays", { days: String(QUOTE_EXPIRY_DAYS) })}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            submit(true);
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="quote-amount">{t("quotes.amountLabel")}</Label>
            <Input
              id="quote-amount"
              inputMode="decimal"
              autoComplete="off"
              placeholder={t("quotes.amountPlaceholder")}
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value);
                setError(null);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="quote-work">{t("quotes.descriptionLabel")}</Label>
            <Input
              id="quote-work"
              autoComplete="off"
              maxLength={2000}
              placeholder={t("quotes.descriptionPlaceholder")}
              value={work}
              onChange={(event) => {
                setWork(event.target.value);
                setError(null);
              }}
            />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => submit(false)} disabled={quote.isPending}>
              {t("quotes.saveDraft")}
            </Button>
            <Button type="submit" disabled={quote.isPending}>
              {quote.isPending && t("quotes.sending")}
              {!quote.isPending && (cents !== null && cents > 0
                ? t("quotes.sendFor", { amount: formatMoney(cents, currency, currency, locale) })
                : t("quotes.sendQuote"))}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
