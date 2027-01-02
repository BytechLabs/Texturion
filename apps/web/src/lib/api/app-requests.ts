/**
 * The four steps behind the Allow page (D275), as the server answers them.
 *
 * The server answers this one page of ours with a word from a short list in
 * place of a sentence, and the page says it in the reader's language. An
 * answer that is not in the shape written here is a failure, never a guess.
 */
import { z } from "zod";

import { apiFetch } from "./client";
import { ApiError } from "./error";

/** Why a step did not happen. The server holds the same list. */
export const APP_REQUEST_REFUSALS = [
  "link",
  "ask_an_admin",
  "crew_apps_off",
  "ran_out",
  "numbers",
  "too_many_today",
  "too_many_at_once",
  "too_many_changes",
  "wait",
  "off",
  "busy",
] as const;
export type AppRequestRefusal = (typeof APP_REQUEST_REFUSALS)[number];

/** The server's word for why it refused, when the failure carries one of them. */
export function refusalOf(error: unknown): AppRequestRefusal | null {
  if (!(error instanceof ApiError)) return null;
  return APP_REQUEST_REFUSALS.find((word) => word === error.refused) ?? null;
}

const shownSchema = z.strictObject({
  request: z.strictObject({
    app: z.strictObject({
      id: z.string().min(1),
      name: z.string().min(1),
      kind: z.enum(["person", "company"]),
    }),
    returns_to: z.string().min(1),
    scopes: z.array(z.string().min(1)).min(1),
    ends_at: z.iso.datetime(),
  }),
});

/** What an app asks for, as the page shows it before anybody presses. */
export type AppRequestShown = z.infer<typeof shownSchema>["request"];

const storedSchema = z.strictObject({ request: z.strictObject({ id: z.uuid() }) });
const answeredSchema = z.strictObject({ go_to: z.string().min(1) });

/** Which numbers a bot is held to: every one, or the ones picked. Never both. */
export type NumbersChosen = { all_numbers: true; number_ids: [] } | { all_numbers: false; number_ids: string[] };

/** Looks at what a ticket asks. Stores nothing. */
export async function lookAtAppRequest(companyId: string, ticket: string): Promise<AppRequestShown> {
  const answer = await apiFetch<unknown>("/v1/app-requests/look", { method: "POST", companyId, body: { ticket } });
  return shownSchema.parse(answer).request;
}

/** Stores the request, on the first press. The same ticket gives the same request again while it waits. */
export async function storeAppRequest(companyId: string, ticket: string): Promise<string> {
  const answer = await apiFetch<unknown>("/v1/app-requests", { method: "POST", companyId, body: { ticket } });
  return storedSchema.parse(answer).request.id;
}

/** The press on Allow. Answers where the browser goes next. */
export async function allowAppRequest(companyId: string, id: string, numbers: NumbersChosen): Promise<string> {
  const answer = await apiFetch<unknown>(`/v1/app-requests/${id}/allow`, { method: "POST", companyId, body: numbers });
  return answeredSchema.parse(answer).go_to;
}

/** The press on Cancel. Answers where the browser goes next. */
export async function refuseAppRequest(companyId: string, id: string): Promise<string> {
  const answer = await apiFetch<unknown>(`/v1/app-requests/${id}/refuse`, { method: "POST", companyId });
  return answeredSchema.parse(answer).go_to;
}
