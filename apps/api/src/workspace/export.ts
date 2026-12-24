/**
 * Builds the files behind a workspace's data export.
 *
 * It runs outside the request because a busy workspace holds more messages than one
 * request can read. Each table is written as numbered CSV parts of a thousand rows and
 * recorded as done after its last one, and the cursor lets a build that reaches the run's
 * part budget carry on in the middle of a table.
 *
 * Photos, files and voicemails are not copied here. `export-zip.ts` joins the parts into
 * one spreadsheet per table and adds the files when somebody downloads the export.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { getDb } from "../db";
import { resolveActorNames } from "../routes/core/attribution";
import { csvBytes, csvMoreBytes } from "../routes/core/csv";
import { unwrap } from "../routes/core/http";
import { EXPORT_TABLES } from "./export-tables";
import type { ExportTable } from "./export-tables";
import { buildConversationHistory } from './history-export';
import { buildUsageExport } from './usage-export';
import { buildTaskExport } from './tasks-export';
import { emailLayout } from "../email/html";
import { sendEmail } from "../email/resend";
import type { Env } from "../env";
import { captureException } from "../observability/capture";

export const EXPORTS_BUCKET = "exports";

/** #378: how many expired exports one daily run reclaims. */
const REAP_BATCH = 200;
const STORAGE_PAGE = 100;
const EXPORT_DOWNLOAD_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** Rows per query and per written part. */
const PAGE = 1000;
/**
 * Parts per cron run. Enough that most workspaces finish
 * in one pass, bounded so one enormous tenant cannot hold the run open. The
 * next run resumes at the table it stopped on.
 */
const MAX_PARTS_PER_RUN = 60;
/** Exports built per run. */
const MAX_EXPORTS_PER_RUN = 3;

/** Well under the 4 GB a plain zip can hold, because files are spread by id and not by size. */
const ZIP_BYTES = 1024 ** 3;
/** Each file is a request to storage, and one Worker run is allowed a thousand of them. */
const ZIP_FILES = 500;

/** Who or what a row is about, read through its parent so the spreadsheet can say it. */
const PARENT_COLUMNS: Record<string, string> = {
  contacts: "id,name,phone_e164",
  conversations: "id,contacts(name,phone_e164)",
  messages: "id,conversations!inner(id,contacts(name,phone_e164))",
  tasks: "id,title",
};

export interface ExportSummary {
  exports: number;
  parts: number;
  completed: number;
}

interface ExportCursor {
  afterId: string;
  afterSecondId?: string;
  parts: number;
  rows: number;
}

interface ExportRow {
  /** #304: `workspace` (the #227 dump) or `conversation_history`. */
  kind?: string;
  filters?: Record<string, unknown>;
  id: string;
  company_id: string;
  requested_by: string;
  storage_prefix: string;
  lease_token: string;
  stored_files: Record<string, string> | null;
  completed_tables: string[];
  row_counts: Record<string, number>;
  table_cursors: Partial<Record<string, ExportCursor>>;
}

interface ExportProgressUpdate {
  status?: "ready";
  completed_at?: string;
  expires_at?: string;
  completed_tables?: string[];
  row_counts?: Record<string, number>;
  table_cursors?: Partial<Record<string, ExportCursor>>;
  stored_files?: Record<string, string>;
  zip_sizes?: number[];
  releaseLease?: boolean;
}

class ExportLeaseLostError extends Error {
  constructor() {
    super();
    this.name = "ExportLeaseLostError";
  }
}

