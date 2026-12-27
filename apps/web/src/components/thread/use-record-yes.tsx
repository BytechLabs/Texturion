import { useState } from "react";
import { toast } from "sonner";

import { pricesOnOffer } from "@/components/thread/quote-prices";
import { ChoiceCards } from "@/components/ui/choice-cards";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { undoableToast } from "@/components/ui/optimistic-undo";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useQuoteDecision } from "@/lib/api/quotes";
import type { Quote } from "@/lib/api/quotes";
import { contactDisplayName } from "@/lib/format/phone";

/**
 * "They said yes", heard on the phone (D270). It asks nothing first, so a slip is only undone.
 * With several prices on offer `dialog` asks which one (D282).
 */
export function useRecordYes() {
  const t = useT();
  const { mutateAsync, isPending, variables, error, reset } = useQuoteDecision();
  const { mutateAsync: takeBack } = useQuoteDecision();
  const [choosing, setChoosing] = useState<{ quote: Quote; said: string; option: number | null } | null>(null);

  async function save({ id, conversation_id: conversationId }: Quote, said: string, option?: number) {
    try {
      await mutateAsync({ id, conversationId, action: "accept", option });
    } catch {
      // `error` says it beside the quote, or in the dialog.
      return;
    }
    setChoosing(null);
    // Awaited, because the last quote's list is gone by now and Undo still has to show.
    undoableToast({
      message: said,
      undoLabel: t("thread.undo"),
      onUndo: async () => {
        try {
          await takeBack({ id, conversationId, action: "undo-acceptance" });
        } catch (error_) {
          // The quote has left its list, so there is nowhere else to say it.
          toast.error(error_ instanceof ApiError ? error_.message : t("common.somethingWentWrong"));
        }
      },
    });
  }

  /** `said` names the customer where the list holds more than one. */
  function record(quote: Quote, said = t("quotes.markAccepted")) {
    if (!quote.options) {
      void save(quote, said);
      return;
    }
    reset();
    setChoosing({ quote, said, option: null });
  }

  const contact = choosing?.quote.contact;
  const dialog = choosing && (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (open || isPending) return;
        reset();
        setChoosing(null);
      }}
      title={t("quotes.whichPrice")}
      description={[contact && contactDisplayName(contact, t), choosing.quote.description].filter(Boolean).join(", ")}
      confirmLabel={t("quotes.markAccepted")}
      tone="default"
      pending={isPending}
      confirmDisabled={choosing.option === null}
      onConfirm={() => choosing.option !== null && void save(choosing.quote, choosing.said, choosing.option)}
    >
      <ChoiceCards
        ariaLabel={t("quotes.whichPrice")}
        value={choosing.option === null ? null : String(choosing.option)}
        onChange={(option) => setChoosing({ ...choosing, option: Number(option) })}
        disabled={isPending}
        options={(pricesOnOffer(choosing.quote, t) ?? []).map(({ name, amount }, index) => (
          { value: String(index), label: name, aside: amount }
        ))}
      />
      {error && <p role="alert" className="text-sm text-destructive">{t("quotes.decisionFailed")}</p>}
    </ConfirmDialog>
  );

  return {
    record,
    dialog,
    busyId: isPending ? variables.id : null,
    triedId: variables?.id ?? null,
    error: choosing ? null : error,
    reset,
  };
}
