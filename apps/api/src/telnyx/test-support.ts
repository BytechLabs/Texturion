/**
 * Test-only helpers for the telnyx track (D13): the ONLY thing stubbed is the
 * network edge — global fetch. Product code runs the real supabase-js /
 * telnyx-client / stripe-node HTTP paths against these in-memory endpoints.
 *
 * FakeRest is a minimal PostgREST: enough of the filter/insert/update dialect
 * that supabase-js emits (eq/neq/in/is/not.is/lt, order, limit, on_conflict,
 * Prefer resolution/return) to exercise the real query code, failing loudly on
 * anything it does not understand.
 */
import { schemaViolationResponse } from "../test/schema-columns";
import { postgrestScalarText } from "../test/support";
import type { FetchRoute } from "../test/support";
import type { Env } from "../env";
import { EMAIL_URL, sentEmail } from "../test/email-support";

type Row = Record<string, unknown>;

interface TableSpec {
  rows: Row[];
  defaults: Row;
  /**
   * Column sets the real table declares UNIQUE. Without these, a route whose
   * behaviour on a duplicate is the whole point — "you already have a greeting
   * called X" — passes its test against a fake that happily writes the second
   * row.
   */
  unique: string[][];
}

const RESERVED_PARAMS = new Set([
  "select",
  "order",
  "limit",
  "offset",
  "on_conflict",
  "columns",
]);

function applyFilter(row: Row, column: string, expr: string): boolean {
  const value = row[column];
  if (expr === "is.null") return value === null || value === undefined;
  if (expr === "not.is.null") return value !== null && value !== undefined;
  if (expr.startsWith("eq.")) return String(value) === expr.slice(3);
  if (expr.startsWith("neq.")) return String(value) !== expr.slice(4);
  if (expr.startsWith("lt.")) return String(value) < expr.slice(3);
  if (expr.startsWith("gt.")) return String(value) > expr.slice(3);
  // Inclusive bounds. Lexicographic like their strict siblings above, which is
  // exact for the ISO timestamps every since-window in this codebase uses.
  if (expr.startsWith("lte.")) return String(value) <= expr.slice(4);
  if (expr.startsWith("gte.")) return String(value) >= expr.slice(4);
  if (expr.startsWith("in.(") && expr.endsWith(")")) {
    const list = expr
      .slice(4, -1)
      .split(",")
      .map((item) => item.replace(/^"(.*)"$/, "$1"));
    return list.includes(String(value));
  }
  throw new Error(`FakeRest: unsupported filter ${column}=${expr}`);
}

function rowMatches(row: Row, url: URL): boolean {
  for (const [key, expr] of url.searchParams.entries()) {
    if (RESERVED_PARAMS.has(key)) continue;
    if (key === "or") {
      // \`or=(a.is.null,b.lt.2026-…)\`: any one condition holds. Each is
      // "<column>.<operator>.<value>", and none of the values here hold commas.
      const conditions = expr.replaceAll(/^\(|\)$/g, "").split(",");
      const anyHolds = conditions.some((condition) => {
        const dot = condition.indexOf(".");
        return applyFilter(row, condition.slice(0, dot), condition.slice(dot + 1));
      });
      if (!anyHolds) return false;
      continue;
    }
    if (!applyFilter(row, key, expr)) return false;
  }
  return true;
}

function applyOrderAndLimit(rows: Row[], url: URL): Row[] {
  let result = [...rows];
  const order = url.searchParams.get("order");
  if (order) {
    const [column, direction] = order.split(".");
    const sign = direction === "desc" ? -1 : 1;
    result.sort((a, b) => {
      const left = postgrestScalarText(a[column]) ?? "";
      const right = postgrestScalarText(b[column]) ?? "";
      return left < right ? -sign : (left > right ? sign : 0);
    });
  }
  const limit = url.searchParams.get("limit");
  if (limit) result = result.slice(0, Number(limit));
  return result;
}

function parsePrefer(request: Request): {
  ignoreDuplicates: boolean;
  mergeDuplicates: boolean;
  representation: boolean;
} {
  const prefer = request.headers.get("Prefer") ?? "";
  return {
    ignoreDuplicates: prefer.includes("resolution=ignore-duplicates"),
    mergeDuplicates: prefer.includes("resolution=merge-duplicates"),
    representation: prefer.includes("return=representation"),
  };
}