async function updateClaimedExport(
  db: SupabaseClient,
  row: ExportRow,
  patch: ExportProgressUpdate,
): Promise<void> {
  const { data, error } = await db.from("data_exports").update({
    status: patch.status,
    completed_at: patch.completed_at,
    expires_at: patch.expires_at,
    completed_tables: patch.completed_tables,
    row_counts: patch.row_counts,
    table_cursors: patch.table_cursors,
    stored_files: patch.stored_files,
    zip_sizes: patch.zip_sizes,
    lease_token: patch.releaseLease ? null : undefined,
    lease_expires_at: patch.releaseLease ? null : undefined,
  })
    .eq("company_id", row.company_id).eq("id", row.id).eq("lease_token", row.lease_token)
    .select("id").maybeSingle();
  if (error) throw new Error(`export progress update failed: ${error.message}`);
  if (!data) throw new ExportLeaseLostError();
}

export function exportPartName(table: string, number: number) {
  return `${table}-${String(number).padStart(4, "0")}.csv`;
}

function exportWriter(db: SupabaseClient, row: ExportRow, files: Record<string, string>) {
  return async (path: string, body: string | Uint8Array, contentType: string) => {
    const name = path.slice(row.storage_prefix.length + 1);
    // A worker that outlives its lease can write only its own objects.
    const objectName = `${row.lease_token}-${name}`;
    await putObject(db, `${row.storage_prefix}/${objectName}`, body, contentType);
    files[name] = objectName;
  };
}

/**
 * The queue drain. Never throws for one export's failure — a workspace whose
 * export breaks must not stop everyone else's, and the row records the reason
 * so the customer is told rather than left waiting forever.
 */
export async function buildDataExports(
  env: Env,
  now: Date = new Date(),
): Promise<ExportSummary> {
  const db = getDb(env);
  const summary: ExportSummary = { exports: 0, parts: 0, completed: 0 };

  const { data, error } = await db.rpc("claim_data_exports", { p_limit: MAX_EXPORTS_PER_RUN });
  if (error) throw new Error(`export claim failed: ${error.message}`);

  for (const row of (data ?? []) as unknown as ExportRow[]) {
    summary.exports += 1;
    try {
      // #304: two kinds share this queue, this bucket, this reaper and this
      // failure path. What differs is what gets written, so the dispatch is
      // here and nowhere else.
      let result;
      if (row.kind === "conversation_history") {
        result = await buildHistoryExport(db, row, now);
      } else if (row.kind === "usage_summary") {
        result = await buildUsageSummaryExport(db, row, now);
      } else if (row.kind === "tasks") {
        result = await buildTasksExport(db, row, now);
      } else {
        result = await buildOne(env, db, row, now);
      }
      summary.parts += result.parts;
      if (result.completed) summary.completed += 1;
    } catch (error_) {
      if (error_ instanceof ExportLeaseLostError) continue;
      const message = error_ instanceof Error ? error_.message : String(error_);
      // Told, not silently stuck. An export nobody hears about again is worse
      // than one that failed — the customer is waiting on a legal right.
      await db
        .from("data_exports")
        .update({
          status: "failed",
          error: message,
          completed_at: new Date().toISOString(),
          lease_token: null,
          lease_expires_at: null,
        })
        .eq("company_id", row.company_id)
        .eq("id", row.id)
        .eq("lease_token", row.lease_token);
      void captureException(
        env,
        `data export failed for company ${row.company_id}: ${message}`,
        { source: "cron" },
      );
    }
  }
  return summary;
}

