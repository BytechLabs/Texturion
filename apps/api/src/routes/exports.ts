import { z } from "zod";
/**
 * Asking for a data export and collecting it.
 *
 * An export is a copy of every message, contact and note a business holds, so a member
 * cannot take one. It is built after the response goes out, because a busy workspace takes
 * longer than a request may, and a scheduled run finishes one that was cut short.
 *
 * Links are made when the list is read and last an hour, so a link in an old email cannot
 * outlive the export it points at.
 */
import { roleHasCapability, stateMachines } from '@loonext/shared';
import type { Capability, MemberRole } from '@loonext/shared';
import { Hono } from "hono";
import type { Context } from "hono";

import { alarmOnBulkContactAccess } from "../audit/bulk-contact-alarm";
import { recordAuditFromRequest } from "../audit/log";
import { requireCapability } from "../auth/company";
import { requireSignInProof } from "../auth/confirm-action";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { afterResponse } from "../http/after-response";
import { ApiError, errorResponse } from "../http/errors";
import { reportHandledFailure } from "../observability/capture";
import { dispositionOptions } from "../storage/disposition";
import { EXPORTS_BUCKET } from "../storage/buckets";
import { buildDataExports, listExportFileNames } from "../workspace/export";
import { parseJsonBody, parseWith, pathUuid, unwrap } from "./core/http";
import { exportZipLinks } from "./export-download";

export const exportsRoutes = new Hono<AppEnv>();

/** Long enough to download a big file, short enough that a leaked link dies. */
const DOWNLOAD_TTL_SECONDS = 60 * 60;
const FILE_SIGNING_BATCH = 100;
/** Recent exports worth showing. Older ones have expired anyway. */
const LIST_LIMIT = 5;

interface ExportRow {
  id: string;
  company_id: string;
  kind: string;
  status: "pending" | "running" | "ready" | "failed";
  storage_prefix: string | null;
  stored_files?: Record<string, string> | null;
  zip_sizes?: number[] | null;
  erasure_revoked_at?: string | null;
  row_counts: Record<string, number>;
  error: string | null;
  requested_at: string;
  completed_at: string | null;
  expires_at: string | null;
}

/** Every column the list and detail routes read. Named once so they cannot diverge. */
const EXPORT_COLUMNS =
  "id,company_id,kind,status,storage_prefix,stored_files,zip_sizes,row_counts,error,requested_at,completed_at,expires_at,erasure_revoked_at";

/**
 * Who may COLLECT an export, decided per export.
 *
 * #581/C13: the two GET routes were gated on `contacts.bulk` alone, and one of the
 * POSTs is not. The usage summary is deliberately behind `billing.manage` — it counts
 * messages, minutes and money and names nobody — and `bookkeeper` was given exactly
 * that pairing so somebody's accountant can see the bill without being able to read a
 * customer's texts. So a bookkeeper could START the export built for them and then had
 * no way to list it or download it. The file was written, charged for, and unreachable
 * by the only role that asked for it.
 *
 * The fix is per-row rather than a looser gate on the route, because the other kind
 * really is customer data: a workspace export is a copy of every message and contact.
 * Handing a bookkeeper the list route would hand them all of that.
 *
 * Fails CLOSED on a kind it does not recognise. A new export kind is then invisible
 * until somebody decides who may collect it, which is the safe direction: the
 * alternative is a new kind of customer data readable by whoever the default favoured.
 */
const EXPORT_KIND_CAPABILITY: Record<string, Capability> = {
  // Counts of messages, minutes and money. Names nobody.
  usage_summary: "billing.manage",
  // A copy of every message and contact.
  workspace: "contacts.bulk",
};

/**
 * The kinds this caller may collect — turned into the QUERY rather than applied to its
 * result.
 *
 * Asking the database for only the collectable kinds is what makes this structural: a
 * row the caller may not have cannot arrive in the first place, so no later addition to
 * the response shape can leak one by accident. It also makes `LIST_LIMIT` mean what it
 * says — a bookkeeper sees their five most recent usage summaries, rather than an empty
 * page because the workspace's five newest exports were all of a kind they cannot
 * collect. Same discipline as #106's number access, which is filtered SQL-side for the
 * same reason.
 *
 * Unknown kinds are absent, so a new one is invisible to everybody until somebody
 * decides who may collect it. That is the safe direction: the alternative is a new kind
 * of customer data readable by whoever the default happened to favour.
 */
function collectableKinds(role: MemberRole | undefined): string[] {
  if (role === undefined) return [];
  return Object.entries(EXPORT_KIND_CAPABILITY)
    .filter(([, capability]) => roleHasCapability(role, capability))
    .map(([kind]) => kind);
}