export class FakeRest {
  private readonly env: Env;
  private readonly tables = new Map<string, TableSpec>();
  /** Nobody has an authenticator, and everybody confirmed a moment ago who they are. */
  private readonly rpcs = new Map<string, (args: Record<string, unknown>) => unknown>([
    ["user_has_verified_mfa", () => false],
    ["api_missing_proof", () => null],
  ]);
  private readonly users = new Map<string, { id: string; email: string }>();

  constructor(env: Env) {
    this.env = env;
  }

  /** Register a table with column defaults applied to every insert. */
  table(name: string, defaults: Row = {}, unique: string[][] = []): this {
    this.tables.set(name, { rows: [], defaults, unique });
    return this;
  }

  /** Insert a row directly (test seeding and the RPC simulators). */
  insert(name: string, row: Row): Row & { id: string } {
    const spec = this.tables.get(name);
    if (!spec) throw new Error(`FakeRest: table ${name} not registered`);
    const now = new Date().toISOString();
    const { id = crypto.randomUUID(), ...columns } = {
      ...structuredClone(spec.defaults),
      ...structuredClone(row),
    };
    if (typeof id !== "string") throw new TypeError(`FakeRest: ${name} id must be a string`);
    const full = {
      id,
      created_at: now,
      updated_at: now,
      ...columns,
    };
    spec.rows.push(full);
    return full;
  }

  rows(name: string): Row[] {
    const spec = this.tables.get(name);
    if (!spec) throw new Error(`FakeRest: table ${name} not registered`);
    return spec.rows;
  }

  rpc(name: string, handler: (args: Record<string, unknown>) => unknown): this {
    this.rpcs.set(name, handler);
    return this;
  }

  /** Register a GoTrue admin user for `auth.admin.getUserById`. */
  user(id: string, email: string): this {
    this.users.set(id, { id, email });
    return this;
  }

  /**
   * #110: faithful doubles of the paid-extra capacity RPCs (SQL covered by
   * supabase/tests): sync mirrors the billed quantity into the companies row
   * (raises fenced on the epoch); claim re-counts, shrinks the column to the
   * formula, and bumps the raise-fence epoch, returning the authoritative
   * desired quantity + the new epoch.
   */
  registerExtraCapacityRpcs(): this {
    this.rpc("sync_paid_extra_capacity", (args) => {
      const row = this.rows("companies").find(
        (r) => r.id === args.p_company_id,
      );
      if (!row) throw new Error("sync_paid_extra_capacity: company not found");
      const current = Number(row.paid_extra_numbers ?? 0);
      const epoch = Number(row.paid_capacity_epoch ?? 0);
      const billed = Number(args.p_billed);
      if (
        billed > current &&
        (args.p_expected_epoch == null || Number(args.p_expected_epoch) !== epoch)
      ) {
        return { applied: false, capacity: current, epoch };
      }
      row.paid_extra_numbers = billed;
      return { applied: true, capacity: billed, epoch };
    });
    this.rpc("claim_extra_lower", (args) => {
      const row = this.rows("companies").find(
        (r) => r.id === args.p_company_id,
      );
      if (!row) throw new Error("claim_extra_lower: company not found");
      const count = this.rows("phone_numbers").filter(
        (n) => n.company_id === args.p_company_id && n.status !== "released",
      ).length;
      const desired = Math.max(0, count - Number(args.p_included));
      const current = Number(row.paid_extra_numbers ?? 0);
      const epoch = Number(row.paid_capacity_epoch ?? 0) + 1;
      row.paid_capacity_epoch = epoch;
      row.paid_extra_numbers = Math.min(current, desired);
      return { allowed: current > desired, desired, count, epoch };
    });
    return this;
  }