async function buildOne(
  env: Env,
  db: SupabaseClient,
  row: ExportRow,
  now: Date,
): Promise<{ parts: number; completed: boolean }> {
  const prefix = row.storage_prefix;
  const files = { ...row.stored_files };
  const write = exportWriter(db, row, files);

  const done = new Set(row.completed_tables);
  const counts: Record<string, number> = { ...row.row_counts };
  const cursors = new Map(Object.entries(row.table_cursors));
  let parts = 0;

  for (const spec of EXPORT_TABLES) {
    if (done.has(spec.table)) continue;
    if (parts >= MAX_PARTS_PER_RUN) {
      await updateClaimedExport(db, row, { releaseLease: true });
      return { parts, completed: false };
    }

    const cursor = cursors.get(spec.table);
    let written = cursor?.rows ?? 0;
    let page = cursor?.parts ?? 0;
    let afterId = cursor?.afterId;
    let afterSecondId = cursor?.afterSecondId;
    for (;;) {
      const rows = await readWorkspaceExportPage(db, row.company_id, spec, afterId, afterSecondId);
      if (rows.length === 0) break;

      const cells = rows.map((entry) => Object.values(entry).map(cellText));
      await write(
        `${prefix}/${exportPartName(spec.table, page + 1)}`,
        page === 0 ? csvBytes([Object.keys(rows[0]), ...cells]) : csvMoreBytes(cells),
        "text/csv",
      );
      written += rows.length;
      parts += 1;
      page += 1;
      if (rows.length < PAGE) break;
      const last = rows[rows.length - 1];
      afterId = last[spec.key?.[0] ?? "id"] as string;
      afterSecondId = spec.key ? last[spec.key[1]] as string : undefined;
      if (parts >= MAX_PARTS_PER_RUN) {
        cursors.set(spec.table, { afterId, afterSecondId, parts: page, rows: written });
        await updateClaimedExport(db, row, {
          table_cursors: Object.fromEntries(cursors),
          stored_files: files,
          releaseLease: true,
        });
        return { parts, completed: false };
      }
    }

    counts[spec.table] = written;
    done.add(spec.table);
    cursors.delete(spec.table);
    await updateClaimedExport(db, row, {
      completed_tables: [...done], row_counts: counts, table_cursors: Object.fromEntries(cursors), stored_files: files,
    });
  }

  const zipSizes = unwrap<number[]>(
    await db.rpc("api_workspace_export_zip_sizes", {
      p_company: row.company_id,
      p_before: now.toISOString(),
      p_zip_bytes: ZIP_BYTES,
      p_zip_files: ZIP_FILES,
    }),
    "workspace export sizes",
  );
  // The email follows the stamp and only if it landed: a stamp that silently
  // failed would leave the row running and send this email on every run.
  await markExportReady(db, row, counts, files, zipSizes);
  await notifyReady(env, db, row);
  return { parts, completed: true };
}

function cellText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return typeof value === "string" ? value : JSON.stringify(value);
}

interface Customer {
  name: string | null;
  phone_e164: string | null;
}

interface Parent extends Partial<Customer> {
  title?: string;
  contacts?: Customer | null;
  conversations?: { contacts: Customer | null };
}

interface ReadRow extends Record<string, unknown> {
  active_parent?: Parent | null;
  customer?: Customer | null;
}

/** Puts the customer or the task first, so a row can be read without looking up its ids. */
function nameSubject(spec: ExportTable, row: ReadRow): Record<string, unknown> {
  const { active_parent: parent, customer: ownCustomer, ...columns } = row;
  if (spec.parent === "tasks") return { task: parent?.title ?? null, ...columns };
  const customer = ownCustomer ?? parent?.conversations?.contacts ?? parent?.contacts ?? parent;
  return spec.parent !== undefined || "contact_id" in columns
    ? { customer: customer?.name ?? null, customer_phone: customer?.phone_e164 ?? null, ...columns }
    : columns;
}

