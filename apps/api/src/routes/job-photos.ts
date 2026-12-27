/**
 * #294 — a job's photos, shared with the customer who paid for the work.
 *
 * ## Why a page rather than a text
 *
 * This issue names a constraint nobody had written down: the best job
 * documentation is structurally internal-only. A full-resolution photo of a serial
 * plate or a hairline crack has to travel as a NOTE (25 MB), because a text is
 * capped at 1 MB per image and three images per message by the carriers. So the
 * pictures worth keeping are exactly the ones a customer could never receive, and
 * "here is everything we did" over MMS means picking three of them and hoping the
 * compression leaves something readable.
 *
 * A page fixes that by not being a text: it serves the note-quality set, in the
 * order the work happened, with the before and after already labelled.
 *
 * ## The first consumer of D75, and it stays inside it
 *
 * `public_links` was built by #335 and used by nothing. Everything here is that
 * primitive: 256-bit token, hash-only storage, purpose checked rather than
 * inferred, expiry required, one failure response for every failure, fails closed.
 * The only decisions this file makes are the ones D75 left to the feature — how
 * long, and what the page may show.
 *
 * ## What the page may show, and the reasoning
 *
 * The photos, their labels, their times, and the business's name. NOT the
 * customer's name, address, or phone; NOT the crew member's name; NOT the note
 * bodies. The customer already knows their own address, so putting it on the page
 * adds risk without adding anything — and this is a URL that lives in SMS logs and
 * browser history. The crew's names are withheld for the same reason a homeowner
 * does not need the roster of the company they hired.
 *
 * Note BODIES are the sharpest exclusion. A note is where a tech writes "customer
 * seems confused about what she already paid for" — internal by construction. The
 * photos are the record being shared; the commentary around them is not.
 */
import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from "zod";

import { companyPlanRow, EGRESS_ALLOWANCE_BYTES, egressPeriodStart } from "../attachments/egress";
import { recordAuditFromRequest } from "../audit/log";
import { requireCapability } from "../auth/company";
import { requireConversationAccess } from "../auth/number-access";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { ApiError, errorResponse } from "../http/errors";
import {
  callerCountry,
  publicLinkGuard,
  publicLinkNotAvailable,
} from "../public-links/guard";
import {
  mintPublicLink,
  resolvePublicLink,
  revokeLinksForSubject,
  revokePublicLink,
} from "../public-links/tokens";
import { loadSendView, sendTextToConversation } from "../messaging/send-text";
import { signObjects } from "./attachments";
import { parseJsonBody, parseOptionalJsonBody, pathUuid, unwrap } from "./core/http";
import { requireTask } from "./task-activity";
import { jobPhotosSms, resolveLocale, WORK_PHASES } from "@loonext/shared";

/** Authenticated: the crew mints and revokes. Mounted under /v1. */
export const jobPhotoShareRoutes = new Hono<AppEnv>();

/** Unauthenticated: the customer opens. Mounted at the root, outside /v1. */
export const publicJobPhotoRoutes = new Hono<AppEnv>();

/**
 * Thirty days.
 *
 * D75 requires an expiry and leaves the number to the feature. Thirty days is long
 * enough that a link texted on Friday still opens when somebody gets to it, and
 * short enough that a record of the inside of a house does not sit on the public
 * internet for a year. A customer who needs it later can be sent another; a link
 * nobody can revoke because everybody forgot about it is the failure D75 exists to
 * prevent.
 */
const SHARE_DAYS = 30;

export const shareSchema = z.object({
  /** Reserved for a future "expires sooner" control; absent means the default. */
  days: z.number().int().min(1).max(SHARE_DAYS).optional(),
});

export const phaseSchema = z.object({ work_phase: z.enum(WORK_PHASES).nullable() });

/**
 * The refusal for a job the caller may not share, or null when they may: 404 for
 * a job that is missing, deleted, another workspace's or on a line hidden from
 * the caller, 403 for one on a line they may only take notes on.
 */
