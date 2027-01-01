/**
 * The attachments gallery (D21): one page of the photos and files behind a
 * conversation, or behind everything a customer has with the business. The
 * routes decide what the caller may see and hand over ids; this reads both
 * arms, merges them newest first, claims the page's egress and signs it.
 */
import type { Context } from "hono";

import {
  assertEgressWithinAllowance,
  companyPlanRow,
} from "../../attachments/egress";
import { resolveNumberAccess } from "../../auth/number-access";
import type { AppEnv } from "../../context";
import type { getDb } from "../../db";
import { encodeCursor } from "../../http/pagination";
import type { Cursor } from "../../http/pagination";
import { signObjects } from "../attachments";
import { ATTACHMENT_SIGNED_URL_TTL_SECONDS, ATTACHMENTS_BUCKET } from "./attachments";
import { keysetFilter, parseCursor, parseLimit, unwrap } from "./http";

const MMS_BUCKET = "mms-media";
const MMS_SIGNED_URL_TTL_SECONDS = 3600;
/** Canonical gallery source enum (T7.3). */
type GallerySource = "mms" | "note" | "task";

/** One merged gallery item, pre-signing. */
interface GalleryRow {
  id: string;
  source: GallerySource;
  file_name: string | null;
  content_type: string | null;
  size_bytes: number | null;
  created_at: string;
  /** Storage bucket + object key so the API mints the signed URL (never leaked). */
  bucket: string;
  objectPath: string;
  /**
   * #240: the object this grid actually renders, and its size.
   *
   * A gallery is a wall of thumbnails; fetching a 25 MB original for each one
   * was the single worst egress shape in the product. `objectPath` stays the
   * ORIGINAL — it is what `size_bytes` describes and what a download wants —
   * and these two carry what gets signed.
   */
  renderPath: string;
  renderBytes: number | null;
}

/** `kind` drives the Images | Files client-side tabs (T7.3). */
function attachmentKind(contentType: string | null): "image" | "file" {
  return contentType?.toLowerCase().startsWith("image/") ? "image" : "file";
}

function isVideo(contentType: string | null): boolean {
  return contentType?.toLowerCase().startsWith("video/") ?? false;
}

/**
 * Descending `(created_at, id)` comparison — the gallery's merge/sort order
 * (APP-FEATURES-V2 §4.2: "merges/sorts (created_at, id) DESC in the API layer").
 */
function galleryDesc(a: GalleryRow, b: GalleryRow): number {
  if (a.created_at !== b.created_at) {
    return a.created_at < b.created_at ? 1 : -1;
  }
  return a.id < b.id ? 1 : (a.id > b.id ? -1 : 0);
}

/** Keyset predicate for one arm: rows strictly before the cursor `(ts, id)`. */
function beforeCursor(row: { created_at: string; id: string }, cursor: Cursor): boolean {
  if (row.created_at !== cursor.ts) return row.created_at < cursor.ts;
  return row.id < cursor.id;
}

/** Whose photos and files a page holds, by id. */
interface GalleryOwners {
  conversationIds: string[];
  taskIds: string[];
}

/** How many of a customer's conversations and unlinked tasks the files list reads. */
const CUSTOMER_FILES_CEILING = 200;

/**
 * Everything a customer has with the business. One who wrote in again after a
 * closed conversation, or to another number, has more than one conversation, and
 * a task made without a conversation keeps its photos on itself. Conversations on
 * a number the caller can't see are left out.
 */
export async function customerFiles(
  c: Context<AppEnv>,
  db: ReturnType<typeof getDb>,
  contactId: string,
): Promise<GalleryOwners> {
  const companyId = c.get("companyId");
  const [access, conversations, tasks] = await Promise.all([
    resolveNumberAccess(db, { companyId, userId: c.get("userId"), role: c.get("role") }),
    db
      .from("conversations")
      .select("id,phone_number_id")
      .eq("company_id", companyId)
      .eq("contact_id", contactId)
      .is("deleted_at", null)
      .order("last_message_at", { ascending: false })
      .limit(CUSTOMER_FILES_CEILING),
    db
      .from("tasks")
      .select("id")
      .eq("company_id", companyId)
      .eq("contact_id", contactId)
      .is("conversation_id", null)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(CUSTOMER_FILES_CEILING),
  ]);
  return {
    conversationIds: unwrap<{ id: string; phone_number_id: string | null }[]>(
      conversations,
      "customer files conversations",
    )
      .filter((row) => access.levelFor(row.phone_number_id) !== "none")
      .map((row) => row.id),
    taskIds: unwrap<{ id: string }[]>(tasks, "customer files tasks").map((row) => row.id),
  };
}

