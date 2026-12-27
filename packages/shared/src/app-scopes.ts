import { z } from "zod";

import rows from "../data/app-scopes.json" with { type: "json" };

/**
 * D275: what a connected app may be allowed to do, as data.
 *
 * `data/app-scopes.json` lists every permission and which kind of app may
 * hold it. The Allow page, the tick boxes on "Create an app" and the page for
 * developers are drawn from those rows, so a new permission is a new row.
 *
 * What a row can never say is in this file. A change here is a code change
 * with its own review.
 */

/**
 * Parts of the product no app reaches, whatever it was allowed. There is no
 * permission for any of them, and a row that names one is refused.
 */
export const APP_NEVER = [
  "billing",
  "payments",
  "money",
  "team",
  "members",
  "numbers",
  "ownership",
  "sign_in",
  "sessions",
  "keys",
  "tokens",
  "secrets",
  "erasure",
  "trash",
  "settings",
  "workspace",
  "admin",
  "all",
  "everything",
] as const;

/** An app for one person changes nothing except through this one permission. */
export const PERSON_APP_DRAFT_SCOPE = "drafts:write";

const scopeSchema = z.strictObject({
  scope: z.string().regex(/^[a-z][a-z_]*:[a-z][a-z_]*$/),
  /** read sees, write changes records, send texts a customer, draft waits for a person's press, manage subscribes webhooks. */
  kind: z.enum(["read", "write", "send", "draft", "manage"]),
  /** An app for one person, such as an AI app, may hold it. */
  person_app: z.boolean(),
  /** A bot for the company may hold it. */
  company_app: z.boolean(),
  /** Granting it asks the owner for proof at that moment. */
  asks_proof: z.boolean(),
  /** Only an app in the list we register may hold it, never a company's own. */
  registered_apps_only: z.boolean(),
});

export type AppScopeRow = z.infer<typeof scopeSchema>;

/** The floor for one row, apart from the list it stands in. */
function scopeRowProblems(row: AppScopeRow): string[] {
  const problems: string[] = [];
  const [resource, verb] = row.scope.split(":");
  if ((APP_NEVER as readonly string[]).includes(resource) || (APP_NEVER as readonly string[]).includes(verb)) {
    problems.push(`${row.scope} names something no app reaches`);
  }
  if ((row.kind === "read") !== (verb === "read")) {
    problems.push(`${row.scope} must be a read if and only if it says read`);
  }
  if (row.kind === "draft" && row.scope !== PERSON_APP_DRAFT_SCOPE) {
    problems.push(`${row.scope} cannot be a draft, there is one draft permission`);
  }
  if (row.person_app && row.kind !== "read" && row.scope !== PERSON_APP_DRAFT_SCOPE) {
    problems.push(`${row.scope} would let an app for one person change or send something`);
  }
  if (!row.person_app && !row.company_app) {
    problems.push(`${row.scope} can be held by nobody`);
  }
  if ((row.kind === "manage") !== row.registered_apps_only) {
    problems.push(`${row.scope} must be for registered apps if and only if it manages`);
  }
  if (row.registered_apps_only && !row.company_app) {
    problems.push(`${row.scope} is for registered apps, which act for a company`);
  }
  if (row.asks_proof && row.kind !== "send" && row.kind !== "write") {
    problems.push(`${row.scope} asks for proof but changes nothing`);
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
export const APP_SCOPES: readonly AppScopeRow[] = rows as AppScopeRow[];

/** Who is asking to hold a permission. */
export interface AppHolder {
  /** One person's app, or a bot for the company. */
  kind: "person" | "company";
  /** In the list we register, read from the repository and never from a database row. */
  registered: boolean;
}

/**
 * May this kind of app hold this permission at all?
 *
 * The rows are asked first and the floor second, each on its own: a row that
 * breaks the floor is not believed here even if it somehow got past the build.
 * A permission that is not in the list is held by nobody.
 */
export function appMayHold(holder: AppHolder, scope: string): boolean {
  const row = APP_SCOPES.find((entry) => entry.scope === scope);
  if (!row) return false;
  if (!scopeSchema.safeParse(row).success || scopeRowProblems(row).length > 0) return false;
  if (row.registered_apps_only && !holder.registered) return false;
  if (holder.kind === "person") {
    return row.person_app && (row.kind === "read" || row.scope === PERSON_APP_DRAFT_SCOPE);
  }
  return row.company_app;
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
  const kept = new Set<string>();
  for (const scope of requested) {
    if (largest.includes(scope) && appMayHold(holder, scope)) kept.add(scope);
  }
  return APP_SCOPES.map((row) => row.scope).filter((scope) => kept.has(scope));
}
