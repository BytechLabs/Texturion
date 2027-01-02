/**
 * Shared HTML helpers for every transactional email builder (email-hardening
 * batch). There used to be one private copy of this logic per builder file
 * (grace.ts, usage-alerts.ts, telnyx/emails.ts, messaging/inbound.ts,
 * notifications/*) and the duplication drifted: webhooks/stripe.ts built its
 * paragraph HTML WITHOUT escaping, interpolating the customer-controlled
 * company name straight into markup. Every builder now comes through here so
 * escaping cannot drift again.
 */
import { SUPPORT_EMAIL } from "@loonext/shared";
import type { Locale } from "@loonext/shared";

const FOOTER_COPY = {
  en: {
    service: "This is a service message about your Loonext account.",
    textReply: "Replying reaches a person, or write to",
    htmlReply: "Replying to this email reaches a person, or write to",
    tagline: "Loonext, flat-rate business texting.",
  },
  "fr-CA": {
    service: "Ce message de service concerne votre compte Loonext.",
    textReply: "Répondez pour joindre une personne, ou écrivez à",
    htmlReply: "Répondez pour joindre une personne, ou écrivez à",
    tagline: "Loonext, textos professionnels à tarif fixe.",
  },
};

/**
 * Escape a string for interpolation into HTML text or double-quoted attribute
 * content. Covers the five characters with meaning in either position.
 */
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Minimal paragraph HTML for plain-text email copy: escape EVERYTHING first,
 * then blank lines become paragraph breaks and single newlines become <br>.
 * The text/plain part stays the source of truth; this is only the HTML
 * rendering of the same copy. This is the BODY only — {@link renderEmailHtml}
 * wraps it in the branded layout for a full email.
 */
export function toHtml(text: string): string {
  return `<p>${keepTogether(escapeHtml(text))
    .replaceAll("\n\n", "</p><p>")
    .replaceAll("\n", "<br>")}</p>`;
}

/** A phone number, a count with its word, and French punctuation never break over two lines. */
function keepTogether(text: string): string {
  return text
    .replaceAll(/(\(\d{3}\)|\d) (?=\d{3}-|\p{L})/gu, "$1\u00A0")
    .replaceAll(/ (?=[:?!](?:\s|$))/g, "\u00A0");
}

/** The one email font stack (system fonts — no web fonts in email). */
const EMAIL_FONT =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/**
 * The address a human actually reads (#252).
 *
 * Imported rather than redeclared. It was a local copy of the same literal the
 * shared package already exported, which is two sources of truth for a string
 * printed in customer-facing copy on three clients and every transactional
 * email — the kind that stays in sync right up until the day it matters.
 *
 * Still not an env var, for the original reason: a missing or mistyped variable
 * would silently ship the void this exists to close.
 */
export { SUPPORT_EMAIL } from "@loonext/shared";

/**
 * The footer, as words rather than markup, so the two MIME parts of one email
 * cannot say different things (#252).
 *
 * The label lived only in the HTML part. A reader on a plain-text client — or
 * any client that renders `text` because the HTML failed — got the body's
 * "reply to this email" with nothing around it, which is the reader least able
 * to go looking for another route.
 */
export function emailTextFooter(locale: Locale): string {
  const { service, textReply, tagline } = FOOTER_COPY[locale];
  return (
    `\n\n---\n` +
    `${service} ${textReply} ${SUPPORT_EMAIL}.\n` +
    `${tagline}\n`
  );
}

/**
 * Wrap already-built body HTML in Loonext's shared transactional-email layout
 * (#88): a centered, single-column, table-based container with the Loonext
 * wordmark, readable typography, and a quiet footer. Deliberately email-client
 * safe — tables + INLINE styles only (Gmail/Outlook strip <style>/<head> CSS),
 * a light background, system fonts, and the Paper & Olive brand (#206): ink
 * #191B14 text, #3A430F links (AA at 16px), and the wordmark rule — "Loonext" in
 * SemiBold with ONLY the second o in olive, as a text span, never an image.
 * These are TRANSACTIONAL messages (account/billing/usage), so it stays clean
 * and trustworthy, with no marketing chrome and no unsubscribe (not required).
 * `bodyHtml` is already escaped/structured by its builder; this only frames it.
 */
