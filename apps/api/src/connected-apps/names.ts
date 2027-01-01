/**
 * The name a connected app goes by, where a member's name would stand (D275).
 */
import { registeredAppOfId } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import { unwrap } from "../routes/core/http";

/**
 * The names of these connections' apps, by connection, in one workspace.
 *
 * A workspace's own app keeps its name after it was removed, so what it did
 * still says who did it. An app of our list goes by the list's name. A
 * connection that is another workspace's, or whose app has no name any more,
 * is left out: the screen then says "an app" in its own words.
 */
export async function appNamesOfConnections(
  db: SupabaseClient,
  companyId: string,
  connectionIds: readonly (string | null | undefined)[],
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const ids = [...new Set(connectionIds.filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return names;

  const connections = unwrap<{ id: string; registered_app: string | null; company_app_id: string | null }[]>(
    await db
      .from("app_connections")
      .select("id,registered_app,company_app_id")
      .eq("company_id", companyId)
      .in("id", ids),
    "app connections of actors",
  );
  const ownIds = [...new Set(connections.flatMap((row) => (row.company_app_id ? [row.company_app_id] : [])))];
  const own = new Map<string, string>();
  if (ownIds.length > 0) {
    const apps = unwrap<{ id: string; name: string }[]>(
      await db.from("company_apps").select("id,name").eq("company_id", companyId).in("id", ownIds),
      "own apps of actors",
    );
    for (const app of apps) own.set(app.id, app.name);
  }

  for (const row of connections) {
    const name = row.company_app_id ? own.get(row.company_app_id) : registeredAppOfId(row.registered_app)?.name;
    if (typeof name === "string" && name.length > 0) names.set(row.id, name);
  }
  return names;
}
