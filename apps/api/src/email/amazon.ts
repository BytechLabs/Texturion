import { AwsClient } from "aws4fetch";

import type { Env } from "../env";
import { emailCredential } from "../environments/policy";
import { fetchWithDeadline } from "../http/deadline";

/** Amazon SES, which sends every email of the product (D266). */

/** Made by docs/deploy/amazon-email.yaml. It is what reports bounces and complaints. */
export const AMAZON_CONFIGURATION_SET = "loonext";

/** One message to one address. */
export interface OutgoingEmail {
  from: string;
  to: [string];
  subject: string;
  html: string;
  text: string;
  reply_to: string;
  headers?: Record<string, string>;
}

/** Amazon answered and did not take the message, so it can safely be sent again. */
export class AmazonRefusedError extends Error {
  /** Too many at once, or trouble on Amazon's side. The next try may well work. */
  readonly busy: boolean;

  constructor(status: number, body: string) {
    super(`Amazon email send failed: HTTP ${status}${body ? ` — ${body.slice(0, 500)}` : ""}`);
    this.name = "AmazonRefusedError";
    this.busy = status === 429 || status >= 500;
  }
}

/**
 * Signed for Amazon. The rig holds no key of ours, so it gives its guard a
 * token, and the guard checks the recipient and signs the request (D142).
 */
async function emailRequest(env: Env, body: string): Promise<Request> {
  const { SES_API_BASE: base = `https://email.${env.SES_REGION}.amazonaws.com` } = env;
  const url = `${base}/v2/email/outbound-emails`;
  const request = { method: "POST", headers: { "Content-Type": "application/json" }, body };
  const credential = emailCredential(env);
  if (credential.kind === "guard") {
    return new Request(url, {
      ...request,
      headers: { ...request.headers, Authorization: `Bearer ${credential.bearer}` },
    });
  }
  const client = new AwsClient({
    accessKeyId: env.SES_ACCESS_KEY_ID,
    secretAccessKey: env.SES_SECRET_ACCESS_KEY,
    region: env.SES_REGION,
    service: "ses",
  });
  return client.sign(url, request);
}

/**
 * Sends one message and returns Amazon's id for it. A refusal, such as a paused
 * account or a used-up quota, is an `AmazonRefusedError`. A timeout is not,
 * because Amazon may have sent the message.
 */
export async function sendThroughAmazon(env: Env, message: OutgoingEmail): Promise<string> {
  // oxlint-disable-next-line unicorn/text-encoding-identifier-case -- The name email uses for it, not JavaScript's.
  const utf8 = (Data: string) => ({ Data, Charset: "UTF-8" });
  const request = await emailRequest(env, JSON.stringify({
    FromEmailAddress: message.from,
    Destination: { ToAddresses: message.to },
    ReplyToAddresses: [message.reply_to],
    ConfigurationSetName: AMAZON_CONFIGURATION_SET,
    Content: {
      Simple: {
        Subject: utf8(message.subject),
        Body: { Html: utf8(message.html), Text: utf8(message.text) },
        ...(message.headers === undefined ? {} : {
          Headers: Object.entries(message.headers).map(([Name, Value]) => ({ Name, Value })),
        }),
      },
    },
  }));
  const response = await fetchWithDeadline(request, undefined, 10_000);
  if (!response.ok) {
    throw new AmazonRefusedError(response.status, await response.text().catch(() => ""));
  }
  const { MessageId } = await response.json<{ MessageId?: unknown }>();
  if (typeof MessageId !== "string") {
    throw new TypeError("Amazon email send failed: response carried no message id.");
  }
  return MessageId;
}