export function emailLayout(bodyHtml: string, locale: Locale): string {
  const { service, htmlReply, tagline } = FOOTER_COPY[locale];
  return [
    `<!DOCTYPE html>`,
    `<html lang="${locale}"><head>`,
    `<meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width,initial-scale=1">`,
    `<meta name="color-scheme" content="light">`,
    `</head>`,
    `<body style="margin:0;padding:0;background-color:#F3F3EE;">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F3F3EE;width:100%;">`,
    `<tr><td align="center" style="padding:24px 12px;">`,
    `<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;background-color:#FDFDF9;border:1px solid #E8E8E0;border-radius:12px;">`,
    // Wordmark header: Golos Text SemiBold when available, second o olive (#206).
    `<tr><td style="padding:28px 32px 8px 32px;font-family:'Golos Text',${EMAIL_FONT};">`,
    `<span style="font-size:20px;font-weight:600;letter-spacing:-0.02em;color:#191B14;">Lo<span style="color:#66801F;">o</span>next</span>`,
    `</td></tr>`,
    // Body copy.
    `<tr><td style="padding:8px 32px 16px 32px;font-family:${EMAIL_FONT};font-size:16px;line-height:1.6;color:#191B14;">`,
    bodyHtml,
    `</td></tr>`,
    // Quiet footer.
    `<tr><td style="padding:20px 32px 28px 32px;border-top:1px solid #F0F0E8;font-family:${EMAIL_FONT};font-size:13px;line-height:1.5;color:#6E7163;">`,
    `${service}<br>`,
    // #252: this line used to say replies were NOT read, and that was written
    // when the routing had not been verified — "does not depend on any inbox
    // routing we would have to verify first", in its own words. The routing is
    // verified now and always has been in production: `sendEmail` stamps a
    // Reply-To on every send, pointed at the monitored support address, and
    // since this change it falls back to that address even when the operator
    // never set the secret.
    //
    // So the cautious wording had become the false one, and false in the
    // expensive direction. Five customer-facing emails tell the reader to
    // reply; two of them are the only stated route to undoing an irreversible
    // workspace deletion. A footer telling that reader their reply goes nowhere
    // does not make them write to support, it makes them give up.
    `${htmlReply} `,
    `<a href="mailto:${SUPPORT_EMAIL}" style="color:#3A430F;">${SUPPORT_EMAIL}</a>`,
    `.<br>`,
    tagline,
    `</td></tr>`,
    `</table></td></tr></table>`,
    `</body></html>`,
  ].join("");
}

/** The one thing an email asks somebody to press. */
export function emailButton(label: string, url: string): string {
  return (
    `<p style="margin:24px 0;"><a href="${escapeHtml(url)}" style="display:inline-block;` +
    `background-color:#191B14;color:#FDFDF9;font-weight:600;text-decoration:none;` +
    `padding:12px 20px;border-radius:8px;">${escapeHtml(label)}</a></p>`
  );
}

/**
 * Turn bare http(s) URLs in already-escaped body HTML into styled links, so a
 * transactional CTA ("See usage: https://...") is clickable in every client,
 * not just the ones that auto-linkify. Runs on ESCAPED html, so a match stops
 * at the first `<` (the paragraph/break tag after the URL) and query-string
 * `&amp;` entities are carried into the href verbatim (a browser decodes them).
 */
export function linkifyUrls(escapedHtml: string): string {
  return escapedHtml.replaceAll(
    /(https?:\/\/[^\s<]+)/g,
    // #362/#238: #3A430F, not the #66801F wordmark olive. A link is 16px body
    // text, so it needs 4.5:1 — olive is 4.41:1 on this card and fails. The
    // wordmark above keeps #66801F because at 20px/600 it is large text, where
    // the bar is 3:1. Same palette, two different bars.
    '<a href="$1" style="color:#3A430F;text-decoration:underline;">$1</a>',
  );
}

/**
 * The common case: render plain-text email copy as a full, branded HTML email
 * (paragraph body via {@link toHtml}, URLs linkified, framed by {@link
 * emailLayout}). Callers pass the SAME text as the multipart text/plain part.
 */
export function renderEmailHtml(text: string, locale: Locale): string {
  const paragraphs = text.split("\n\n");
  const presses = paragraphs.filter((line) => PRESS.test(line));
  const html = paragraphs.map((line) => {
    const press = presses.length === 1 ? PRESS.exec(line) : null;
    return press ? emailButton(press[1], press[2]) : linkifyUrls(toHtml(line));
  });
  return emailLayout(html.join(""), locale);
}

/** "Open your inbox: https://…" alone in its paragraph. It is the button, when it is the only one. */
const PRESS = /^([^\n:]{2,44}?) ?: (https?:\/\/\S+)$/;