  route(): FetchRoute {
    return async (url, request) => {
      if (!url.href.startsWith(this.env.SUPABASE_URL)) return undefined;

      const adminMatch = /^\/auth\/v1\/admin\/users\/([^/]+)$/.exec(url.pathname);
      if (adminMatch && request.method === "GET") {
        const user = this.users.get(adminMatch[1]);
        return user
          ? Response.json(user)
          : Response.json({ message: "user not found" }, { status: 404 });
      }

      const rpcMatch = /^\/rest\/v1\/rpc\/([A-Za-z0-9_]+)$/.exec(url.pathname);
      if (rpcMatch && request.method === "POST") {
        const handler = this.rpcs.get(rpcMatch[1]);
        if (!handler) {
          return Response.json(
            { message: `FakeRest: rpc ${rpcMatch[1]} not registered` },
            { status: 404 },
          );
        }
        const args = (await request
          .clone()
          .json()
          .catch(() => ({}))) as Record<string, unknown>;
        return Response.json(handler(args) ?? null);
      }

      const tableMatch = /^\/rest\/v1\/([A-Za-z0-9_]+)$/.exec(url.pathname);
      if (!tableMatch) return undefined;
      const spec = this.tables.get(tableMatch[1]);
      if (!spec) {
        return Response.json(
          { message: `FakeRest: table ${tableMatch[1]} not registered` },
          { status: 500 },
        );
      }

      // #750: refuse a column the real schema lacks, so a fake cannot invent one.
      const violation = schemaViolationResponse(
        request.method,
        url,
        request.method === "POST" || request.method === "PATCH"
          ? await request.clone().json().catch(() => undefined)
          : undefined,
      );
      if (violation) return violation;

      if (request.method === "GET") {
        const matched = applyOrderAndLimit(
          spec.rows.filter((row) => rowMatches(row, url)),
          url,
        );
        return Response.json(structuredClone(matched));
      }

      // supabase-js `count: "exact", head: true` → a HEAD request whose count
      // rides the PostgREST content-range header (no body).
      if (request.method === "HEAD") {
        const matched = spec.rows.filter((row) => rowMatches(row, url));
        return new Response(null, {
          status: 200,
          headers: {
            "content-range": `0-${Math.max(0, matched.length - 1)}/${matched.length}`,
          },
        });
      }

      if (request.method === "POST") {
        const body = await request.clone().json<Row | Row[]>();
        const incoming = Array.isArray(body) ? body : [body];
        const prefer = parsePrefer(request);
        const conflictColumns = (url.searchParams.get("on_conflict") ?? "")
          .split(",")
          .filter(Boolean);
        const landed: Row[] = [];
        for (const candidate of incoming) {
          const existing =
            conflictColumns.length > 0
              ? spec.rows.find((row) =>
                  conflictColumns.every(
                    (column) => String(row[column]) === String(candidate[column]),
                  ),
                )
              : undefined;
          // A UNIQUE constraint the real table declares, and the caller did
          // not name in on_conflict: PostgREST answers 23505, and so must this.
          if (
            !existing &&
            spec.unique.some((columns) =>
              spec.rows.some((row) =>
                columns.every(
                  (column) => String(row[column]) === String(candidate[column]),
                ),
              ),
            )
          ) {
            return Response.json(
              { code: "23505", message: "duplicate key value" },
              { status: 409 },
            );
          }
          if (existing) {
            if (prefer.ignoreDuplicates) continue;
            if (prefer.mergeDuplicates) {
              Object.assign(existing, structuredClone(candidate), {
                updated_at: new Date().toISOString(),
              });
              landed.push(existing);
              continue;
            }
            return Response.json(
              { code: "23505", message: "duplicate key value" },
              { status: 409 },
            );
          }
          landed.push(this.insert(tableMatch[1], candidate));
        }
        return prefer.representation
          ? Response.json(structuredClone(landed), { status: 201 })
          : new Response(null, { status: 201 });
      }

      if (request.method === "PATCH") {
        const patch = await request.clone().json<Row>();
        const prefer = parsePrefer(request);
        const matched = spec.rows.filter((row) => rowMatches(row, url));
        for (const row of matched) {
          Object.assign(row, structuredClone(patch), {
            updated_at: new Date().toISOString(),
          });
        }
        return prefer.representation
          ? Response.json(structuredClone(matched))
          : new Response(null, { status: 204 });
      }

      if (request.method === "DELETE") {
        const prefer = parsePrefer(request);
        // Remove every row matching the URL predicates in place (preserving the
        // array identity insert()/rows() share); return the removed set when a
        // representation is asked for (`.select()` after `.delete()`).
        const removed: Row[] = [];
        for (let i = spec.rows.length - 1; i >= 0; i--) {
          if (rowMatches(spec.rows[i], url)) {
            removed.unshift(spec.rows.splice(i, 1)[0]);
          }
        }
        return prefer.representation
          ? Response.json(structuredClone(removed))
          : new Response(null, { status: 204 });
      }

      throw new Error(
        `FakeRest: unsupported method ${request.method} on ${url.pathname}`,
      );
    };
  }
}

