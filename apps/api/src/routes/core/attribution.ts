import type { getDb } from "../../db";

import { appNamesOfConnections } from "../../connected-apps/names";

import { unwrap } from "./http";

type Db = ReturnType<typeof getDb>;

/**
 * #191 attribution: resolve acting-member user-ids to their display names via a
 * single batched `profiles(user_id -> display_name)` lookup — the one mechanism
 * every attribution surface (contacts, calls, task detail) shares. Only a
 * resolved, non-empty display_name maps to a name, so an actor-less row (pre-#191
 * data) or a blank profile yields no entry and the UI omits the attribution line
 * rather than showing an empty one. Nulls/undefined and duplicates in the input
 * are de-duplicated; an empty input skips the query entirely.
 */
export async function resolveActorNames(
  db: Db,
  userIds: (string | null | undefined)[],
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const ids = [...new Set(userIds.filter((v): v is string => Boolean(v)))];
  if (ids.length === 0) return names;
  const found = unwrap<{ user_id: string; display_name: string | null }[]>(
    await db.from("profiles").select("user_id,display_name").in("user_id", ids),
    "actor attribution profiles",
  );
  for (const p of found) {
    if (p.display_name) names.set(p.user_id, p.display_name);
  }
  return names;
}

/**
 * D275: the same, where a connected app may stand in a member's place. One
 * map for both, by the member's user id or the app's connection id: the two
 * are never the same id, and a record names one of them at most.
 */
export async function resolveWhoNames(
  db: Db,
  companyId: string,
  userIds: (string | null | undefined)[],
  appConnectionIds: (string | null | undefined)[],
): Promise<Map<string, string>> {
  const [members, apps] = await Promise.all([
    resolveActorNames(db, userIds),
    appNamesOfConnections(db, companyId, appConnectionIds),
  ]);
  return new Map([...apps, ...members]);
}

/** The name of whoever did it: the member's when there is one, else the app's. Null when neither has one. */
export function nameOfWho(
  names: ReadonlyMap<string, string>,
  userId: string | null | undefined,
  appConnectionId: string | null | undefined,
): string | null {
  const who = userId ?? appConnectionId;
  return who ? (names.get(who) ?? null) : null;
}

/** What kind of someone did it, so a screen never shows an app's name as if it were a person's. */
export function kindOfWho(
  userId: string | null | undefined,
  appConnectionId: string | null | undefined,
): "member" | "app" | null {
  if (userId) return "member";
  return appConnectionId ? "app" : null;
}
