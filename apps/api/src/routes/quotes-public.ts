import { Hono } from "hono";
import { cors } from "hono/cors";

import { chosenQuoteWork, effectiveQuoteStatus, resolveLocale } from '@loonext/shared';
import type { QuoteOption, QuoteState } from '@loonext/shared';

import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { errorResponse } from "../http/errors";
import { notifyQuoteDecision } from "../notifications/payment";
import { reportHandledFailure } from "../observability/capture";
import {
  callerCountry,
  publicLinkGuard,
  publicLinkNotAvailable,
} from "../public-links/guard";
import {
  hashToken,
  issueQuoteDecisionToken,
  resolvePublicLink,
} from "../public-links/tokens";
import { unwrap } from "./core/http";
import { startQuotedWork } from "../tasks/quoted-work";

/**
 * #287 — the half a homeowner sees. Outside `/v1`, and therefore outside every
 * gate that protects it.
 *
 * # What may be shown, and what may not
 *
 * The same rule the payment page and the photo page follow: the BUSINESS's
 * name, the amount, and what the work is. Never the customer's own name,
 * address or number. They already know those, and this is a URL that lives in
 * SMS logs, browser history, and whatever their phone syncs to.
 *
 * # Every failure looks identical
 *
 * `resolvePublicLink` returns an outcome — expired, revoked, never existed —
 * and none of it reaches the holder. A page that distinguished "expired" from
 * "no such token" would be an oracle for enumerating the others. One response
 * for every failure, and the outcome stays in the access log where it is
 * evidence rather than a hint. The original view link for a withdrawn quote
 * is allowed to show the withdrawal notice until the link expires.
 *
 * # Viewing is recorded, and viewing is not answering
 *
 * A `viewed` quote is the most useful row in the outstanding queue: the
 * customer opened it and still has not replied, which is the difference
 * between chasing and waiting. It is set once, on first view, and never
 * overwrites a decision. The open page says so itself (D358): a phone that
 * fetches the link for a preview, or a scanner that checks it, isn't a person.
 */

const PUBLIC_COLUMNS =
  "id,amount_cents,currency,description,options,status,expires_at,viewed_at,decided_at,decision_version";

/*
 * The accept path reads one more column than the customer is ever shown:
 * `conversation_id`, to tell the crew's thread that their quote was accepted.
 *
 * A separate constant rather than widening PUBLIC_COLUMNS, because that list
 * means "safe to put in front of a homeowner" and this id is not part of that
 * promise — it is ours, used on our side, and never in the response.
 */
const ACCEPT_COLUMNS = `${PUBLIC_COLUMNS},conversation_id,message_id,created_by`;

const decisionCors = cors({
  origin: (origin, c) => (origin === getEnv(c.env).APP_ORIGIN ? origin : null),
  allowMethods: ["POST"],
  allowHeaders: ["Content-Type"],
});

interface PublicQuoteRow extends QuoteState {
  /** Only populated on the accept path; see ACCEPT_COLUMNS. */
  conversation_id?: string;
  /** The text that carried this quote. Null for rows sent before #287's fix. */
  message_id?: string | null;
  /** The crew member who wrote it, and the actor a resulting job belongs to. */
  created_by?: string | null;
  id: string;
  amount_cents: number;
  currency: string;
  description: string;
  options: QuoteOption[] | null;
  viewed_at: string | null;
  decided_at: string | null;
  decision_version: number;
}

export const publicQuoteRoutes = new Hono<AppEnv>();

publicQuoteRoutes.use("/q/:token/viewed", decisionCors);
publicQuoteRoutes.use("/q/:token/accept", decisionCors);
publicQuoteRoutes.use("/q/:token/decline", decisionCors);

/**
 * What the customer sees when they open the link.
 *
 * The response deliberately carries `effective_status` rather than the stored
 * one: a quote whose expiry has passed must read as expired to the person
 * being asked to accept it, and nothing writes that column.
 */