async function readWorkspaceExportPage(
  db: SupabaseClient,
  companyId: string,
  spec: ExportTable,
  afterId: string | undefined,
  afterSecondId: string | undefined,
): Promise<Record<string, unknown>[]> {
  const [firstKey, secondKey] = spec.key ?? ["id"];
  const parentJoin = spec.table === "attachments" ? "" : "!inner";
  const projection = spec.parent
    ? `active_parent:${spec.parent}${parentJoin}(${PARENT_COLUMNS[spec.parent]}),${spec.columns}`
    : (/\bcontact_id\b/.test(spec.columns)
      ? `customer:contacts(name,phone_e164),${spec.columns}`
      : spec.columns);
  let query = db.from(spec.table).select(projection).eq("company_id", companyId);
  if (spec.liveOnly) query = query.is("deleted_at", null);
  if (spec.parent) {
    query = query.eq("active_parent.company_id", companyId).is("active_parent.deleted_at", null);
  }
  if (spec.parent === "conversations") {
    query = query.is("active_parent.purged_at", null);
    if (spec.table === "attachments") {
      query = query.or("conversation_id.is.null,active_parent.not.is.null");
    }
  }
  if (spec.parent === "messages") {
    query = query.eq("active_parent.conversations.company_id", companyId)
      .is("active_parent.conversations.deleted_at", null)
      .is("active_parent.conversations.purged_at", null);
  }
  if (afterId) {
    query = secondKey && afterSecondId
      ? query.or(`${firstKey}.gt.${afterId},and(${firstKey}.eq.${afterId},${secondKey}.gt.${afterSecondId})`)
      : query.gt(firstKey, afterId);
  }
  query = query.order(firstKey);
  if (secondKey) query = query.order(secondKey);
  const { data, error } = await query.limit(PAGE);
  if (error) throw new Error(`export ${spec.table} read failed: ${error.message}`);

  const rows = ((data ?? []) as unknown as ReadRow[]).map((row) => nameSubject(spec, row));
  if (spec.table === "calls") {
    for (const row of rows) {
      if (row.voicemail_deleted_at) {
        row.voicemail_seconds = null;
        row.voicemail_transcript = null;
      }
      delete row.voicemail_deleted_at;
    }
  }
  if (spec.table === "company_members") {
    for (let start = 0; start < rows.length; start += 100) {
      const batch = rows.slice(start, start + 100);
      const names = await resolveActorNames(db, batch.map((row) => row.user_id as string));
      for (const row of batch) row.display_name = names.get(row.user_id as string) ?? null;
    }
  }
  return rows;
}

/**
 * #304 — one customer's history, written and finished in a single run.
 *
 * No resume state, unlike the workspace dump: it is one document and one CSV,
 * bounded by `HISTORY_MESSAGE_CAP`, so there is no half-written state worth
 * remembering. A failure leaves the row failed and the requester told, which
 * is the same contract the dump has.
 */
async function buildHistoryExport(
  db: SupabaseClient,
  row: ExportRow,
  now: Date,
): Promise<{ parts: number; completed: boolean }> {
  const prefix = row.storage_prefix;
  const files: Record<string, string> = {};

  const result = await buildConversationHistory(
    db,
    {
      exportId: row.id,
      companyId: row.company_id,
      requestedBy: row.requested_by,
      filters: (row.filters ?? {}),
      prefix,
      now,
    },
    exportWriter(db, row, files),
  );

  await markExportReady(db, row, { messages: result.messages, partial: result.partial ? 1 : 0 }, files);
  return { parts: 2, completed: true };
}

/**
 * #304 — the bookkeeper's window, written in one run.
 *
 * Same shape as the history export: two files, no resume state, and a receipt
 * that records whether the figures are final. `partial` here does not mean the
 * document is short — it means segments in the window have not yet been
 * reported to Stripe, so the invoice they land on has not been written.
 */
async function buildUsageSummaryExport(
  db: SupabaseClient,
  row: ExportRow,
  now: Date,
): Promise<{ parts: number; completed: boolean }> {
  const prefix = row.storage_prefix;
  const files: Record<string, string> = {};

  const result = await buildUsageExport(
    db,
    {
      exportId: row.id,
      companyId: row.company_id,
      filters: (row.filters ?? {}),
      prefix,
      now,
    },
    exportWriter(db, row, files),
  );

  await markExportReady(db, row, { segments: result.segments, partial: result.partial ? 1 : 0 }, files);
  return { parts: 2, completed: true };
}

