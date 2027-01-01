import type { getDb } from "../db";

/**
 * [D337] These workspaces without the ones that somebody asks support to give back. Their
 * numbers and files stay until that is settled, whoever closed them or stopped paying, and a
 * week longer once it was given back.
 */
export async function withoutAskedFor<T extends { id: string }>(db: ReturnType<typeof getDb>, companies: T[]): Promise<T[]> {
  if (companies.length === 0) return companies;
  const { data, error } = await db.rpc("api_asked_for", { p_company_ids: companies.map(({ id }) => id) });
  if (error) throw new Error(`api_asked_for failed: ${error.message}`);
  const held = new Set(data as string[]);
  return companies.filter(({ id }) => !held.has(id));
}