async function refuseShare(
  c: Context<AppEnv>,
  db: ReturnType<typeof getDb>,
  taskId: string,
  includeDeleted = false,
): Promise<Response | null> {
  const companyId = c.get("companyId");
  let query = db
    .from("tasks")
    .select("id,conversation_id")
    .eq("id", taskId)
    .eq("company_id", companyId);
  if (!includeDeleted) query = query.is("deleted_at", null);
  const { data, error } = await query.limit(1);
  if (error) throw new Error(`task lookup failed: ${error.message}`);
  const task = (data ?? [])[0] as { conversation_id: string | null } | undefined;
  if (!task) return errorResponse(c, "not_found", "No such task.");
  if (task.conversation_id) {
    try {
      await requireConversationAccess(db, {
        companyId,
        userId: c.get("userId"),
        role: c.get("role"),
        conversationId: task.conversation_id,
        need: "text",
      });
    } catch (error_) {
      // A hidden line answers exactly as a wrong id does, so it cannot be enumerated.
      if (error_ instanceof ApiError && error_.code === "not_found") {
        return errorResponse(c, "not_found", "No such task.");
      }
      throw error_;
    }
  }
  return null;
}

/**
 * POST /v1/tasks/:id/photos/share — mint a link to this job's photos.
 *
 * Gated on `conversations.send` plus text access to the job's line, the same
 * two checks as texting that customer, because handing them a link is sending
 * them something. The tech who did the work is the one standing in front of the
 * customer saying "I'll send you the pictures", so this is a member's action,
 * not an admin's. A member held to notes on the line, or denied it, cannot send
 * the link either; a job with no conversation has no line to check.
 */
jobPhotoShareRoutes.post(
  "/tasks/:id/photos/share",
  requireCapability("conversations.send"),
  async (c) => {
    const taskId = pathUuid(c, "id");
    const db = getDb(getEnv(c.env));
    const body = await parseOptionalJsonBody(c, shareSchema);

    // The task must be this workspace's and still live. Checked before minting so
    // a token can never outlive the thing it points at.
    const refused = await refuseShare(c, db, taskId);
    if (refused) return refused;

    const expiresAt = new Date(Date.now() + (body.days ?? SHARE_DAYS) * 86_400_000);
    const { url } = await mintPhotoLink(c, db, taskId, expiresAt);
    return c.json({
      // The ONLY time the plaintext exists outside the customer's hands.
      url,
      expires_at: expiresAt.toISOString(),
    });
  },
);

/** Another link to the task's photos. Earlier ones keep opening, since a customer may hold one; stopping ends them all. */
async function mintPhotoLink(
  c: Context<AppEnv>,
  db: ReturnType<typeof getDb>,
  taskId: string,
  expiresAt: Date,
): Promise<{ id: string; url: string }> {
  const companyId = c.get("companyId");
  const link = await mintPublicLink(db, {
    companyId,
    purpose: "photo_set",
    subjectType: "task_photos",
    subjectId: taskId,
    expiresAt,
    actorUserId: c.get("userId"),
  });
  await recordAuditFromRequest(db, c, {
    companyId,
    action: "job_photos.shared",
    targetType: "task",
    targetId: taskId,
    after: { expires_at: expiresAt.toISOString() },
  });
  return { id: link.id, url: `${getEnv(c.env).APP_ORIGIN}/photos/${link.token}` };
}

/**
 * POST /v1/tasks/:id/photos/send: text the customer their photos, in their language,
 * in the conversation the task belongs to (D224).
 */
