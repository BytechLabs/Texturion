/**
 * The Lambda `loonext-restore`: runs one step of a restore when the state machine asks.
 *
 * It sits in the database's own network, without a way to the internet, and holds no
 * password. It signs in with tokens it makes from its role's keys, each good for fifteen
 * minutes: here as restore_job, and on a copy as the owner. Its role may not sign in here as
 * the owner (docs/deploy/amazon-restore.yaml), and it refuses to try.
 */
import { AwsV4Signer } from "aws4fetch";
import { Client } from "pg";

import { restoreStep, RestoreStoppedError } from "./steps";
import type { Database, Step } from "./steps";

const COPY = /^loonext-restore-[0-9a-f-]{36}\.[a-z0-9]+\.[a-z0-9-]+\.rds\.amazonaws\.com$/;

interface Keys {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string | undefined;
  region: string;
}

/** What Amazon's database takes for a password: a signed address, without the "https://". */
export async function signInToken(host: string, user: string, keys: Keys, datetime?: string): Promise<string> {
  const url = `https://${host}:5432/?Action=connect&DBUser=${user}&X-Amz-Expires=900`;
  const signer = new AwsV4Signer({ url, method: "GET", service: "rds-db", signQuery: true, ...keys, ...(datetime && { datetime }) });
  const signed = await signer.sign();
  return signed.url.toString().slice("https://".length);
}

export function isCopy(host: string): boolean {
  return COPY.test(host);
}

const setting = (name: string): string => {
  const value = process.env[name];
  if (value === undefined || value === "") throw new RestoreStoppedError(`${name} is not set`);
  return value;
};

async function connect(host: string, user: string): Promise<Database> {
  const password = await signInToken(host, user, {
    accessKeyId: setting("AWS_ACCESS_KEY_ID"),
    secretAccessKey: setting("AWS_SECRET_ACCESS_KEY"),
    sessionToken: process.env.AWS_SESSION_TOKEN,
    region: setting("AWS_REGION"),
  });
  const client = new Client({
    host, user, password, port: 5432, database: "postgres",
    // Amazon's own authority comes from NODE_EXTRA_CA_CERTS.
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 20_000,
    // One transaction reads a table on the copy while the other database takes its rows.
    // And the database gives up before this function has to, or it would go on writing alone.
    options: "-c idle_in_transaction_session_timeout=600000 -c statement_timeout=840000",
  });
  // A connection that breaks between two queries must not end the program without an answer.
  client.on("error", () => undefined);
  await client.connect();
  return client;
}

export async function handler(event: Step, context: { getRemainingTimeInMillis(): number }): Promise<unknown> {
  return restoreStep(event, {
    live: async () => connect(setting("LIVE_HOST"), "restore_job"),
    copy: async (host) => {
      if (!isCopy(host) || host === setting("LIVE_HOST")) throw new RestoreStoppedError("That is no copy");
      return connect(host, "postgres");
    },
    msLeft: () => context.getRemainingTimeInMillis(),
  });
}
