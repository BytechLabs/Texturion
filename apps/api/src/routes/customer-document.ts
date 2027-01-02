import { resolveLocale, roleHasCapability } from "@loonext/shared";
import type { MemberRole } from "@loonext/shared";
import { Hono } from "hono";
import { z } from "zod";

import { alarmOnBulkContactAccess } from "../audit/bulk-contact-alarm";
import { recordAuditFromRequest } from "../audit/log";
import { requireCapability } from "../auth/company";
import { requireSignInProof } from "../auth/confirm-action";
import type { AppEnv } from "../context";
import { getDb } from "../db";
import { getEnv } from "../env";
import { byteStream } from "../http/byte-stream";
import { ApiError } from "../http/errors";
import { publicLinkGuard } from "../public-links/guard";
import { isSignedLink, signLink } from "../public-links/signature";
import { contentDisposition } from "../storage/disposition";
import { customerDocument } from "../workspace/customer-document";
import { parseJsonBody, pathUuid, unwrapOptional } from "./core/http";

const LINK_PURPOSE = "loonext:customer-document:v1";
const LINK_LASTS_MS = 60 * 60 * 1000;

const LINK_ENDED = {
  en: "This link has ended. Export their texts and calls again for a new one.",
  "fr-CA": "Ce lien n’est plus valide. Exportez de nouveau leurs textos et appels pour en obtenir un autre.",
};

const requestSchema = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  lang: z.string().optional(),
  /** Saved as a file instead of opened in the browser. */
  save: z.boolean().optional(),
});

export const customerDocumentRoutes = new Hono<AppEnv>();

/** POST /v1/contacts/:id/document answers with a link to every text, photo and call with them. */
customerDocumentRoutes.post("/contacts/:id/document", requireCapability("contacts.bulk"), async (c) => {
  const unproved = await requireSignInProof(c, "export_data");
  if (unproved) return unproved;
  const env = getEnv(c.env);
  const db = getDb(env);
  const companyId = c.get("companyId");
  const userId = c.get("userId");
  const contactId = pathUuid(c, "id");
  const { from, to, lang, save } = await parseJsonBody(c, requestSchema);
  if (from && to && from > to) {
    throw new ApiError("validation_failed", "The end of the period is before its start.", { key: "apiRefusals.periodEndsBeforeStart" });
  }
  const contact = unwrapOptional(
    await db.from("contacts").select("id").eq("company_id", companyId).eq("id", contactId).maybeSingle(),
    "contact lookup",
  );
  if (!contact) throw new ApiError("not_found", "No such contact.");

  await recordAuditFromRequest(db, c, {
    companyId,
    action: "contacts.exported",
    targetType: "contact",
    targetId: contactId,
    after: { scope: "conversation_history", contact_id: contactId, from: from ?? null, to: to ?? null },
  });
  alarmOnBulkContactAccess(c, env, db, { companyId, actorUserId: userId, event: "history_exported", count: 0 });

  const query = new URLSearchParams({
    company: companyId,
    user: userId,
    until: String(Date.now() + LINK_LASTS_MS),
    lang: resolveLocale(lang, null),
  });
  if (from) query.set("from", from);
  if (to) query.set("to", to);
  if (save) query.set("save", "1");
  const link = `/customer-document/${contactId}?${query.toString()}`;
  return c.json({ url: `${env.API_ORIGIN}${link}&signature=${await signLink(env, LINK_PURPOSE, link)}` });
});

export const customerDocumentPageRoutes = new Hono<AppEnv>();

customerDocumentPageRoutes.use("/customer-document/*", publicLinkGuard());

customerDocumentPageRoutes.get("/customer-document/:id", async (c) => {
  const env = getEnv(c.env);
  const { pathname, search } = new URL(c.req.url);
  const [link, signature = ""] = `${pathname}${search}`.split("&signature=");
  // Only the signed part counts: anybody can add to an address after its signature.
  const { company = "", user = "", until, lang, from, to, save } = Object.fromEntries<string | undefined>(
    new URLSearchParams(link.slice(link.indexOf("?"))),
  );
  const locale = resolveLocale(lang, null);
  const ended = () => c.text(LINK_ENDED[locale], 404);
  if (!(await isSignedLink(env, LINK_PURPOSE, link, signature)) || Number(until) <= Date.now()) return ended();

  const db = getDb(env);
  const member = unwrapOptional<{ role: MemberRole }>(
    await db
      .from("company_members")
      .select("role,companies!inner(locked_at)")
      .eq("company_id", company)
      .eq("user_id", user)
      .is("deactivated_at", null)
      .is("companies.locked_at", null)
      .maybeSingle(),
    "member lookup",
  );
  if (!member || !roleHasCapability(member.role, "contacts.bulk")) return ended();

  const document = await customerDocument(db, {
    companyId: company,
    contactId: c.req.param("id"),
    locale,
    from,
    to,
  });
  if (!document) return ended();
  return new Response(byteStream(document.chunks), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": contentDisposition(save ? "attachment" : "inline", document.name),
      // Strangers wrote the texts in it, so nothing in the page may run or load.
      "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'",
    },
  });
});