jobPhotoShareRoutes.post(
  "/tasks/:id/photos/send",
  requireCapability("conversations.send"),
  async (c) => {
    const taskId = pathUuid(c, "id");
    const companyId = c.get("companyId");
    const env = getEnv(c.env);
    const db = getDb(env);
    const refused = await refuseShare(c, db, taskId);
    if (refused) return refused;

    const [task] = unwrap<{ conversation_id: string | null }[]>(
      await db.from("tasks").select("conversation_id").eq("company_id", companyId).eq("id", taskId).limit(1),
      "photo task conversation",
    );
    if (!task?.conversation_id) {
      return errorResponse(c, "conflict", "This task has no conversation to send the photos in.", {
        key: "apiRefusals.photosNoConversation",
      });
    }

    const view = await loadSendView(db, companyId, task.conversation_id);
    const expiresAt = new Date(Date.now() + SHARE_DAYS * 86_400_000);
    const { id: linkId, url } = await mintPhotoLink(c, db, taskId, expiresAt);
    let sent: Awaited<ReturnType<typeof sendTextToConversation>>;
    try {
      sent = await sendTextToConversation(env, db, {
        companyId,
        conversationId: view.id,
        userId: c.get("userId"),
        role: c.get("role"),
        body: jobPhotosSms({
          businessName: view.companies.name,
          url,
          locale: resolveLocale(view.contacts.locale, view.companies.locale),
        }),
        idempotencyKey: crypto.randomUUID(),
      });
    } catch (error) {
      // Nobody has this link, so it must not read as shared.
      await revokePublicLink(db, linkId, "the text was refused");
      throw error;
    }
    if (!sent.message.telnyx_message_id) {
      return errorResponse(c, "conflict", "The text with the photos failed. Retry it in the conversation.", {
        key: "apiRefusals.photosTextRetry",
      });
    }
    return c.json({ expires_at: expiresAt.toISOString() });
  },
);

/** PATCH /v1/tasks/:id/photos/:noteId: say whether one visit's photos are before or after. */
jobPhotoShareRoutes.patch(
  "/tasks/:id/photos/:noteId",
  requireCapability("conversations.note"),
  async (c) => {
    const taskId = pathUuid(c, "id");
    const noteId = pathUuid(c, "noteId");
    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));
    const { work_phase } = await parseJsonBody(c, phaseSchema);
    const gate = await requireTask(c, db, taskId, "note");
    if (gate instanceof Response) return gate;

    const [comments, notes] = await Promise.all([
      db.from("task_comments").update({ work_phase })
        .eq("company_id", companyId).eq("id", noteId).eq("task_id", taskId).is("deleted_at", null)
        .select("id"),
      db.from("messages").update({ work_phase })
        .eq("company_id", companyId).eq("id", noteId).eq("task_id", taskId).eq("direction", "note")
        .is("deleted_at", null)
        .select("id"),
    ]);
    const changed = [
      ...unwrap<{ id: string }[]>(comments, "photo comment label"),
      ...unwrap<{ id: string }[]>(notes, "photo note label"),
    ];
    if (changed.length === 0) {
      return errorResponse(c, "not_found", "Those photos were already deleted.", { key: "apiRefusals.photosGone" });
    }
    return c.json({ work_phase });
  },
);

/** DELETE /v1/tasks/:id/photos/share — the customer should not have it any more. */
jobPhotoShareRoutes.delete(
  "/tasks/:id/photos/share",
  requireCapability("conversations.send"),
  async (c) => {
    const taskId = pathUuid(c, "id");
    const companyId = c.get("companyId");
    const db = getDb(getEnv(c.env));

    // #571: the task must be this workspace's — the same check the POST above
    // makes before minting, which this had no counterpart to. Without it somebody
    // this gate turns away, such as a `read_only` observer, acting from a workspace
    // they own could kill another workspace's live customer link, and the only
    // audit row landed in theirs.
    //
    // Kept here as well as in the RPC on purpose: the RPC makes it unbypassable,
    // this makes the answer honest. Without it a foreign id returns `{revoked: 0}`
    // — a 200 saying nothing happened, which is indistinguishable from a link that
    // had already expired.
    const refused = await refuseShare(c, db, taskId, true);
    if (refused) return refused;

    const revoked = await revokeLinksForSubject(
      db,
      companyId,
      "task_photos",
      taskId,
      "the crew withdrew it",
    );

    await recordAuditFromRequest(db, c, {
      companyId,
      action: "job_photos.share_revoked",
      targetType: "task",
      targetId: taskId,
      after: { links_revoked: revoked },
    });

    return c.json({ revoked });
  },
);

/** One photo on the shared page. Deliberately narrower than the crew's view. */
interface SharedPhoto {
  id: string;
  work_phase: "before" | "after" | null;
  taken_at: string;
  url: string;
}

/**
 * How many photos one page may carry, and why there is a number at all.
 *
 * There was none. Every note on the job was read, every image on every note was
 * signed, and each signature was its own round trip in a sequential loop — so a
 * long remodel with a few hundred progress photos meant a few hundred round trips
 * inside one request on a Worker, and a few hundred full-size objects becoming
 * downloadable at once.
 *
 * 200 is above any job we have seen and still a bound. Hitting it does not silently
 * shorten the record: the page is told, and says so, because a customer looking at
 * "everything we did" needs to know when it is not everything.
 */
