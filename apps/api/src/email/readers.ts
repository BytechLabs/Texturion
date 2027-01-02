/** Our emails to the people of a workspace, each in the language that person reads. */
import { DEFAULT_LOCALE, isLocale } from "@loonext/shared";
import type { Capability, Locale } from "@loonext/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

import { billingRecipientUsers } from "../billing/recipients";
import type { Env } from "../env";
import { renderEmailHtml } from "./html";
import { sendEmail } from "./send";
import type { SendEmailInput, SentEmail } from "./send";

export interface EmailWords {
  subject: string;
  text: string;
  /** Only when the email is more than paragraphs. */
  html?: string;
}

export type WriteEmail = (locale: Locale) => EmailWords;

type SendOptions = Pick<SendEmailInput, "critical" | "idempotencyKey">;

/** The paragraphs of an email. It opens with what happened: our name already stands above and below it. */
export function letter(...paragraphs: (string | false | null)[]): string {
  return paragraphs.filter(Boolean).join("\n\n");
}

/** Whoever may do something about it, by the language they read. */
export async function teamReaders(
  db: SupabaseClient,
  companyId: string,
  capability: Capability,
): Promise<Map<Locale, string[]>> {
  return byLanguage(await billingRecipientUsers(db, companyId, capability));
}

/** True when one went out now. One that Amazon refused is kept and goes later. */
export async function emailReaders(
  env: Env,
  readers: Map<Locale, string[]>,
  write: WriteEmail,
  { critical, idempotencyKey }: SendOptions = {},
): Promise<boolean> {
  const sent = await Promise.allSettled([...readers].map(([locale, to]) =>
    sendWords(env, to, locale, write, {
      critical,
      idempotencyKey: idempotencyKey && `${idempotencyKey}:${locale}`,
    })));
  const failures = sent.flatMap((outcome) => outcome.status === "rejected" ? [outcome.reason] : []);
  if (failures.length > 0) throw new AggregateError(failures, "email could not be sent");
  return sent.some((outcome) => outcome.status === "fulfilled" && outcome.value.id !== null);
}

export async function emailTeam(
  env: Env,
  db: SupabaseClient,
  companyId: string,
  capability: Capability,
  write: WriteEmail,
  options?: SendOptions,
): Promise<boolean> {
  return emailReaders(env, await teamReaders(db, companyId, capability), write, options);
}

/** To one address, in a language that is known. */
export function sendWords(
  env: Env,
  to: string | string[],
  locale: Locale,
  write: WriteEmail,
  options: SendOptions = {},
): Promise<SentEmail> {
  const { subject, text, html } = write(locale);
  return sendEmail(env, { to, subject, text, html: html ?? renderEmailHtml(text, locale), locale, ...options });
}

/** An account that can get email, or null when it has no address any more. */
export interface Reader {
  email: string;
  locale: Locale;
}

export function byLanguage(readers: { email: string; locale: Locale | null }[]): Map<Locale, string[]> {
  const groups = new Map<Locale, string[]>();
  for (const { email, locale } of readers) {
    const language = locale ?? DEFAULT_LOCALE;
    groups.set(language, [...(groups.get(language) ?? []), email]);
  }
  return groups;
}

/** The database keeps the language somebody chose in the app beside their address (`sync_profile_auth_email_locale`). */
export async function readerOf(db: SupabaseClient, userId: string): Promise<Reader | null> {
  const { data, error } = await db.auth.admin.getUserById(userId);
  if (error) throw new Error(`reader lookup failed: ${error.message}`);
  const email = data.user?.email;
  // A deleted account keeps an address nobody can write to (RFC 2606).
  if (!email || email.endsWith("@account.invalid")) return null;
  const chosen: unknown = data.user?.user_metadata?.locale;
  return { email, locale: isLocale(chosen) ? chosen : DEFAULT_LOCALE };
}

/** An email that is a subject and some paragraphs, in both languages. */
type Words = readonly [subject: string, ...paragraphs: (string | false | null)[]];

export function inBothLanguages(words: Record<Locale, Words>): WriteEmail {
  return (locale) => {
    const [subject, ...paragraphs] = words[locale];
    return { subject, text: letter(...paragraphs) };
  };
}
