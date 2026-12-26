/**
 * Attachment orphan sweeper (SPEC §11; D19 §2 — "the sweep cron removes the
 * object"; #15/#16 storage-cost hardening). Four idempotent passes per run,
 * each selected by STATE (never "last run" bookkeeping), so re-runs and
 * overlaps are safe and a crash mid-batch just leaves work for the next run:
 *
 *   1. SOFT-DELETED ROWS (D19): files deleted along with their task or comment;
 *      this pass reclaims the Storage object AND hard-deletes the row once the
 *      grace window has passed. A file somebody deleted on its own (`trashed_at`)
 *      waits in the Trash instead, and trash/purge.ts removes it after 30 days.
 *   2. ORPHAN OBJECTS (#15): Storage objects in the attachments bucket with NO
 *      `attachments` row at all — the pre-claim-first ordering's leftovers and
 *      any residual crash debris. Invisible to pass 1 (which selects rows) and
 *      to the D30 accounting (which sums rows), so without this pass they are
 *      unbounded, unaccounted provider spend. Found by the
 *      api_orphan_attachment_objects anti-join, removed via the Storage API.
 *   3. GHOST ROWS (#15): live `attachments` rows whose object never landed
 *      (the claim-first crash window: claim committed, upload never happened).
 *      They hold D30 budget forever and 500 on download; hard-deleting the row
 *      releases both. Found by the api_ghost_attachment_rows anti-join.
 *   4. EGRESS RETENTION (#16): `egress_events` ledger rows older than two full
 *      billing periods are dropped — the alert/cap windows only ever read the
 *      current period, and an unbounded ledger would itself become a database
 *      cost center (cap-and-drop applies to our own tables too).
 *   5/6. THE SAME TWO ANTI-JOINS FOR MMS MEDIA (#263). Passes 2 and 3 cover the
 *      `attachments` bucket ONLY — both RPCs hardcode `bucket_id =
 *      'attachments'` — and text/picture message media lives in a different
 *      bucket (`mms-media`) against a different table (`message_attachments`).
 *      Nothing had ever swept it, so a crashed MMS send left objects that no read
 *      path could reach, no accounting counted (`mms_bytes` sums ROWS), and no
 *      pass would ever reclaim: billed forever. Reachable from both directions of
 *      media, since inbound stores its own copy the same upload-then-insert way.
 *      Pass 6 is the more urgent direction despite being the rarer one — a row
 *      with no object OVER-reports the customer's storage and makes a retry mint
 *      a signed URL Telnyx fetches a 404 from.
 *
 * Why a grace window: a signed download URL minted just before a soft-delete
 * is valid for up to ATTACHMENT_SIGNED_URL_TTL_SECONDS (300s). Waiting past
 * that ceiling means the sweep never yanks an object out from under an
 * in-flight download; the SAME window also guarantees passes 2/3 can never
 * race an in-flight upload (a Worker request lives seconds, not minutes).
 *
 * A pass failure is collected, the remaining passes still run (one broken arm
 * never starves the others), and the run rethrows at the end so the cron
 * still reports failure (the scheduled handler reports it). A per-batch Storage
 * failure inside a pass is logged and left retryable, as before.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { getDb } from "../db";
import type { Env } from "../env";
import { MMS_BUCKET } from "../messaging/media";
import { VOICEMAILS_BUCKET } from "../messaging/inbound-ring";
import { ATTACHMENTS_BUCKET } from "../routes/core/attachments";
import { EXPORTS_BUCKET } from "../workspace/export";
import { captureException, workerEnv } from "../observability/capture";

/**
 * Soft-deleted rows must age past the signed-URL TTL (300s) before the object
 * is reclaimed, so an in-flight download can't 404 mid-stream. 15 minutes is a
 * safe margin over that ceiling (and over any in-flight upload for the #15
 * orphan/ghost passes).
 */
export const SWEEP_GRACE_MS = 15 * 60 * 1000;

/** Rows reclaimed per run — bounds a single trigger's work (mirrors the webhook sweep). */
export const SWEEP_BATCH = 100;

/**
 * #16: egress ledger rows older than this are dropped. Two full billing
 * periods (62 days covers the longest pair of months) — the cap and the
 * 80%/100% alerts only ever sum the CURRENT period, so anything older is dead
 * weight; keeping one prior period leaves room for support inspection.
 */
export const EGRESS_RETENTION_MS = 62 * 24 * 60 * 60 * 1000;

interface DeletedAttachmentRow {
  id: string;
  storage_path: string;
  /** #240: a row's second object. Reclaimed with it, subject to the same check. */
  preview_path: string | null;
}

/**
 * §11 attachment sweeper: run all four reclamation passes (see the module
 * doc). Every pass runs even when an earlier one fails; failures are rethrown
 * together at the end.
 */