const MAX_SHARED_PHOTOS = 200;

/**
 * How many notes to read looking for those photos.
 *
 * Notes outnumber photos — most carry none — so this is the wider bound of the two.
 */
const MAX_SHARED_NOTES = 500;

/** How long a customer's browser may keep using a URL from this page. */
const SHARED_PHOTO_TTL_SECONDS = 60 * 60;

/**
 * What one link may charge to the workspace's monthly downloads over its life.
 *
 * A tenth of the allowance: the largest page this route can build, 200 full
 * originals of 25 MB, still loads four times, and an ordinary page of previews
 * hundreds of times. Sharing the job again makes a link with a fresh budget.
 */
export const PHOTO_LINK_EGRESS_BYTES = EGRESS_ALLOWANCE_BYTES / 10;

/**
 * GET /photos/:token — what the customer's browser asks for.
 *
 * Outside /v1 and therefore outside every gate that protects it, which is why the
 * guard is mounted here rather than assumed.
 */
publicJobPhotoRoutes.get("/photos/:token", publicLinkGuard(), async (c) => {
  const db = getDb(getEnv(c.env));
  const resolved = await resolvePublicLink(
    db,
    c.req.param("token"),
    "photo_set",
    callerCountry(c),
  );
  // Every failure looks like this one. See D75: a holder who can tell "expired"
  // from "never existed" has been handed an oracle.
  if (!resolved.ok || !resolved.link_id || !resolved.subject_id || !resolved.company_id) {
    return publicLinkNotAvailable(c);
  }

  const [{ data: company, error: companyError }, { data: task, error: taskError }] = await Promise.all([
    db.from("companies")
      .select("name,locale")
      .eq("id", resolved.company_id)
      .is("deleted_at", null)
      .maybeSingle(),
    db.from("tasks")
      .select("contact:contacts!contact_id(locale),conversations(deleted_at,purged_at,contact:contacts!contact_id(locale))")
      .eq("company_id", resolved.company_id)
      .eq("id", resolved.subject_id)
      .is("deleted_at", null)
      .maybeSingle(),
  ]);
  if (companyError) throw new Error(`company lookup failed: ${companyError.message}`);
  if (taskError) throw new Error(`photo task lookup failed: ${taskError.message}`);
  if (!company || !task) return publicLinkNotAvailable(c);
  const locales = task as unknown as {
    contact: { locale: string | null } | null;
    conversations: {
      deleted_at: string | null;
      purged_at: string | null;
      contact: { locale: string | null } | null;
    } | null;
  };
  // A task without a conversation has nothing to be in the Trash.
  if (locales.conversations?.deleted_at || locales.conversations?.purged_at) return publicLinkNotAvailable(c);

  const loaded = await loadSharedPhotos(db, resolved.link_id, resolved.company_id, resolved.subject_id);
  if (loaded === null) {
    /**
     * THE EGRESS DECISION, and it is a decision rather than an oversight.
     *
     * The bytes have to be metered. A public token is the least protected thing we
     * hand out — no account behind it, and whoever holds it can loop — so leaving
     * this page off the meter would make it the free side door around the download
     * cap that every authenticated mint path is careful not to be.
     *
     * But the refusal must never reach the homeowner AS A REFUSAL. Its copy names
     * the business's plan allowance and says it is used up, which is the business's
     * private billing state being read by a customer; and a second, distinguishable
     * answer is precisely the oracle D75 forbids — "this link is real and that
     * company is over its cap" is a fact a stranger with a guessed token should
     * never be able to learn.
     *
     * So the claim happens, the cap bites, and the answer is the one answer this
     * page has for everything. Downloads have genuinely stopped for that workspace;
     * this is one more place they have stopped. The crew see the honest 402 on
     * their own screens, where it names a plan they can do something about.
     *
     * The link's own budget ends the same way, and a new link starts a new one.
     *
     * Only the caps land here. A real accounting failure throws, because
     * nothing may be signed when the ledger cannot be trusted.
     */
    return publicLinkNotAvailable(c);
  }

  return c.json({
    // The page appears under the BUSINESS's name, not ours. It is the only thing
    // many homeowners will ever see of this product.
    business_name: company.name,
    locale: resolveLocale(locales.contact?.locale ?? locales.conversations?.contact?.locale, company.locale),
    photos: loaded.photos,
    // Said out loud rather than quietly dropping the rest. Somebody looking at
    // "everything we did" has to know when it is not everything.
    truncated: loaded.truncated,
  });
});