/**
 * Arm 1 (MMS): message_attachments JOINed through messages for the
 * conversation scope (message_attachments has no conversation_id column).
 * Arm 2 (generic): the D19 attachments table, which denormalizes
 * conversation_id (so note AND task attachments arrive with no join), plus the
 * files of `taskIds`, the tasks that hang off no conversation. The two arms
 * have DIFFERENT join shapes, so they are fetched separately, tagged with a
 * `source`, merged, and sorted (created_at, id) DESC here, never in a single
 * SQL view. Cursor-paginated; each returned item carries a freshly-minted
 * short-lived signed URL.
 */
export async function galleryPage(
  c: Context<AppEnv>,
  db: ReturnType<typeof getDb>,
  { conversationIds, taskIds }: GalleryOwners,
) {
  const companyId = c.get("companyId");
  const limit = parseLimit(c, 25, 100);
  const cursor = parseCursor(c);
  if (conversationIds.length === 0 && taskIds.length === 0) {
    return c.json({ data: [], next_cursor: null });
  }

  // Over-fetch limit+1 per arm so the merged, sliced result is correct
  // regardless of how the page boundary falls across the two arms.
  const fetchCount = limit + 1;

  // Arm 1 — MMS: message_attachments JOINed through messages (SPEC §6: the
  // conversation scope lives on messages, not message_attachments). The
  // embedded `messages!inner(...)` filters to this conversation + company.
  interface MmsArmRow {
    id: string;
    storage_path: string;
    content_type: string | null;
    size_bytes: number | null;
    created_at: string;
  }
  let mmsQuery = db
    .from("message_attachments")
    .select(
      "id,storage_path,content_type,size_bytes,created_at," +
        "messages!inner(conversation_id,company_id,deleted_at)",
    )
    .eq("company_id", companyId)
    .in("messages.conversation_id", conversationIds)
    .is("messages.deleted_at", null)
    // #317: a reported file leaves the gallery for the whole workspace. This
    // route mints its own signed URLs, so without the filter it would be a
    // side door around the quarantine the /url route honours.
    .is("quarantined_at", null)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(fetchCount);
  if (cursor) mmsQuery = mmsQuery.or(keysetFilter("created_at", cursor));

  // Arm 2 — generic: the D19 table denormalizes conversation_id (no join).
  // Supplies both note and task attachments (task attachments for free, T7.2), and
  // those of the tasks that belong to no conversation. The function leaves out files
  // whose note is in the Trash, reported files, and files on a task comment, which
  // belong to the task's activity.
  interface GenericArmRow {
    id: string;
    owner_type: "note" | "task";
    storage_path: string;
    preview_path: string | null;
    preview_bytes: number | null;
    file_name: string | null;
    content_type: string | null;
    size_bytes: number | null;
    created_at: string;
  }
  const genericQuery = db.rpc("api_files", {
    p_company_id: companyId,
    p_conversation_ids: conversationIds,
    p_task_ids: taskIds,
    p_limit: fetchCount,
    ...(cursor ? { p_before_ts: cursor.ts, p_before_id: cursor.id } : {}),
  });

  // The period anchor rides along so the egress claim below is one RPC.
  const [mmsResult, genericResult, { currentPeriodStart }] = await Promise.all([
    mmsQuery,
    genericQuery,
    companyPlanRow(db, companyId),
  ]);
  const mmsRows = unwrap<unknown>(mmsResult, "gallery mms arm") as MmsArmRow[];
  const genericRows = unwrap<GenericArmRow[]>(
    genericResult,
    "gallery generic arm",
  );

  // Tag + normalize each arm into the merged shape. MMS storage_path may
  // carry the legacy `mms-media/` bucket prefix (SPEC §6) — strip for signing.
  const merged: GalleryRow[] = [
    ...mmsRows.map((row) => ({
      id: row.id,
      source: "mms" as const,
      file_name: null,
      content_type: row.content_type,
      size_bytes: row.size_bytes,
      created_at: row.created_at,
      bucket: MMS_BUCKET,
      objectPath: row.storage_path.replace(/^mms-media\//, ""),
      // #240: MMS media has no derivative and does not need one — every
      // inbound item is ≤1 MB by carrier limit (D28). The original IS the
      // bounded preview here.
      renderPath: row.storage_path.replace(/^mms-media\//, ""),
      renderBytes: row.size_bytes,
    })),
    ...genericRows.map((row) => ({
      id: row.id,
      source: row.owner_type,
      file_name: row.file_name,
      content_type: row.content_type,
      size_bytes: row.size_bytes,
      created_at: row.created_at,
      bucket: ATTACHMENTS_BUCKET,
      objectPath: row.storage_path,
      // #240: the preview when there is one; the original otherwise, which
      // is what every row did before this shipped.
      renderPath: row.preview_path ?? row.storage_path,
      renderBytes: row.preview_path ? row.preview_bytes : row.size_bytes,
    })),
  ];

  // Defensive: if a cursor round-trip ever admits a boundary row, drop any
  // item not strictly before the cursor before sorting.
  const scoped = cursor
    ? merged.filter((row) => beforeCursor(row, cursor))
    : merged;
  scoped.sort(galleryDesc);

  const hasMore = scoped.length > limit;
  const pageRows = hasMore ? scoped.slice(0, limit) : scoped;
  const nextCursor =
    hasMore && pageRows.length > 0
      ? encodeCursor({
          ts: pageRows[pageRows.length - 1].created_at,
          id: pageRows[pageRows.length - 1].id,
        })
      : null;

  // #16: claim the page's egress (per-bucket subtotals, one shared pool)
  // BEFORE any signing — over the allowance the page 402s usage_cap_reached
  // and nothing is signed; a claim error signs nothing (fail closed). NULL
  // sizes claim 0, matching the /v1/attachments/:id/url route's posture.
  const claim = (rows: readonly GalleryRow[]) =>
    assertEgressWithinAllowance(
      db,
      companyId,
      // #240: claim what is actually SERVED. Charging the original's size for
      // a 200 KB preview would spend a workspace's allowance on bytes that
      // never left — the opposite of what serving derivatives is for.
      rows.map((row) => ({
        bucket: row.bucket,
        path: row.renderPath,
        sizeBytes: row.renderBytes,
      })),
      MMS_SIGNED_URL_TTL_SECONDS,
      currentPeriodStart,
    );
  // D343: nothing of a video but its picture is fetched before somebody plays it, and the
  // player asks for its own link then. Claiming 25 MB for each one listed would empty the
  // allowance.
  const shown = pageRows.filter((row) => !isVideo(row.content_type) || row.renderPath !== row.objectPath);
  await claim(shown);

  // Sign the page (short-lived), the single authorize+sign point.
  // #317: the disposition follows the type. This is the gallery for a
  // thread, so most rows ARE inline images and stay that way, but a PDF
  // a customer texted in reaches this list too, and it gets a download
  // like it does on the single-attachment route.
  const ttlOf = (row: GalleryRow) =>
    row.bucket === MMS_BUCKET
      ? MMS_SIGNED_URL_TTL_SECONDS
      : ATTACHMENT_SIGNED_URL_TTL_SECONDS;
  const sign = async (rows: readonly GalleryRow[]) => {
    const signed = await signObjects(
      db,
      rows.map((row) => ({
        bucket: row.bucket,
        path: row.renderPath,
        ttlSeconds: ttlOf(row),
        contentType: row.content_type,
      })),
    );
    return rows.map((row, index) => ({ row, result: signed[index] }));
  };
  const signed = await sign(shown);

  // A photo whose preview is gone is served whole, instead of missing from the page.
  const lost = signed.filter(({ row, result }) =>
    "error" in result && result.isGone && row.renderPath !== row.objectPath && !isVideo(row.content_type));
  const wholes = lost.map(({ row }) => ({ ...row, renderPath: row.objectPath, renderBytes: row.size_bytes }));
  if (wholes.length > 0) {
    await claim(wholes);
    for (const again of await sign(wholes)) {
      signed[shown.findIndex((row) => row.id === again.row.id)] = again;
    }
  }

  const signedById = new Map(
    signed
      // A video whose picture is gone still plays.
      .filter(({ row, result }) => !("error" in result && result.isGone && isVideo(row.content_type)))
      .map((item) => [item.row.id, item]),
  );
  const data = pageRows.flatMap((listed) => {
    const { row, result } = signedById.get(listed.id) ?? {
      row: listed,
      result: { url: "", expiresAt: new Date(Date.now() + ttlOf(listed) * 1000).toISOString() },
    };
    if ("error" in result) {
      const reason = `gallery signed URL failed (${row.bucket}/${row.renderPath}): ${result.error}`;
      if (!result.isGone) throw new Error(reason);
      // One lost file must not take every other photo with it.
      console.error(reason);
      return [];
    }
    return [{
      id: row.id,
      source: row.source,
      kind: attachmentKind(row.content_type),
      file_name: row.file_name,
      content_type: row.content_type,
      size_bytes: row.size_bytes,
      created_at: row.created_at,
      url: result.url,
      expires_at: result.expiresAt,
      ttl_seconds: ttlOf(row),
      // #240: which object this URL points at. `size_bytes` stays the
      // ORIGINAL's (it is what a "12.4 MB" label means and what a download
      // will cost), so a client opening a lightbox needs this to know the
      // grid's URL is not the full-size bytes.
      variant: row.renderPath === row.objectPath ? "original" : "preview",
    }];
  });

  return c.json({ data, next_cursor: nextCursor });
}