/** Begins right away instead of waiting up to fifteen minutes for the scheduled run. */
function startBuilding(c: Context<AppEnv>): void {
  const env = getEnv(c.env);
  afterResponse(
    c,
    buildDataExports(env).catch((error: unknown) => reportHandledFailure(env, "start-data-export", error)),
  );
}

exportsRoutes.post("/exports", requireCapability("contacts.bulk"), async (c) => {
  const unproved = await requireSignInProof(c, "export_data");
  if (unproved) return unproved;
  const companyId = c.get("companyId");
  const db = getDb(getEnv(c.env));

  const { data, error } = await db.rpc("request_data_export", {
    p_company_id: companyId,
    p_user_id: c.get("userId"),
  });
  if (error) throw new Error(`request_data_export failed: ${error.message}`);
  const result = data as { outcome: "queued" | "in_flight"; export_id: string };

  if (result.outcome === "in_flight") {
    // Cost protection: an export reads every row and writes a copy of it. The
    // second click is told about the first rather than quietly making another.
    return c.json({ export_id: result.export_id, already_building: true });
  }

  // #231: taking a copy of everything the business holds is exactly the kind
  // of privileged act the log exists for — and the departing-employee
  // signature the audit issue calls out by name.
  await recordAuditFromRequest(db, c, {
    companyId,
    action: "contacts.exported",
    targetType: "data_export",
    targetId: result.export_id,
    after: { scope: "workspace" },
  });

  // #497: the LOUDER of the two export paths had only the quiet half. A member
  // downloading a filtered contact CSV emails the owner within the hour (#345);
  // an admin requesting everything the business holds — every contact, message
  // and call — wrote a log row and nothing else. That is the departing-employee
  // signature #231 named, on the path that carries more.
  //
  // No count: this is built asynchronously and "everything" is not a quantity
  // the owner needs told. Never fires for the owner's own export.
  alarmOnBulkContactAccess(c, getEnv(c.env), db, {
    companyId,
    actorUserId: c.get("userId"),
    event: "workspace_exported",
    count: 0,
  });

  startBuilding(c);
  return c.json({ export_id: result.export_id, already_building: false }, 202);
});

/**
 * #304 — POST /v1/exports/usage: what a bookkeeper needs beside the invoice.
 *
 * GATED ON `billing.manage`, NOT `contacts.bulk`. This document contains no
 * customer data at all — no names, no numbers, no messages, only counts — and
 * gating it on the bulk-customer capability would lock out the BOOKKEEPER,
 * whose whole preset (#315) is the books and who is the person this exists for.
 *
 * `from` is required. An absent start would mean "since the beginning", which
 * is a different document; a bookkeeper works in periods and asking them to
 * name one is not friction, it is the point.
 *
 * No bulk-contact alarm fires: #231's alarm exists for customer data walking
 * out, and raising it on a count of segments would train an owner to ignore
 * the one that matters.
 */
const usageExportSchema = z.object({
  /** ISO instants. `to` absent means the period is still running. */
  from: z.iso.datetime(),
  to: z.iso.datetime().optional(),
});

exportsRoutes.post(
  "/exports/usage",
  requireCapability("billing.manage"),
  async (c) => {
    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));
    const body = await parseJsonBody(c, usageExportSchema);

    if (body.to && body.from > body.to) {
      throw new ApiError(
        "validation_failed",
        "The end of the period is before its start.",
        { key: "apiRefusals.periodEndsBeforeStart" },
      );
    }

    const { data, error } = await db.rpc("request_data_export", {
      p_company_id: companyId,
      p_user_id: c.get("userId"),
      p_kind: "usage_summary",
      p_filters: body,
    });
    if (error) throw new Error(`request_data_export failed: ${error.message}`);
    const result = data as { outcome: "queued" | "in_flight"; export_id: string };

    if (result.outcome === "in_flight") {
      return c.json({ export_id: result.export_id, already_building: true });
    }

    // WHICH period, not merely that somebody exported. A row saying only
    // "usage" cannot answer the question it exists to answer.
    await recordAuditFromRequest(db, c, {
      companyId,
      action: "usage.exported",
      targetType: "data_export",
      targetId: result.export_id,
      after: { from: body.from, to: body.to ?? null },
    });

    startBuilding(c);
    return c.json({ export_id: result.export_id, already_building: false }, 202);
  },
);

/**
 * The floor is `workspace.access`; which exports exist AS FAR AS THIS CALLER IS
 * CONCERNED is decided by [collectableKinds], in the query. An admin's list is
 * unchanged — they hold both capabilities — and a bookkeeper sees the usage summaries
 * they asked for and nothing else.
 */
