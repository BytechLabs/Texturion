import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useCompanyId } from "@/lib/company/provider";

import { apiFetch } from "./client";
import { keys } from "./keys";

/** D277: times a customer was texted for a visit, while the task still waits for one. */
export interface VisitOffer {
  id: string;
  task_id: string;
  conversation_id: string;
  times: { starts_at: string; ends_at: string }[];
  /** The number they answered with, when that couldn't be booked by itself. */
  picked: number | null;
  /** Somebody who would go has something else at the time they picked. */
  clash: boolean;
}

/** A time to offer, on the business's clock. */
export interface OfferedTime {
  date: string;
  start: string;
  end: string;
}

export interface OfferPreview {
  assignee_ids: string[];
  /** Soonest first, as the text numbers them. `busy` when somebody who goes has something else. */
  times: (OfferedTime & { busy: boolean })[];
  /** The very text the customer gets. */
  text: string;
}

/** The time they answered with. */
export const pickedTime = (offer: VisitOffer) => offer.picked === null ? undefined : offer.times[offer.picked - 1];

/** An older server doesn't have these, which reads as nothing offered. Without a task or a conversation, everybody's. */
export function useVisitOffers(about: { conversationId?: string; taskId?: string } = {}, enabled = true) {
  const companyId = useCompanyId();
  const searchParams = { task_id: about.taskId, conversation_id: about.conversationId };
  const { data } = useQuery({
    queryKey: [...keys.tasks.visitOffers(companyId), searchParams],
    queryFn: ({ signal }) => apiFetch<{ offers: VisitOffer[] }>("/v1/visit-offers", { companyId, searchParams, signal }),
    enabled,
  });
  return data?.offers ?? [];
}

/** What the customer would read. Without times, the server suggests three. */
export function useOfferPreview(ask: { task_id: string; assignee_ids: string[]; minutes?: number; times?: OfferedTime[] }, enabled = true) {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: [...keys.tasks.visitOffers(companyId), "preview", ask],
    queryFn: ({ signal }) => apiFetch<OfferPreview>("/v1/visit-offers/preview", { companyId, method: "POST", body: ask, signal }),
    enabled,
    retry: false,
    placeholderData: keepPreviousData,
    // What it says is about to be sent, so it is always asked again.
    staleTime: 0,
    gcTime: 0,
  });
}

function useOfferChanged() {
  const companyId = useCompanyId();
  const client = useQueryClient();
  return () => {
    for (const queryKey of [
      keys.tasks.visitOffers(companyId), keys.tasks.plannerWeeks(companyId), keys.tasks.lists(companyId), keys.tasks.details(companyId),
      keys.tasks.checklists(companyId), keys.quotes.all(companyId),
    ]) void client.invalidateQueries({ queryKey });
  };
}

export function useSendOffer() {
  const companyId = useCompanyId();
  const onSuccess = useOfferChanged();
  return useMutation({
    mutationFn: (body: OfferPreview & { id: string; task_id: string }) =>
      apiFetch<{ id: string }>("/v1/visit-offers", { companyId, method: "POST", body }),
    onSuccess,
  });
}

export interface BookedOffer {
  /** When they get the text that says so. Null when the visit is too soon for one. */
  text: { recipient: string | null; send_at: string } | null;
}

/** Books the time they answered with. */
export function useBookPicked() {
  const companyId = useCompanyId();
  const onSettled = useOfferChanged();
  return useMutation({
    mutationFn: (id: string) => apiFetch<BookedOffer>(`/v1/visit-offers/${id}/book`, { companyId, method: "POST" }),
    onSettled,
  });
}

/** Stops waiting for an answer. The customer isn't told. */
export function useEndOffer() {
  const companyId = useCompanyId();
  const onSettled = useOfferChanged();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/v1/visit-offers/${id}`, { companyId, method: "DELETE" }),
    onSettled,
  });
}