/** Charges the page to the link's budget and the workspace's, or neither. */
async function claimLinkEgress(
  db: ReturnType<typeof getDb>,
  linkId: string,
  companyId: string,
  objects: readonly { path: string; bytes: number | null }[],
): Promise<boolean> {
  const { currentPeriodStart } = await companyPlanRow(db, companyId);
  const { data, error } = await db.rpc("claim_public_link_egress", {
    p_link_id: linkId,
    p_company_id: companyId,
    p_since: egressPeriodStart(currentPeriodStart),
    p_dedupe_since: new Date(Date.now() - SHARED_PHOTO_TTL_SECONDS * 1000).toISOString(),
    p_objects: objects.map(({ path, bytes }) => ({
      key: `attachments/${path}`,
      bucket: "attachments",
      bytes: bytes ?? 0,
    })),
    p_limit_bytes: EGRESS_ALLOWANCE_BYTES,
    p_link_limit_bytes: PHOTO_LINK_EGRESS_BYTES,
  });
  if (error) throw new Error(`photo link download claim failed: ${error.message}`);
  const { allowed } = (data ?? {}) as { allowed?: unknown };
  if (typeof allowed !== "boolean") throw new TypeError("photo link download claim returned no answer");
  return allowed;
}

/**
 * The images only, and only the ones on notes. Null when the link or the
 * workspace has no downloads left.
 *
 * IMAGES rather than every attachment: a customer receiving the crew's PDF quote
 * or a supplier invoice because it happened to be filed against the same job is a
 * leak, and nothing about "here are the photos" suggests it would happen.
 *
 * Notes only, which also excludes what the customer themselves texted. Sending
 * somebody their own photograph back adds nothing and doubles what the link
 * discloses if it leaks.
 */