exportsRoutes.get("/exports", requireCapability("workspace.access"), async (c) => {
  const companyId = c.get("companyId");
  const db = getDb(getEnv(c.env));
  const role = c.get("role");
  const kind = parseWith(z.enum(["workspace", "usage_summary"]).optional(), c.req.query("kind"));
  const kinds = collectableKinds(role).filter((allowed) => kind === undefined || allowed === kind);
  if (kinds.length === 0) return c.json({ data: [], next_cursor: null });

  const rows = unwrap<ExportRow[]>(
    await db
      .from("data_exports")
      .select(EXPORT_COLUMNS)
      .eq("company_id", companyId)
      .in("kind", kinds)
      .order("requested_at", { ascending: false })
      .limit(LIST_LIMIT),
    "data export list",
  );

  const data = await Promise.all(
    rows.map(async (row) => ({
      ...exportActions(row, role),
      id: row.id,
      kind: row.kind,
      status: row.status,
      row_counts: row.row_counts ?? {},
      error: row.error,
      requested_at: row.requested_at,
      completed_at: row.completed_at,
      expires_at: row.expires_at,
      files: await signFiles(c, row, false),
    })),
  );
  return c.json({ data, next_cursor: null });
});

/**
 * #722: what this member may do to the export now. An expired export has had
 * its objects swept, so it offers nothing even though its status is still ready.
 */
function exportActions(
  row: ExportRow,
  role: MemberRole,
): { allowed_actions: readonly string[] } {
  const expired = row.erasure_revoked_at != null ||
    (row.expires_at !== null && new Date(row.expires_at).getTime() <= Date.now());
  return {
    allowed_actions: expired
      ? []
      : stateMachines.allowedActions(
          stateMachines.dataExportMachine,
          row.status,
          role,
        ),
  };
}

/**
 * An expired export lists nothing, because its files are gone. The copy of a workspace
 * gets its links only once somebody has proved who they are, when it is downloaded. Until
 * then they lead to a page that says the link has ended, which older apps can show.
 */
async function signFiles(
  c: Context<AppEnv>,
  row: ExportRow,
  isProved: boolean,
): Promise<{ name: string; url: string; size_bytes?: number }[]> {
  if (!exportActions(row, c.get("role")).allowed_actions.includes("download")) return [];
  const env = getEnv(c.env);
  const db = getDb(env);
  if (row.kind === "workspace") {
    return exportZipLinks(env, db, row, isProved ? Date.now() + DOWNLOAD_TTL_SECONDS * 1000 : 0);
  }
  const prefix = row.storage_prefix;
  if (!prefix) return [];

  const bucket = db.storage.from(EXPORTS_BUCKET);
  const files = row.stored_files
    ? Object.entries(row.stored_files).toSorted(([left], [right]) => left.localeCompare(right))
    : (await listExportFileNames(db, prefix)).map((name) => [name, name] as const);
  const links: { name: string; url: string }[] = [];
  for (let start = 0; start < files.length; start += FILE_SIGNING_BATCH) {
    const batch = files.slice(start, start + FILE_SIGNING_BATCH);
    const paths = batch.map(([, objectName]) => `${prefix}/${objectName}`);
    const { data, error } = await bucket.createSignedUrls(
      paths, DOWNLOAD_TTL_SECONDS, dispositionOptions("text/csv"),
    );
    if (error) throw new Error(`export file signing failed: ${error.message}`);
    const urls = new Map(data.map(({ path, signedUrl }) => [path, signedUrl]));
    for (const [name, objectName] of batch) {
      const url = urls.get(`${prefix}/${objectName}`);
      if (!url) throw new Error(`export file signing failed for ${name}`);
      const download = new URL(url);
      download.searchParams.set("download", name);
      links.push({ name, url: download.toString() });
    }
  }
  return links;
}

/** One export with links that download it. */
exportsRoutes.get("/exports/:id", requireCapability("workspace.access"), async (c) => {
  const db = getDb(getEnv(c.env));
  const rows = unwrap<ExportRow[]>(
    await db
      .from("data_exports")
      .select(EXPORT_COLUMNS)
      .eq("company_id", c.get("companyId"))
      .eq("id", pathUuid(c, "id"))
      // The same filter as the list, so an export of a kind this caller may not collect
      // answers exactly as an id that does not exist. A 403 would confirm that this
      // workspace holds one, and there is nothing they could do with that except learn
      // it.
      .in("kind", collectableKinds(c.get("role") as MemberRole | undefined))
      .limit(1),
    "data export lookup",
  );
  const [row] = rows;
  if (!row) return errorResponse(c, "not_found", "No such export.");
  if (row.kind === "workspace") {
    const unproved = await requireSignInProof(c, "export_data");
    if (unproved) return unproved;
  }
  const role = c.get("role");
  return c.json({
    ...exportActions(row, role),
    id: row.id,
    kind: row.kind,
    status: row.status,
    row_counts: row.row_counts ?? {},
    error: row.error,
    requested_at: row.requested_at,
    completed_at: row.completed_at,
    expires_at: row.expires_at,
    files: await signFiles(c, row, true),
  });
});
