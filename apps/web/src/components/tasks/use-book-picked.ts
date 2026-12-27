import { toast } from "sonner";

import { useT } from "@/i18n/provider";
import { useBookPicked } from "@/lib/api/visit-offers";

import { askToText } from "./ask-to-text";

/** Books the time a customer picked, and asks whether to text them that it is. */
export function useBookPickedTime() {
  const t = useT();
  const { mutate, isPending } = useBookPicked();
  return {
    isBooking: isPending,
    book: (offerId: string) => mutate(offerId, {
      onSuccess: ({ task_id, offers = [] }) => {
        askToText({ tasks: [task_id], offers, t });
        if (offers.length === 0) toast(t("tasks.offerBooked"));
      },
      onError: (error) => toast.error(error.message),
    }),
  };
}
