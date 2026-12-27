import { toast } from "sonner";

import { useT } from "@/i18n/provider";
import { useBookPicked } from "@/lib/api/visit-offers";

import { textNews } from "./planner-data";

/** Books the time a customer picked, and says whether they hear about it. */
export function useBookPickedTime() {
  const t = useT();
  const { mutate, isPending } = useBookPicked();
  return {
    isBooking: isPending,
    book: (offerId: string) => mutate(offerId, {
      onSuccess: ({ text }) => toast(text ? `${t("tasks.offerBooked")} ${textNews(text, t)}` : t("tasks.offerNotTold")),
      onError: (error) => toast.error(error.message),
    }),
  };
}