/** #304 — the work, written in one run. Same shape as the other two. */
async function buildTasksExport(
  db: SupabaseClient,
  row: ExportRow,
  now: Date,
): Promise<{ parts: number; completed: boolean }> {
  const prefix = row.storage_prefix;
  const files: Record<string, string> = {};

  const result = await buildTaskExport(
    db,
    {
      companyId: row.company_id,
      requestedBy: row.requested_by,
      filters: (row.filters ?? {}),
      prefix,
      now,
    },
    exportWriter(db, row, files),
  );

  await markExportReady(db, row, {
    tasks: result.tasks,
    partial: result.withheld > 0 || result.capped ? 1 : 0,
  }, files);
  return { parts: 2, completed: true };
}

async function markExportReady(
  db: SupabaseClient,
  row: ExportRow,
  counts: Record<string, number>,
  files: Record<string, string>,
  zipSizes?: number[],
): Promise<void> {
  const completedAt = Date.now();
  await updateClaimedExport(db, row, {
    status: "ready",
    completed_at: new Date(completedAt).toISOString(),
    expires_at: new Date(completedAt + EXPORT_DOWNLOAD_WINDOW_MS).toISOString(),
    row_counts: counts,
    table_cursors: {},
    stored_files: files,
    zip_sizes: zipSizes,
    releaseLease: true,
  });
}

async function putObject(
  db: SupabaseClient,
  path: string,
  /**
   * #587: `Uint8Array` as well as `string`, because a CSV part now carries a
   * byte-order mark and the mark is bytes. These files are downloaded by the
   * customer and opened in Excel — the same reader the HTTP exports have, so
   * the same rule applies. The HTML and JSON parts stay strings.
   */
  body: string | Uint8Array,
  contentType: string,
): Promise<void> {
  const { error } = await db.storage
    .from(EXPORTS_BUCKET)
    .upload(path, new Blob([body], { type: contentType }), {
      contentType,
      upsert: true,
    });
  if (error) throw new Error(`export upload ${path} failed: ${error.message}`);
}

/** Tell the person who asked. A right nobody is told about is not served. */
async function notifyReady(
  env: Env,
  db: SupabaseClient,
  row: ExportRow,
): Promise<void> {
  try {
    const { data, error } = await db.auth.admin.getUserById(row.requested_by);
    if (error || !data.user?.email) return;
    const link = `${env.APP_ORIGIN}/settings/workspace`;
    const { id: emailId } = await sendEmail(env, {
      to: [data.user.email],
      subject: "Your Loonext data export is ready",
      text:
        "Your export is ready to download.\n\n" +
        `Get it here: ${link}\n\n` +
        "We delete it after 7 days. You can make a new one any time.\n",
      html: emailLayout(
        `<p>Your export is ready to download.</p>` +
          `<p><a href="${link}" style="color:#66801F;text-decoration:underline;">Get your export</a></p>` +
          `<p style="font-size:14px;color:#6E7163;">We delete it after 7 days. You can make a new one any time.</p>`,
      ),
    });

    // #386 ask 4: keep the id the delivery outcome is recorded against. An
    // access request asks whether the person actually got their data — an
    // accepted-id only says we handed a message to a queue, and a bounced
    // export link is worth knowing about inside the seven-day window rather
    // than after it closes.
    if (emailId) {
      await db
        .from("data_exports")
        .update({ notify_email_id: emailId })
        .eq("id", row.id);
    }
  } catch (error) {
    // The export IS ready and visible in settings; a failed email is worth
    // knowing about but must not mark a finished export as failed.
    void captureException(
      env,
      `data export ready-email failed for ${row.id}: ${
        error instanceof Error ? error.message : String(error)
      }`,
      { source: "cron", level: "warning" },
    );
  }
}


/**
 * #378 — delete the objects behind one export prefix.
 *
 * An export is, by its own header, "a copy of every message, contact and note
 * the workspace holds": the single most concentrated personal-data object this
 * system ever produces. Nothing deleted from this bucket until now — the
 * seven-day window was an ACCESS check (`routes/exports.ts` refuses to sign a
 * URL past `expires_at`), so "expired" meant invisible rather than gone.
 *
 * That made the export blob an undocumented survivor of D48's erasure. The
 * survivor list in docs/DELETION.md gets its integrity from being complete and
 * deliberate — opt-outs survive because a STOP belongs to the person who sent
 * it, consent artifacts survive at the CASL floor. Those are defended choices.
 * This one was an oversight, and one unaccounted survivor damages that document
 * more than the accounted ones do.
 */