publicQuoteRoutes.get("/q/:token", publicLinkGuard(), async (c) => {
  const db = getDb(getEnv(c.env));
  const viewToken = c.req.param("token");
  const resolved = await resolvePublicLink(
    db,
    viewToken,
    "quote_view",
    callerCountry(c),
  );
  if (resolved.outcome === "revoked") {
    const withdrawal = unwrap<{ contact_locale: string | null; company_locale: string | null; replaced?: boolean } | null>(
      await db.rpc("api_public_quote_withdrawal", { p_token_hash: await hashToken(viewToken) }),
      "public quote withdrawal",
    );
    if (withdrawal) {
      return c.json({
        withdrawn: true,
        status: "withdrawn",
        replaced: withdrawal.replaced === true,
        locale: resolveLocale(withdrawal.contact_locale, withdrawal.company_locale),
      });
    }
  }
  if (!resolved.ok || !resolved.link_id || !resolved.subject_id || !resolved.company_id) {
    return publicLinkNotAvailable(c);
  }

  const [row] = unwrap<unknown>(
    await db
      .from("quotes")
      .select(`${PUBLIC_COLUMNS},conversations!inner(),companies!inner(),contact:contacts!contact_id(locale)`)
      .eq("company_id", resolved.company_id)
      .eq("id", resolved.subject_id)
      .is("conversations.deleted_at", null)
      .is("conversations.purged_at", null)
      .is("companies.deleted_at", null)
      .limit(1),
    "public quote lookup",
  ) as (PublicQuoteRow & { contact: { locale: string | null } | null })[];
  // A token that resolves to a row that is gone is the same answer as a token
  // that never existed. Saying otherwise confirms the id was once real.
  if (!row) return publicLinkNotAvailable(c);

  const [company] = unwrap<{ name: string; locale: string | null; timezone: string }[]>(
    await db
      .from("companies")
      .select("name,locale,timezone")
      .eq("id", resolved.company_id)
      .is("deleted_at", null)
      .limit(1),
    "public quote company",
  );
  if (!company) return publicLinkNotAvailable(c);

  const now = new Date();
  const status = effectiveQuoteStatus(row, now);
  const [acceptToken, declineToken] = status === "sent" || status === "viewed"
    ? await Promise.all([
      issueQuoteDecisionToken(db, viewToken, resolved.link_id, "quote_accept", row.decision_version),
      issueQuoteDecisionToken(db, viewToken, resolved.link_id, "quote_decline", row.decision_version),
    ])
    : [null, null];

  const locale = resolveLocale(row.contact?.locale, company.locale);
  return c.json({
    locale,
    business_name: company.name,
    amount_cents: row.amount_cents,
    currency: row.currency,
    description: row.description,
    // Once they picked one, the amount and the words are that one's.
    options: status === "accepted" ? null : row.options?.map(({ name, amount_cents }) => ({ name, amount_cents })) ?? null,
    status,
    expires_at: row.expires_at,
    /** The last day, as the business counts days. A clock elsewhere can be a day off. */
    expires_on: new Date(row.expires_at).toLocaleDateString(locale === "en" ? "en-CA" : locale, {
      day: "numeric",
      month: "long",
      timeZone: company.timezone,
    }),
    /** Whether pressing accept would do anything, decided here not on a client. */
    can_accept: acceptToken !== null,
    accept_token: acceptToken,
    decline_token: declineToken,
  });
});

/**
 * The page was opened by somebody, said by the page once it runs in their browser.
 *
 * Only from `sent`, and only once. Re-stamping would lose the fact that matters,
 * when they FIRST looked, and stamping a decided quote would walk backwards
 * over an answer. Asked with the view link, and it answers the same for every
 * quote it finds.
 */
publicQuoteRoutes.post("/q/:token/viewed", publicLinkGuard(), async (c) => {
  const db = getDb(getEnv(c.env));
  const resolved = await resolvePublicLink(db, c.req.param("token"), "quote_view", callerCountry(c));
  if (!resolved.ok || !resolved.subject_id || !resolved.company_id) return publicLinkNotAvailable(c);
  const [row] = unwrap<{ id: string }[]>(
    await db
      .from("quotes")
      .select("id,conversations!inner(),companies!inner()")
      .eq("company_id", resolved.company_id)
      .eq("id", resolved.subject_id)
      .is("conversations.deleted_at", null)
      .is("conversations.purged_at", null)
      .is("companies.deleted_at", null)
      .limit(1),
    "public quote view lookup",
  );
  if (!row) return publicLinkNotAvailable(c);
  const { error } = await db
    .from("quotes")
    .update({ viewed_at: new Date().toISOString(), status: "viewed" })
    .eq("company_id", resolved.company_id)
    .eq("id", row.id)
    .eq("status", "sent")
    .is("viewed_at", null);
  if (error) throw new Error(`quote view stamp failed: ${error.message}`);
  return c.body(null, 204);
});