async function loadSharedPhotos(
  db: ReturnType<typeof getDb>,
  linkId: string,
  companyId: string,
  taskId: string,
): Promise<{ photos: SharedPhoto[]; truncated: boolean } | null> {
  interface VisitRow {
    id: string;
    work_phase: "before" | "after" | null;
    created_at: string;
  }
  // Oldest first, so the bound keeps the job in the order it happened rather than
  // an arbitrary slice of it.
  const [notes, comments] = await Promise.all([
    db
      .from("messages")
      .select("id,work_phase,created_at,conversations!inner()")
      .eq("company_id", companyId)
      .eq("direction", "note")
      .eq("task_id", taskId)
      .is("deleted_at", null)
      .is("conversations.deleted_at", null)
      .is("conversations.purged_at", null)
      .order("created_at", { ascending: true })
      .limit(MAX_SHARED_NOTES)
      .then((res) => unwrap<unknown>(res, "photo notes") as VisitRow[]),
    // A task without a conversation keeps its photos on its own comments.
    db
      .from("task_comments")
      .select("id,work_phase,created_at")
      .eq("company_id", companyId)
      .eq("task_id", taskId)
      .is("deleted_at", null)
      .order("created_at", { ascending: true })
      .limit(MAX_SHARED_NOTES)
      .then((res) => unwrap<VisitRow[]>(res, "photo comments")),
  ]);
  const byNote = new Map([...notes, ...comments].map((note) => [note.id, note]));
  if (byNote.size === 0) return { photos: [], truncated: false };

  const { data: fileRows, error: fileError } = await db
    .from("attachments")
    .select(
      "id,owner_id,content_type,storage_path,preview_path,preview_bytes,size_bytes,created_at",
    )
    .eq("company_id", companyId)
    .in("owner_type", ["note", "task_comment"])
    .in("owner_id", [...byNote.keys()])
    .ilike("content_type", "image/%")
    .is("deleted_at", null)
    // NOT QUARANTINED. A file the scanner pulled stops being downloadable for the
    // crew at the mint (#317), and this page mints too — it was simply never told.
    // Of everywhere in the product to hand somebody a file we have decided is
    // dangerous, a link texted to a member of the public is the worst, and they have
    // no relationship with us to explain it afterwards. Filtered in the query rather
    // than skipped in the loop so the row cannot reach the signing code at all.
    .is("quarantined_at", null)
    .order("created_at", { ascending: true })
    // One more than the page will show, purely to learn whether there were more.
    .limit(MAX_SHARED_PHOTOS + 1);
  if (fileError) throw new Error(`attachment lookup failed: ${fileError.message}`);

  interface FileRow {
    id: string;
    owner_id: string;
    content_type: string | null;
    storage_path: string;
    preview_path: string | null;
    preview_bytes: number | null;
    size_bytes: number | null;
    created_at: string;
  }
  const images = ((fileRows ?? []) as FileRow[]).filter(
    (row) =>
      (row.content_type ?? "").toLowerCase().startsWith("image/") &&
      byNote.has(row.owner_id),
  );
  const truncated = images.length > MAX_SHARED_PHOTOS;
  const page = images.slice(0, MAX_SHARED_PHOTOS);
  if (page.length === 0) return { photos: [], truncated: false };

  /**
   * The PREVIEW where there is one (#240), for two reasons that point the same way.
   *
   * A note carries up to 25 MB an image, because the whole premise of #294 is that
   * the photos worth keeping are the ones too big to text. This page is opened on a
   * phone, over mobile data, by somebody who wants to look at them — serving the
   * originals meant a homeowner downloading a couple of hundred megabytes to see
   * their kitchen, and it meant the same couple of hundred megabytes coming out of
   * the business's download allowance every time the link was opened.
   *
   * A row with no preview still serves its original, exactly as before: nothing
   * uploaded before derivatives existed stops working.
   */
  const served = page.map((row) => {
    const usePreview = row.preview_path !== null && row.preview_path !== undefined;
    return {
      row,
      path: usePreview ? (row.preview_path!) : row.storage_path,
      // Charge what actually leaves. Claiming the original's size for a 200 KB
      // preview spends an allowance on bytes nobody downloaded.
      bytes: usePreview ? row.preview_bytes : row.size_bytes,
    };
  });

  // ONE claim for the page, before anything is signed.
  if (!(await claimLinkEgress(db, linkId, companyId, served))) return null;

  // Every one of these is an image by the filter above, so the links open the photo
  // rather than save it (#317).
  const sign = (files: readonly { row: FileRow; path: string }[]) =>
    signObjects(db, files.map(({ row, path }) => ({
      bucket: "attachments",
      path,
      ttlSeconds: SHARED_PHOTO_TTL_SECONDS,
      contentType: row.content_type,
    })));
  const signed = await sign(served);

  // A photo whose preview is gone is shown whole, as long as the link has downloads left.
  const wholes = served.flatMap(({ row, path }, index) => {
    const result = signed[index];
    return "error" in result && result.isGone && path !== row.storage_path
      ? [{ row, index, path: row.storage_path, bytes: row.size_bytes }]
      : [];
  });
  if (wholes.length > 0 && (await claimLinkEgress(db, linkId, companyId, wholes))) {
    for (const [position, result] of (await sign(wholes)).entries()) signed[wholes[position].index] = result;
  }

  const photos: SharedPhoto[] = [];
  for (const [index, { row }] of served.entries()) {
    const result = signed[index];
    const note = byNote.get(row.owner_id);
    if ("error" in result || !note) continue;
    photos.push({
      id: row.id,
      work_phase: note.work_phase,
      // The NOTE's time, not the file's: a visit is when the tech was there, and
      // an upload that finished later did not happen later.
      taken_at: note.created_at,
      url: result.url,
    });
  }

  // Chronological, like the crew's own view — what happened, in order.
  photos.sort((left, right) =>
    left.taken_at === right.taken_at
      ? left.id.localeCompare(right.id)
      : left.taken_at.localeCompare(right.taken_at),
  );
  return { photos, truncated };
}
