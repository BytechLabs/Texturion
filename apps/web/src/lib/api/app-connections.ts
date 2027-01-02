/**
 * The apps connected to a workspace, as the server lists them, and the three
 * changes this page can make: pausing one, turning it back on and
 * disconnecting it (D275).
 *
 * An answer that is not in the shape written here is a failure, never a
 * guess: a list that left an app out would say that nothing else is let in.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";

import { useCompanyId } from "@/lib/company/provider";

import { apiFetch } from "./client";
import { ApiError } from "./error";
import { keys } from "./keys";

/** Why a change did not happen. The server holds the same list. */
export const APP_CONNECTION_REFUSALS = ["gone", "own_app", "ours", "not_yours", "too_many_changes", "busy"] as const;
export type AppConnectionRefusal = (typeof APP_CONNECTION_REFUSALS)[number];

/** The server's word for why it refused, when the failure carries one of them. */
export function connectionRefusalOf(error: unknown): AppConnectionRefusal | null {
  if (!(error instanceof ApiError)) return null;
  return APP_CONNECTION_REFUSALS.find((word) => word === error.refused) ?? null;
}

const connectionSchema = z.strictObject({
  id: z.uuid(),
  app: z.strictObject({
    /** Null for an app we no longer list. */
    name: z.string().min(1).nullable(),
    kind: z.enum(["own", "company", "person"]),
  }),
  whose: z.enum(["yours", "company", "crew"]),
  /** Who it works for, on a row that is somebody else's. */
  person: z.strictObject({ id: z.uuid(), name: z.string().min(1).nullable() }).nullable(),
  scopes: z.array(z.string().min(1)),
  all_numbers: z.boolean(),
  number_ids: z.array(z.uuid()),
  connected_at: z.iso.datetime({ offset: true }),
  expires_at: z.iso.datetime({ offset: true }).nullable(),
  last_used_at: z.iso.datetime({ offset: true }).nullable(),
  state: z.enum(["on", "paused", "paused_by_us", "ran_out"]),
  /** Whose pause it is: ours, the person's the app works for, or somebody's who runs the workspace. */
  paused_by: z.enum(["us", "person", "admin"]).nullable(),
  can_pause: z.boolean(),
  can_turn_on: z.boolean(),
  can_disconnect: z.boolean(),
})
  // The server says whose a row is once, and the rest of the row agrees: only a
  // crew member's names them, and only a bot or an app of the workspace's own is the company's.
  .refine(({ whose, person }) => (whose === "crew") === (person !== null))
  .refine(({ whose, app }) => (whose === "company") === (app.kind !== "person"))
  // How a row stands and whose pause it is are said twice, and agree. One that
  // ran out may be paused as well, by anybody.
  .refine(({ state, paused_by: by }) => state !== "on" || by === null)
  .refine(({ state, paused_by: by }) => state !== "paused_by_us" || by === "us")
  .refine(({ state, paused_by: by }) => state !== "paused" || by === "person" || by === "admin")
  // Only an app that works for a person was paused by that person.
  .refine(({ app, paused_by: by }) => by !== "person" || app.kind === "person")
  // A pause is offered for an app that is not paused by whoever is looking, and turning back on for one that is paused.
  .refine(({ paused_by: by, can_turn_on: canTurnOn }) => !canTurnOn || by === "person" || by === "admin");
const listSchema = z.strictObject({ connections: z.array(connectionSchema) });

export type AppConnection = z.infer<typeof connectionSchema>;

/** What a server that has no list of apps yet answers, as every server does today: the sentence of the server's `notFound`. */
export const NO_SUCH_ROUTE = /^No such route\.$/;

/**
 * The connected apps this person is shown. The server has no such list until
 * apps can connect at all, and answers that it has no such route: then nothing
 * is connected. Any other "not found" is a read that failed.
 */
export async function listAppConnections(companyId: string): Promise<AppConnection[]> {
  let answer: unknown;
  try {
    answer = await apiFetch<unknown>("/v1/app-connections", { companyId });
  } catch (error) {
    const hasNoList =
      error instanceof ApiError && error.status === 404 && error.code === "not_found" && NO_SUCH_ROUTE.test(error.serverMessage ?? "");
    if (hasNoList) return [];
    throw error;
  }
  return listSchema.parse(answer).connections;
}

export function useAppConnections() {
  const companyId = useCompanyId();
  return useQuery({
    queryKey: keys.appConnections(companyId),
    queryFn: () => listAppConnections(companyId),
  });
}

/** One change to one connection. Whatever the server answers, the list is read again: a refusal says it has changed. */
function useAppChange(what: "pause" | "turn-on") {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<null>(`/v1/app-connections/${encodeURIComponent(id)}/${what}`, { companyId, method: "POST" }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.appConnections(companyId) }),
  });
}

/** Pauses one: it stops working until somebody turns it back on. */
export const usePauseApp = () => useAppChange("pause");

/** Turns a paused one back on. The server asks for proof first, which the page's own prompt gives. */
export const useTurnOnApp = () => useAppChange("turn-on");

/** Disconnects one. Whatever the server answers, the list is read again: a refusal says it has changed. */
export function useDisconnectApp() {
  const companyId = useCompanyId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<null>(`/v1/app-connections/${encodeURIComponent(id)}/disconnect`, { companyId, method: "POST" }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.appConnections(companyId) }),
  });
}