/** Accept using a single-use credential issued by the public quote page. */
publicQuoteRoutes.post("/q/:token/accept", publicLinkGuard(), async (c) => {
  const body = await c.req.json<{ name?: unknown; option?: unknown }>().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (name.length === 0 || name.length > 120) {
    return errorResponse(c, "validation_failed", "Enter your name to accept this quote.", {
      key: "quotes.acceptNameRequired",
    });
  }

  const env = getEnv(c.env);
  const db = getDb(env);
  const country = callerCountry(c);
  const resolved = await resolvePublicLink(
    db,
    c.req.param("token"),
    "quote_accept",
    country,
  );
  if (!resolved.ok || !resolved.link_id || !resolved.subject_id || !resolved.company_id) {
    return publicLinkNotAvailable(c);
  }

  const [row] = unwrap<PublicQuoteRow[]>(
    await db
      .from("quotes")
      .select(`${ACCEPT_COLUMNS},conversations!inner(),companies!inner()`)
      .eq("company_id", resolved.company_id)
      .eq("id", resolved.subject_id)
      .is("conversations.deleted_at", null)
      .is("conversations.purged_at", null)
      .is("companies.deleted_at", null)
      .limit(1),
    "public quote accept lookup",
  );
  if (!row) return publicLinkNotAvailable(c);

  const now = new Date();
  const status = effectiveQuoteStatus(row, now);

  /*
   * Expiry is checked HERE, against the derived status, not against the
   * stored column. Nothing writes `expired`, so a quote that lapsed an hour
   * ago still says `sent` in the database — accepting it would bind the
   * business to a price it had already withdrawn.
   */
  if (status !== "sent" && status !== "viewed") {
    // Already decided, or lapsed. Not an error the customer caused, so it
    // reads as a state rather than a failure.
    return c.json({ accepted: false, status }, 409);
  }

  // The page asks which price before it can be pressed, so this is not a customer's slip.
  const option = typeof body?.option === "number" ? body.option : null;
  const chosen = option === null ? undefined : row.options?.[option];
  if (row.options && !chosen) {
    return c.json({ accepted: false, status }, 409);
  }

  const accepted = unwrap<boolean>(await db.rpc("api_record_quote_decision", {
    p_company_id: resolved.company_id,
    p_quote_id: row.id,
    p_decision: "accepted",
    p_actor: null,
    p_link_id: resolved.link_id,
    p_name: name,
    p_reason: null,
    p_country: country,
    p_option: chosen ? option : null,
  }), "quote acceptance");
  if (!accepted) {
    const [current] = unwrap<(QuoteState & { chosen_option: number | null })[]>(await db.from("quotes").select("status,expires_at,chosen_option")
      .eq("company_id", resolved.company_id).eq("id", row.id).limit(1), "quote decision lookup");
    if (!current) return publicLinkNotAvailable(c);
    const currentStatus = effectiveQuoteStatus(current, now);
    // A second press of the same yes is that yes. The page opens anything else again.
    const same = currentStatus === "accepted" && (current.chosen_option ?? null) === (chosen ? option : null);
    return c.json({ accepted: same, status: currentStatus }, same ? 200 : 409);
  }

  if (row.conversation_id) {
    await notifyQuoteDecision(env, {
      companyId: resolved.company_id,
      conversationId: row.conversation_id,
      quoteId: row.id,
      decision: "accepted",
    }, db).catch((error: unknown) => {
      void reportHandledFailure(env, "quote-accepted-notification", error, {
        ids: { quoteId: row.id },
      });
    });
  }

  // The customer isn't a member, so the task is made by whoever wrote the price.
  await startQuotedWork(c, {
    companyId: resolved.company_id,
    actorId: row.created_by,
    quote: chosen ? { ...row, description: chosenQuoteWork(row.description, chosen) } : row,
  });

  return c.json({ accepted: true, status: "accepted" });
});

publicQuoteRoutes.post("/q/:token/decline", publicLinkGuard(), async (c) => {
  const env = getEnv(c.env);
  const db = getDb(env);
  const country = callerCountry(c);
  const resolved = await resolvePublicLink(db, c.req.param("token"), "quote_decline", country);
  if (!resolved.ok || !resolved.link_id || !resolved.subject_id || !resolved.company_id) {
    return publicLinkNotAvailable(c);
  }
  const declined = unwrap<boolean>(await db.rpc("api_record_quote_decision", {
    p_company_id: resolved.company_id,
    p_quote_id: resolved.subject_id,
    p_decision: "declined",
    p_actor: null,
    p_link_id: resolved.link_id,
    p_name: null,
    p_reason: null,
    p_country: country,
  }), "public quote decline");
  if (declined) {
    const { company_id: companyId, subject_id: quoteId } = resolved;
    // The no is already saved, so a failed alert must not reach the customer.
    try {
      const [quote] = unwrap<{ conversation_id: string }[]>(
        await db.from("quotes").select("conversation_id").eq("company_id", companyId).eq("id", quoteId).limit(1),
        "declined quote lookup",
      );
      if (quote) {
        await notifyQuoteDecision(env, {
          companyId, conversationId: quote.conversation_id, quoteId, decision: "declined",
        }, db);
      }
    } catch (error) {
      void reportHandledFailure(env, "quote-declined-notification", error, { ids: { quoteId } });
    }
  }
  return c.json({ declined }, declined ? 200 : 409);
});