export async function sweepDeletedAttachments(env: Env): Promise<void> {
  const db = getDb(env);
  const cutoff = new Date(Date.now() - SWEEP_GRACE_MS).toISOString();

  const passes: readonly (readonly [string, () => Promise<void>])[] = [
    ["soft-deleted rows", () => sweepSoftDeletedRows(db, cutoff)],
    ["orphan objects", () => sweepOrphanObjects(db, cutoff)],
    ["ghost rows", () => sweepGhostRows(db, cutoff)],
    ["egress retention", () => sweepAgedEgressEvents(db)],
    // #263: the same two directions for the mms-media bucket.
    ["orphan mms objects", () => sweepOrphanMmsObjects(db, cutoff)],
    ["ghost mms rows", () => sweepGhostMmsRows(db, cutoff)],
    // #479: the two buckets that had no reclamation at all.
    ["orphan voicemail objects", () => sweepOrphanVoicemailObjects(db, cutoff)],
    ["ghost voicemail calls", () => sweepGhostVoicemailCalls(db, cutoff)],
    ["orphan export objects", () => sweepOrphanExportObjects(db, cutoff)],
  ];

  const failures: unknown[] = [];
  for (const [, run] of passes) {
    try {
      await run();
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(
      failures,
      `attachment sweep failed in ${failures.length} pass${failures.length === 1 ? "" : "es"}`,
    );
  }
}

/**
 * Pass 1 (D19 §2): reclaim the Storage object + row for attachments
 * soft-deleted longer than the grace window ago.
 */
async function sweepSoftDeletedRows(
  db: SupabaseClient,
  cutoff: string,
): Promise<void> {
  const { data, error } = await db
    .from("attachments")
    .select("id,storage_path,preview_path")
    .not("deleted_at", "is", null)
    .is("trashed_at", null)
    .lt("deleted_at", cutoff)
    .order("deleted_at", { ascending: true })
    .limit(SWEEP_BATCH);
  if (error) {
    throw new Error(`attachment sweep query failed: ${error.message}`);
  }

  const rows = (data ?? []) as DeletedAttachmentRow[];
  if (rows.length === 0) return;

  // Remove the Storage objects in one batched call, then hard-delete exactly the
  // rows whose objects we asked Storage to reclaim. remove() is idempotent — an
  // already-gone object is a no-op — so a partial prior run is safe to repeat.
  //
  // #240: BOTH objects on a row, and only the ones nothing else is using.
  //
  // A row has two objects since previews shipped, and since dedup an object can
  // be shared by several rows in the same company. Deleting an object a LIVE
  // row still points at would silently break somebody else's photo in another
  // thread — the kind of bug that arrives weeks later, from a customer, as "the
  // app lost my picture". The rows themselves are still hard-deleted either
  // way: what a shared object survives is the removal, not the bookkeeping.
  const candidates = rows.flatMap((row) =>
    row.preview_path ? [row.storage_path, row.preview_path] : [row.storage_path],
  );
  const { data: inUse, error: inUseError } = await db.rpc(
    "api_attachment_paths_in_use",
    { p_paths: candidates },
  );
  if (inUseError) {
    // Fail the pass rather than guess. Reclaiming on an unknown answer is the
    // one mistake here that destroys data.
    throw new Error(`attachment in-use check failed: ${inUseError.message}`);
  }
  const spokenFor = new Set(inUse as string[] | null);
  const paths = candidates.filter((path) => !spokenFor.has(path));
  if (paths.length > 0) {
    const { error: removeError } = await db.storage
      .from(ATTACHMENTS_BUCKET)
      .remove(paths);
    if (removeError) {
      // Leave the rows soft-deleted (still selectable) so the next run retries.
      console.error("attachment sweep storage remove failed:", removeError.message);
      void captureException(workerEnv(), "attachment sweep storage remove failed", {
        source: "cron",
        level: "warning",
      });
      return;
    }
  }

  const ids = rows.map((row) => row.id);
  const { error: deleteError } = await db
    .from("attachments")
    .delete()
    .in("id", ids);
  if (deleteError) {
    // Objects are gone but the rows remain: harmless (they point at absent
    // objects) and the next run re-issues an idempotent remove() then deletes.
    throw new Error(`attachment sweep row delete failed: ${deleteError.message}`);
  }
}

/**
 * Pass 2 (#15): garbage-collect bucket objects with no `attachments` row.
 * The anti-join runs in SQL (api_orphan_attachment_objects reads
 * storage.objects); the removal MUST go through the Storage API — deleting
 * the storage.objects row directly would leave the underlying file behind.
 */
async function sweepOrphanObjects(
  db: SupabaseClient,
  cutoff: string,
): Promise<void> {
  const { data, error } = await db.rpc("api_orphan_attachment_objects", {
    p_cutoff: cutoff,
    p_limit: SWEEP_BATCH,
  });
  if (error) {
    throw new Error(`orphan object scan failed: ${error.message}`);
  }
  const paths = (data ?? []) as string[];
  if (paths.length === 0) return;

  const { error: removeError } = await db.storage
    .from(ATTACHMENTS_BUCKET)
    .remove(paths);
  if (removeError) {
    // The objects are still row-less, so the next run re-selects and retries.
    console.error("orphan object remove failed:", removeError.message);
    void captureException(workerEnv(), "attachment orphan object remove failed", {
      source: "cron",
      level: "warning",
    });
  }
}

/**
 * Pass 3 (#15): hard-delete live rows whose Storage object never landed (the
 * claim-first crash window). No object exists, so there is nothing to remove —
 * dropping the row releases the D30 budget it holds and stops the broken
 * attachment from surfacing in lists.
 */
async function sweepGhostRows(db: SupabaseClient, cutoff: string): Promise<void> {
  const { data, error } = await db.rpc("api_ghost_attachment_rows", {
    p_cutoff: cutoff,
    p_limit: SWEEP_BATCH,
  });
  if (error) {
    throw new Error(`ghost row scan failed: ${error.message}`);
  }
  const ids = (data ?? []) as string[];
  if (ids.length === 0) return;

  const { error: deleteError } = await db
    .from("attachments")
    .delete()
    .in("id", ids);
  if (deleteError) {
    throw new Error(`ghost row delete failed: ${deleteError.message}`);
  }
}

/**
 * Pass 4 (#16): drop egress-ledger rows past the retention window so the
 * metering table stays bounded. State-selected and idempotent like the rest.
 */
async function sweepAgedEgressEvents(db: SupabaseClient): Promise<void> {
  const cutoff = new Date(Date.now() - EGRESS_RETENTION_MS).toISOString();
  const { error } = await db
    .from("egress_events")
    .delete()
    .lt("created_at", cutoff);
  if (error) {
    throw new Error(`egress retention delete failed: ${error.message}`);
  }
}

/**
 * Pass 5 (#263): garbage-collect `mms-media` objects with no
 * `message_attachments` row — the mirror of pass 2 for message media.
 *
 * Safe for inbound media as well as outbound: `messaging/inbound.ts` stores its
 * own copy in this bucket at the same {company}/{message}/{n} path before
 * inserting the row, so an object with no row is debris in both directions. The
 * grace cutoff is far longer than a Worker request, so the window between an
 * upload and its row insert is never swept out from under an in-flight send.
 */
async function sweepOrphanMmsObjects(
  db: SupabaseClient,
  cutoff: string,
): Promise<void> {
  const { data, error } = await db.rpc("api_orphan_mms_media_objects", {
    p_cutoff: cutoff,
    p_limit: SWEEP_BATCH,
  });
  if (error) {
    throw new Error(`mms orphan object scan failed: ${error.message}`);
  }
  const paths = (data ?? []) as string[];
  if (paths.length === 0) return;

  const { error: removeError } = await db.storage.from(MMS_BUCKET).remove(paths);
  if (removeError) {
    // Still row-less, so the next run re-selects and retries.
    console.error("mms orphan object remove failed:", removeError.message);
    void captureException(workerEnv(), "mms orphan object remove failed", {
      source: "cron",
      level: "warning",
    });
  }
}

/**
 * Pass 6 (#263): hard-delete `message_attachments` rows whose object is gone.
 *
 * The worse of the two residues, and the reason this direction exists at all:
 * `api_storage_usage` sums these rows into `mms_bytes`, so each one over-reports
 * what the customer is storing, and the retry path mints a signed URL for it that
 * Telnyx fetches a 404 from — a send that fails for a reason nobody can see.
 * Reachable when the #263 unwind removes an object but its row delete fails.
 */
async function sweepGhostMmsRows(
  db: SupabaseClient,
  cutoff: string,
): Promise<void> {
  const { data, error } = await db.rpc("api_ghost_mms_media_rows", {
    p_cutoff: cutoff,
    p_limit: SWEEP_BATCH,
  });
  if (error) {
    throw new Error(`mms ghost row scan failed: ${error.message}`);
  }
  const ids = (data ?? []) as string[];
  if (ids.length === 0) return;

  const { error: deleteError } = await db
    .from("message_attachments")
    .delete()
    .in("id", ids);
  if (deleteError) {
    throw new Error(`mms ghost row delete failed: ${deleteError.message}`);
  }
}

/**
 * Pass 7 (#479): garbage-collect `voicemails` objects with no calls row.
 *
 * The bucket that had no reclamation in either direction. A recording is
 * downloaded into our bucket and the Telnyx copy DELETED, so ours is the only
 * one — and if the calls-row stamp that follows fails, the audio is unreachable
 * by any read path and billed forever. Nothing had ever looked.
 *
 * Worth being blunt about what these objects are: a stranger's recorded voice,
 * sitting in a bucket that nothing in the product could enumerate. The cost was
 * the reason to build this; it is not the important half.
 */
async function sweepOrphanVoicemailObjects(
  db: SupabaseClient,
  cutoff: string,
): Promise<void> {
  const { data, error } = await db.rpc("api_orphan_voicemail_objects", {
    p_cutoff: cutoff,
    p_limit: SWEEP_BATCH,
  });
  if (error) {
    throw new Error(`voicemail orphan object scan failed: ${error.message}`);
  }
  const paths = (data ?? []) as string[];
  if (paths.length === 0) return;

  const { error: removeError } = await db.storage
    .from(VOICEMAILS_BUCKET)
    .remove(paths);
  if (removeError) {
    // Still row-less, so the next run re-selects and retries.
    console.error("voicemail orphan object remove failed:", removeError.message);
    void captureException(workerEnv(), "voicemail orphan object remove failed", {
      source: "cron",
      level: "warning",
    });
  }
}

/**
 * Pass 8 (#479): clear the voicemail pointer on calls whose audio is gone.
 *
 * THE ONLY PASS HERE THAT DOES NOT DELETE ITS ROW, and the asymmetry is the
 * point. An `attachments` or `message_attachments` row exists only to describe
 * an object, so one with no object is meaningless. A `calls` row is a record
 * that somebody phoned this business, and it outlives its audio.
 *
 * So this clears the POINTER and nothing else. Both fields, because the two
 * surfaces disagree about which one means "there is a voicemail": the calls list
 * draws its player from `voicemail_seconds` and the detail route derives
 * `has_voicemail` from `voicemail_path`. Clearing one would leave a play button
 * that 404s on exactly one screen, which is harder to diagnose than either
 * clearing both or clearing neither.
 *
 * The TRANSCRIPT stays, and so does the #367 intake. They are the words of a
 * customer who rang, and they are the only remaining record of what that person
 * wanted — worth more once the audio is gone, not less. Dropping them would turn
 * "we lost the recording" into "we lost the message".
 */
async function sweepGhostVoicemailCalls(
  db: SupabaseClient,
  cutoff: string,
): Promise<void> {
  const { data, error } = await db.rpc("api_ghost_voicemail_calls", {
    p_cutoff: cutoff,
    p_limit: SWEEP_BATCH,
  });
  if (error) {
    throw new Error(`voicemail ghost scan failed: ${error.message}`);
  }
  const ids = (data ?? []) as string[];
  if (ids.length === 0) return;

  const { error: clearError } = await db
    .from("calls")
    .update({ voicemail_path: null, voicemail_seconds: null })
    .in("id", ids);
  if (clearError) {
    throw new Error(`voicemail pointer clear failed: ${clearError.message}`);
  }
}

/**
 * Pass 9 (#479): garbage-collect `exports` objects with no live row.
 *
 * #378 built the reaper that makes the seven-day promise true, and it is driven
 * ENTIRELY by the `data_exports` row: find expired rows, list the prefix, remove
 * the objects, stamp `reaped_at`. Every step needs the row. Lose it — or fail
 * midway through a reap, which stamps nothing — and that prefix is never looked
 * at again.
 *
 * This is the worst orphan in the product and it is not close. An export is "a
 * copy of every message, contact and note the workspace holds"; an unreferenced
 * one is that copy sitting in a bucket with nothing tracking it, no expiry that
 * can fire, and no way for the deletion promise in DELETION.md to reach it.
 * #479 files it as a retention problem rather than a cost one, and that is the
 * right reading.
 */
async function sweepOrphanExportObjects(
  db: SupabaseClient,
  cutoff: string,
): Promise<void> {
  const { data, error } = await db.rpc("api_orphan_export_objects", {
    p_cutoff: cutoff,
    p_limit: SWEEP_BATCH,
  });
  if (error) {
    throw new Error(`export orphan object scan failed: ${error.message}`);
  }
  const paths = (data ?? []) as string[];
  if (paths.length === 0) return;

  const { error: removeError } = await db.storage
    .from(EXPORTS_BUCKET)
    .remove(paths);
  if (removeError) {
    console.error("export orphan object remove failed:", removeError.message);
    void captureException(workerEnv(), "export orphan object remove failed", {
      source: "cron",
      level: "warning",
    });
  }
}
