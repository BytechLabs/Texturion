/**
 * GET /v1/search?q= (SPEC §6 Search, §7, D29) — the global palette over the
 * full entity set, served by the api_search_v2 security-definer SQL function:
 * messages FTS (websearch_to_tsquery over the generated tsvector, notes
 * included — each conversation hit carries the matched message's `direction`
 * so notes are labelable) grouped by conversation with ts_headline snippets;
 * contacts pg_trgm; tasks (title/description trigram, `done` derived from the
 * source message, D17); note-borne attachments (fuzzy file_name — MMS media
 * has no filename, D29 states this on purpose); templates (name/body with a
 * body snippet); voicemail transcripts (#409 — trigram over the words we paid
 * Workers AI to write down, so a phrase somebody SPOKE is findable by the same
 * box that finds it when they type it instead). All arms company-scoped. Conversations paginate on
 * (matched_at, id) DESC with the standard opaque cursor; every other arm is
 * first-page-only (its limit is 0 on cursor requests).
 */
import { Hono } from "hono";
import { z } from "zod";

import { requireCapability } from "../auth/company";
import { resolveNumberAccess } from "../auth/number-access";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { buildPage } from "../http/pagination";
import { parseCursor, parseLimit, parseWith, unwrap } from "./core/http";
import { optedOutPhones } from "./core/opt-outs";

const qSchema = z.string().trim().min(1).max(200);

/** First-page size for the non-paginated palette arms (D29). */
const CONTACT_LIMIT = 10;
const PALETTE_ARM_LIMIT = 5;

interface SearchResult {
  conversations: { id: string; matched_at: string; contact: { phone_e164: string } }[];
  contacts: { phone_e164: string }[];
  tasks: unknown[];
  attachments: unknown[];
  templates: unknown[];
  /** #409: voicemail transcripts — the words we paid to write down. */
  voicemails: unknown[];
}

export const searchRoutes = new Hono<AppEnv>();

searchRoutes.get("/search", requireCapability("conversations.read"), async (c) => {
  const q = parseWith(qSchema, c.req.query("q"));
  const limit = parseLimit(c, 20, 50);
  const cursor = parseCursor(c);

  const db = getDb(getEnv(c.env));

  // #106: the deny filter lives INSIDE the RPC (every conversation-anchored arm
  // — conversations, tasks, attachments), so the keyset window holds limit+1
  // VISIBLE hits and the cursor never truncates for a restricted member. Owner/
  // admin and no-rules companies resolve unrestricted (null → no filter).
  const access = await resolveNumberAccess(db, {
    companyId: c.get("companyId"),
    userId: c.get("userId"),
    role: c.get("role"),
  });
  const result = unwrap<SearchResult>(
    await db.rpc("api_search_v2", {
      p_company_id: c.get("companyId"),
      p_q: q,
      p_conversation_limit: limit + 1,
      // The non-conversation arms have no cursor — they ride along on the
      // first page only.
      p_contact_limit: cursor ? 0 : CONTACT_LIMIT,
      p_task_limit: cursor ? 0 : PALETTE_ARM_LIMIT,
      p_attachment_limit: cursor ? 0 : PALETTE_ARM_LIMIT,
      p_template_limit: cursor ? 0 : PALETTE_ARM_LIMIT,
      // #409: rides along on the first page like the other palette arms. The
      // #106 deny list is applied INSIDE the RPC against the call's own
      // phone_number_id — a transcript is customer speech, and an arm that
      // skipped it would be a way to read around the deny list.
      p_voicemail_limit: cursor ? 0 : PALETTE_ARM_LIMIT,
      p_cursor_ts: cursor?.ts ?? null,
      p_cursor_id: cursor?.id ?? null,
      p_hidden_number_ids: access.hiddenNumberIds,
    }),
    "search",
  );

  const page = buildPage(result.conversations, limit, "matched_at");
  const optedOut = await optedOutPhones(db, c.get("companyId"), [
    ...page.data.map((hit) => hit.contact.phone_e164),
    ...result.contacts.map((contact) => contact.phone_e164),
  ]);
  return c.json({
    conversations: page.data.map((hit) => ({
      ...hit,
      opted_out: optedOut.has(hit.contact.phone_e164),
    })),
    contacts: result.contacts.map((contact) => ({
      ...contact,
      opted_out: optedOut.has(contact.phone_e164),
    })),
    tasks: result.tasks,
    attachments: result.attachments,
    templates: result.templates,
    voicemails: result.voicemails,
    next_cursor: page.next_cursor,
  });
});
