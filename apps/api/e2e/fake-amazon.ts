/**
 * D31 launch-pass harness: a fake of Amazon's email service.
 *
 * A real node:http server for the one email request the Worker makes,
 * `POST /v2/email/outbound-emails` (src/email/amazon.ts). The Worker reaches
 * it through `env.SES_API_BASE`, the same seam the rig's guard uses, exactly
 * as the Telnyx and Stripe fakes are reached through theirs. So `fetch` is not
 * patched, and a send that skipped the seam would go to the real Amazon and
 * fail the run instead of being quietly captured.
 *
 * Every accepted message is kept whole for assertions. A request that is not
 * a well-formed send is refused as Amazon refuses one, so a malformed body
 * fails the flow that sent it rather than passing as delivered.
 *
 * Lives under apps/api/e2e/ ONLY; never imported by src/.
 */
import { createServer } from 'node:http';
import type { IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from "node:net";

// The extension is for scripts/web-journey.mjs, which runs this file as it is.
import { emailIn } from "../src/test/email-support.ts";

const SEND_PATH = "/v2/email/outbound-emails";

export interface SentEmail {
  to: string[];
  subject: string;
  from: string;
  text: string;
  html: string;
  reply_to: string;
  headers?: Record<string, string>;
  /** What signed the request, so a test can tell it used our key. */
  authorization: string | null;
}

export interface FakeAmazon {
  origin: string;
  /** Every message accepted, oldest first. */
  emails: SentEmail[];
  /** Requests that were not a well-formed send. */
  refused: { method: string; path: string }[];
  reset(): void;
  close(): Promise<void>;
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

function parseSend(raw: string): Omit<SentEmail, "authorization"> | null {
  try {
    const email = emailIn(JSON.parse(raw));
    const { from, to, subject, text, html } = email;
    const words = [from, ...to, subject, text, html];
    return to.length > 0 && words.every((word) => typeof word === "string" && word !== "") ? email : null;
  } catch {
    return null;
  }
}

export async function startFakeAmazon(): Promise<FakeAmazon> {
  const emails: SentEmail[] = [];
  const refused: { method: string; path: string }[] = [];

  const server: Server = createServer((req, res) => {
    void (async () => {
      const raw = await readBody(req);
      const method = req.method ?? "GET";
      const path = new URL(req.url ?? "/", "http://amazon.local").pathname;
      const sent = method === "POST" && path === SEND_PATH ? parseSend(raw) : null;
      if (sent === null) {
        refused.push({ method, path });
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ message: `not a well-formed email: ${method} ${path}` }));
        return;
      }
      const auth = req.headers.authorization;
      emails.push({ ...sent, authorization: typeof auth === "string" ? auth : null });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ MessageId: `email_e2e_${emails.length}` }));
    })();
  });

  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const {port} = (server.address() as AddressInfo);

  return {
    origin: `http://127.0.0.1:${port}`,
    emails,
    refused,
    reset: () => {
      emails.length = 0;
      refused.length = 0;
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
