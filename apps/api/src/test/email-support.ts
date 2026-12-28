import { createHash } from "node:crypto";

import type { OutgoingEmail } from "../email/amazon";

/** A type of its own, because a test keeps it as a plain record of fields. */
type SentEmail = { [Field in keyof OutgoingEmail]: OutgoingEmail[Field] };

/** Where the Worker sends an email, with the region of `completeEnv()`. */
export const EMAIL_URL = "https://email.us-east-2.amazonaws.com/v2/email/outbound-emails";

interface AmazonEmail {
  FromEmailAddress: string;
  Destination: { ToAddresses: [string] };
  ReplyToAddresses: string[];
  Content: {
    Simple: {
      Subject: { Data: string };
      Body: { Html: { Data: string }; Text: { Data: string } };
      Headers?: { Name: string; Value: string }[];
    };
  };
}

/** The email in a request to Amazon, in the shape our own code has it. */
export function emailIn(body: unknown): SentEmail {
  const { FromEmailAddress, Destination, ReplyToAddresses, Content } = body as AmazonEmail;
  const { Subject, Body, Headers } = Content.Simple;
  return {
    from: FromEmailAddress,
    to: Destination.ToAddresses,
    subject: Subject.Data,
    html: Body.Html.Data,
    text: Body.Text.Data,
    reply_to: ReplyToAddresses[0],
    ...(Headers ? { headers: Object.fromEntries(Headers.map(({ Name, Value }) => [Name, Value])) } : {}),
  };
}

export async function sentEmail(request: Request): Promise<SentEmail> {
  return emailIn(await request.clone().json());
}

/** The same address, for a harness that finds its calls by pattern. */
export const AMAZON_EMAIL = /email\.us-east-2\.amazonaws\.com\/v2\/email\/outbound-emails/;

/** The name of an email to one person, as the database holds it: hashed, so no address is kept. */
export function sendKey(idempotencyKey: string, address: string): string {
  return createHash("sha256").update(`${idempotencyKey}:${address}`).digest("hex");
}

/**
 * One entry for each email, with everybody it went to: Amazon gets a request per person.
 * They leave together, so whichever arrived first says nothing. The addresses are sorted.
 */
export function addSent<T extends { to: string[]; subject: string; text: string }>(sent: T[], email: T): void {
  const same = sent.find(({ subject, text }) => subject === email.subject && text === email.text);
  if (same) same.to = [...same.to, ...email.to].toSorted();
  else sent.push(email);
}

/** The emails in the requests a harness recorded, one entry for each. */
export function emailsIn(calls: { json: () => unknown }[]): (Omit<SentEmail, "to"> & { to: string[] })[] {
  const sent: (Omit<SentEmail, "to"> & { to: string[] })[] = [];
  for (const call of calls) addSent(sent, emailIn(call.json()));
  return sent;
}