/**
 * Register faithful in-memory doubles of the two atomic-claim RPCs the §4.3 saga
 * calls on every run (claim_provisioning_lease at the top of resumeProvisioning,
 * claim_order_idempotency_key before every order POST). The SQL itself is the
 * source of truth; these mirror its outcomes over the FakeRest phone_numbers
 * table so any suite driving the real saga exercises the real code paths. Any
 * harness that reaches resumeProvisioning MUST install these.
 */
export function registerProvisioningRpcs(rest: FakeRest): void {
  // claim_provisioning_lease: atomic conditional lease claim. Returns the fresh
  // row when free/expired, null when another execution holds it.
  rest.rpc("claim_provisioning_lease", (args) => {
    const row = rest
      .rows("phone_numbers")
      .find((r) => r.id === args.p_row_id);
    if (!row) return null;
    const now = Date.now();
    const until =
      typeof row.provisioning_lease_until === "string"
        ? Date.parse(row.provisioning_lease_until)
        : null;
    if (until !== null && until >= now) return null; // held by another execution
    row.provisioning_lease_until = new Date(
      now + Number(args.p_lease_seconds) * 1000,
    ).toISOString();
    row.updated_at = new Date().toISOString();
    return structuredClone(row);
  });
  // close_out_dead_provisioning (#526): mark released the rows of a CANCELLED
  // workspace that provably never became a number.
  //
  // A faithful double of the predicate, NOT the place it is guarded. The clauses
  // are decided in SQL over a real database and each one is broken on its own in
  // supabase/tests/dead_provisioning.test.sql; what the suites over this double
  // pin is the layer TypeScript owns — which workspace is asked, when, and what
  // the caller does with the answer.
  rest.rpc("close_out_dead_provisioning", (args) => {
    const company = rest
      .rows("companies")
      .find((r) => r.id === args.p_company_id);
    if (!company) {
      throw new Error("close_out_dead_provisioning: company not found");
    }
    if (company.subscription_status !== "canceled") {
      return { eligible: false, closed: [] };
    }
    const now = Date.now();
    const closed: { id: string; telnyx_order_id: string | null }[] = [];
    for (const row of rest.rows("phone_numbers")) {
      if (row.company_id !== args.p_company_id) continue;
      if (row.source !== "provisioned") continue;
      if (row.status !== "provisioning" && row.status !== "provision_failed") continue;
      if (row.number_e164 != null) continue;
      if (row.telnyx_phone_number_id != null) continue;
      const lease =
        typeof row.provisioning_lease_until === "string"
          ? Date.parse(row.provisioning_lease_until)
          : null;
      if (lease !== null && lease > now) continue;
      row.status = "released";
      row.released_at = new Date().toISOString();
      closed.push({
        id: row.id as string,
        telnyx_order_id: (row.telnyx_order_id ?? null) as string | null,
      });
    }
    return { eligible: true, closed };
  });
  // claim_order_idempotency_key: COALESCE-claim — the same key on repeat calls.
  rest.rpc("claim_order_idempotency_key", (args) => {
    const row = rest
      .rows("phone_numbers")
      .find((r) => r.id === args.p_row_id);
    if (!row) return null;
    if (!row.telnyx_order_idempotency_key) {
      row.telnyx_order_idempotency_key = crypto.randomUUID();
    }
    return row.telnyx_order_idempotency_key;
  });
}

/**
 * The text-enablement twins (claim_text_enablement_lease +
 * claim_text_enablement_order_key over text_enablement_orders) — same §4.3
 * fail-safe pattern as {@link registerProvisioningRpcs}, for suites that drive
 * the real resumeTextEnablement saga.
 */