export async function removeExportObjects(
  db: SupabaseClient,
  prefix: string,
): Promise<number> {
  const bucket = db.storage.from(EXPORTS_BUCKET);
  // Deleting during offset pagination would shift later files out of view.
  const names = await listExportFileNames(db, prefix);
  for (let start = 0; start < names.length; start += STORAGE_PAGE) {
    const paths = names.slice(start, start + STORAGE_PAGE).map((name) => `${prefix}/${name}`);
    const { error } = await bucket.remove(paths);
    if (error) throw new Error(`export object remove failed: ${error.message}`);
  }
  return names.length;
}

export async function listExportFileNames(db: SupabaseClient, prefix: string): Promise<string[]> {
  const bucket = db.storage.from(EXPORTS_BUCKET);
  const names: string[] = [];
  for (let offset = 0; ; offset += STORAGE_PAGE) {
    const { data, error } = await bucket.list(prefix, {
      limit: STORAGE_PAGE,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error) throw new Error(`export object list failed: ${error.message}`);
    const page = data ?? [];
    names.push(...page.filter((entry) => entry.id !== null).map((entry) => entry.name));
    if (page.length < STORAGE_PAGE) return names;
  }
}

/**
 * #378 — the reaper that makes the seven-day promise true.
 *
 * The completion email says "the download links are good for 7 days, after
 * which the export is deleted". That was enforced only as an ACCESS check:
 * past `expires_at` the API refuses to sign a URL, and the object stayed in
 * the bucket forever. Every export ever built was retained for every
 * workspace, with no cap, no ledger, no alert and nothing to reclaim it — the
 * uncapped cost centre the cost-protection mandate exists to kill, on the one
 * object that is far larger than any attachment.
 *
 * `reaped_at` rather than deleting the row: a customer looking at their export
 * history should see that they requested one and that it has since expired,
 * not a gap where it used to be. The row is a record of a request; the blob is
 * the data.
 */
export async function pruneExpiredExports(
  env: Env,
  now: Date = new Date(),
  db: SupabaseClient = getDb(env),
): Promise<{ reaped: number; objectsRemoved: number }> {
  const { data, error } = await db
    .from("data_exports")
    .select("id,storage_prefix")
    .lt("expires_at", now.toISOString())
    .in("status", ["ready", "failed"])
    .is("reaped_at", null)
    .is("erasure_revoked_at", null)
    .not("storage_prefix", "is", null)
    .limit(REAP_BATCH);
  if (error) throw new Error(`expired export query failed: ${error.message}`);

  const rows = (data ?? []) as { id: string; storage_prefix: string }[];
  let objectsRemoved = 0;
  let reaped = 0;

  for (const row of rows) {
    try {
      objectsRemoved += await removeExportObjects(db, row.storage_prefix);
      // Stamped only after the objects are gone. Stamping first would mean a
      // failure here leaves the row looking reaped while the copy of every
      // message in the workspace is still sitting in the bucket — the exact
      // shape of the bug this job exists to fix.
      const { error: stampError } = await db
        .from("data_exports")
        .update({ reaped_at: now.toISOString() })
        .eq("id", row.id)
        .is("reaped_at", null);
      if (stampError) throw new Error(stampError.message);
      reaped += 1;
    } catch (error_) {
      // One stuck export must not stop the others, and tomorrow's run retries
      // it: the row is still unstamped and still expired.
      void captureException(
        env,
        `export reap failed for ${row.id}: ${
          error_ instanceof Error ? error_.message : String(error_)
        }`,
        { source: "cron" },
      );
    }
  }

  return { reaped, objectsRemoved };
}
