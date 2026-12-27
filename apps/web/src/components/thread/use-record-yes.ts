import { toast } from "sonner";

import { undoableToast } from "@/components/ui/optimistic-undo";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useQuoteDecision } from "@/lib/api/quotes";
import type { Quote } from "@/lib/api/quotes";

/** "They said yes", heard on the phone (D270). It asks nothing first, so a slip is only undone. */
export function useRecordYes() {
  const t = useT();
  const { mutateAsync, isPending, variables, error, reset } = useQuoteDecision();
  const { mutateAsync: takeBack } = useQuoteDecision();

  /** `said` names the customer where the list holds more than one. */
  async function record({ id, conversation_id: conversationId }: Quote, said = t("quotes.markAccepted")) {
    try {
      await mutateAsync({ id, conversationId, action: "accept" });
    } catch {
      // `error` says it beside the quote.
      return;
    }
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

  return { record, busyId: isPending ? variables.id : null, triedId: variables?.id ?? null, error, reset };
}