export function registerTextEnablementRpcs(rest: FakeRest): void {
  rest.rpc("claim_text_enablement_lease", (args) => {
    const row = rest
      .rows("text_enablement_orders")
      .find((r) => r.id === args.p_row_id);
    if (!row) return null;
    const now = Date.now();
    const until =
      typeof row.provisioning_lease_until === "string"
        ? Date.parse(row.provisioning_lease_until)
        : null;
    if (until !== null && until >= now) return null; // held by another execution
    row.provisioning_lease_until = new Date(
      now + Number(args.p_lease_seconds) * 1000,
    ).toISOString();
    row.updated_at = new Date().toISOString();
    return structuredClone(row);
  });
  rest.rpc("lapsed_text_enablement_orders", (args) => {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    return rest
      .rows("text_enablement_orders")
      .filter((row) => {
        if (!["pending", "action-required", "failed"].includes(String(row.status))) return false;
        if (row.ownership_verified_at || typeof row.expires_at !== "string") return false;
        if (args.p_phone_e164 && row.phone_e164 !== args.p_phone_e164) return false;
        const expires = Date.parse(row.expires_at);
        if (expires <= now) return true;
        const created = Date.parse(String(row.created_at));
        return Boolean(
          args.p_phone_e164 &&
            row.company_id !== args.p_company_id &&
            created <= now - day &&
            expires <= created + 7 * day,
        );
      })
      .map((row) => row.id);
  });
  rest.rpc("claim_text_enablement_order_key", (args) => {
    const row = rest
      .rows("text_enablement_orders")
      .find((r) => r.id === args.p_row_id);
    if (!row) return null;
    if (!row.telnyx_order_idempotency_key) {
      row.telnyx_order_idempotency_key = crypto.randomUUID();
    }
    return row.telnyx_order_idempotency_key;
  });
}

// ---------------------------------------------------------------------------
// Telnyx endpoint mock
// ---------------------------------------------------------------------------

export interface TelnyxCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  /** Request headers (e.g. to assert the §4.3 Idempotency-Key on an order POST). */
  headers: Headers;
}

type TelnyxHandler = (
  call: TelnyxCall,
  match: RegExpMatchArray,
) => unknown;

export class TelnyxMock {
  calls: TelnyxCall[] = [];
  private readonly handlers: {
    method: string;
    pattern: RegExp;
    handler: TelnyxHandler;
  }[] = [];

  private readonly fallbacks: {
    method: string;
    pattern: RegExp;
    handler: TelnyxHandler;
  }[] = [];

  on(method: string, pattern: RegExp, handler: TelnyxHandler): this {
    this.handlers.push({ method, pattern, handler });
    return this;
  }

  /**
   * A handler consulted only when no `on()` handler matched.
   *
   * #423 made this necessary: the poller now re-reads APPROVED registrations
   * (treating approval as terminal is what made a carrier revocation
   * undetectable), so every suite that seeds a healthy approved brand suddenly
   * needs a GET double for it — including the ones that are about something
   * else entirely. A fallback lets `setup()` answer "still verified" for the
   * healthy case while any test that cares still registers its own and wins.
   */
  fallback(method: string, pattern: RegExp, handler: TelnyxHandler): this {
    this.fallbacks.push({ method, pattern, handler });
    return this;
  }

  callsTo(method: string, pattern: RegExp): TelnyxCall[] {
    return this.calls.filter(
      (call) => call.method === method && pattern.test(call.path),
    );
  }

  route(): FetchRoute {
    return async (url, request) => {
      if (url.origin !== "https://api.telnyx.com") return undefined;
      const body = await request
        .clone()
        .json()
        .catch(() => undefined);
      const call: TelnyxCall = {
        method: request.method,
        path: url.pathname,
        query: url.searchParams,
        body,
        headers: new Headers(request.headers),
      };
      this.calls.push(call);
      for (const entry of [...this.handlers, ...this.fallbacks]) {
        if (entry.method !== request.method) continue;
        const match = url.pathname.match(entry.pattern);
        if (!match) continue;
        const result = entry.handler(call, match);
        return result instanceof Response ? result : Response.json(result ?? {});
      }
      return Response.json(
        { errors: [{ code: "test_unhandled", title: `no handler for ${request.method} ${url.pathname}` }] },
        // Not a 500: a read would be asked again, and wait between the tries.
        { status: 501 },
      );
    };
  }
}

/** A Telnyx-shaped error response for negative-path handlers. */
export function telnyxError(status: number, code: string, title = "error"): Response {
  return Response.json({ errors: [{ code, title }] }, { status });
}

// ---------------------------------------------------------------------------
// Email capture (billing's sendEmail is a real fetch to this endpoint)
// ---------------------------------------------------------------------------

export interface SentEmailCapture {
  to: string[];
  subject: string;
  text: string;
  html: string;
  from: string;
}

export function emailRoute(sent: SentEmailCapture[]): FetchRoute {
  return async (url, request) => {
    if (url.href !== EMAIL_URL) return undefined;
    sent.push(await sentEmail(request));
    return Response.json({ MessageId: `email_${sent.length}` });
  };
}
