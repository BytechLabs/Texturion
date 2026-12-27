import { z } from "zod";

import rows from "../data/app-scopes.json" with { type: "json" };

/**
 * D275: what a connected app may be allowed to do, as data.
 *
 * `data/app-scopes.json` lists every permission and which kind of app may
 * hold it. The Allow page, the tick boxes on "Create an app" and the page for
 * developers are drawn from those rows.
 *
 * What a row can never say is in this file. What a permission is, a read or a
 * send, comes from its name and never from the row. A change here is a code
 * change with its own review.
 */

/** The kinds of record a permission may name. Anything else is refused. */
export const APP_SCOPE_RESOURCES = [
  "conversations",
  "messages",
  "contacts",
  "tasks",
  "calls",
  "planner",
  "quotes",
  "drafts",
  "webhooks",
] as const;

/**
 * Names no permission may carry. The list above already keeps them out, so
 * this is a second line: adding one of them there fails the build too. What
 * finally keeps an app out of these parts is the check on each route.
 */
export const APP_NEVER = [
  "billing",
  "payments",
  "payment_requests",
  "money",
  "invoices",
  "team",
  "members",
  "users",
  "numbers",
  "phone_numbers",
  "ownership",
  "sign_in",
  "sessions",
  "keys",
  "api_keys",
  "tokens",
  "secrets",
  "erasure",
  "delete",
  "export",
  "trash",
  "settings",
  "workspace",
  "admin",
  "all",
  "everything",
] as const;

/** An app for one person changes nothing except through this one permission. */
export const PERSON_APP_DRAFT_SCOPE = "drafts:write";

/** read sees, write changes records, send texts a customer, draft waits for a person's press, manage subscribes webhooks. */
export type AppScopeKind = "read" | "write" | "send" | "draft" | "manage";

/**
 * What a permission is, from its name alone. Null means it is not a
 * permission: an unknown record or verb, or a pair that does not go together.
 */
export function appScopeKind(scope: unknown): AppScopeKind | null {
  if (typeof scope !== "string") return null;
  const parts = scope.split(":");
  if (parts.length !== 2) return null;
  const [resource, verb] = parts;
  if (!(APP_SCOPE_RESOURCES as readonly string[]).includes(resource)) return null;
  if ((APP_NEVER as readonly string[]).includes(resource) || (APP_NEVER as readonly string[]).includes(verb)) {
    return null;
  }
  if (resource === "drafts") return verb === "write" ? "draft" : null;
  if (resource === "webhooks") return verb === "manage" ? "manage" : null;
  if (verb === "read") return "read";
  if (verb === "write") return resource === "messages" ? null : "write";
  if (verb === "send" || verb === "send_new") return resource === "messages" ? "send" : null;
  return null;
}

const scopeSchema = z.strictObject({
  scope: z.string(),
  /** An app for one person, such as an AI app, may hold it. */
  person_app: z.boolean(),
  /** A bot for the company may hold it. */
  company_app: z.boolean(),
});

export type AppScopeRow = z.infer<typeof scopeSchema>;

/** The floor for one row, apart from the list it stands in. */
function scopeRowProblems(row: AppScopeRow): string[] {
  const kind = appScopeKind(row.scope);
  if (kind === null) return [`${row.scope} is not something an app can be allowed`];
  const problems: string[] = [];
  if (row.person_app && kind !== "read" && kind !== "draft") {
    problems.push(`${row.scope} would let an app for one person change or send something`);
  }
  if (kind === "manage" && row.person_app) {
    problems.push(`${row.scope} is for apps that act for a company`);
  }
  if (!row.person_app && !row.company_app) {
    problems.push(`${row.scope} can be held by nobody`);
  }
  return problems;
}

/**
 * What is wrong with a list of permissions, as sentences. Empty means the
 * list keeps to the floor. The build runs this over `data/app-scopes.json`.
 */
export function appScopeProblems(list: unknown): string[] {
  if (!Array.isArray(list) || list.length === 0) return ["the list of permissions is empty or unreadable"];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const [index, entry] of list.entries()) {
    const parsed = scopeSchema.safeParse(entry);
    if (!parsed.success) {
      const fields = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".") || "row"))];
      problems.push(`permission ${index + 1} is not a permission: ${fields.join(", ")}`);
      continue;
    }
    if (seen.has(parsed.data.scope)) problems.push(`${parsed.data.scope} is listed twice`);
    seen.add(parsed.data.scope);
    problems.push(...scopeRowProblems(parsed.data));
  }
  return problems;
}

/** Every permission, in the order of the file. */
export const APP_SCOPES: readonly AppScopeRow[] = rows;

/** Who is asking to hold a permission. */
export interface AppHolder {
  /** One person's app, or a bot for the company. */
  kind: "person" | "company";
  /**
   * May subscribe webhooks through the API. Read from the list of apps we
   * register, in the repository, and never from a row in the database.
   */
  subscribesWebhooks: boolean;
}

/**
 * May this kind of app hold this permission at all?
 *
 * The answer is no unless everything says yes: the permission is in the list
 * exactly once, its row keeps to the floor, the holder is one of the two
 * kinds, and what the permission is, taken from its name, is something that
 * kind may hold. A row that breaks the floor is not believed here even if it
 * somehow got past the build.
 */
export function appMayHold(holder: AppHolder, scope: string): boolean {
  const kind = appScopeKind(scope);
  if (kind === null) return false;
  const listed = APP_SCOPES.filter((entry) => entry?.scope === scope);
  if (listed.length !== 1) return false;
  const parsed = scopeSchema.safeParse(listed[0]);
  if (!parsed.success || scopeRowProblems(parsed.data).length > 0) return false;
  const row = parsed.data;

  const who: unknown = (holder as { kind?: unknown } | null | undefined)?.kind;
  if (who === "person") {
    return row.person_app && (kind === "read" || kind === "draft");
  }
  if (who !== "company") return false;
  if (!row.company_app) return false;
  if (kind === "manage") {
    return (holder as { subscribesWebhooks?: unknown }).subscribesWebhooks === true;
  }
  return true;
}

/**
 * The permissions an app ends up with: what it asked for, less whatever its
 * kind may not hold and whatever is outside the largest set in its record.
 * Asking for more gets nothing more, and an unknown permission is dropped.
 */
export function grantableAppScopes(
  holder: AppHolder,
  requested: readonly string[],
  largest: readonly string[],
): string[] {
  if (!Array.isArray(requested) || !Array.isArray(largest)) return [];
  const kept = new Set<string>();
  for (const scope of requested) {
    if (typeof scope === "string" && largest.includes(scope) && appMayHold(holder, scope)) kept.add(scope);
  }
  return APP_SCOPES.map((row) => row.scope).filter((scope) => kept.has(scope));
}
