import type { Hyperdrive } from "@cloudflare/workers-types";

/** What the support portal runs on (wrangler.ops.jsonc). Only this Worker has any of it. */
export interface OpsEnv {
  /** Where the portal is. Its cookie and its passkeys work there and nowhere else. */
  OPS_ORIGIN: string;
  /** Postgres as `support_portal`, which runs the functions in the schema `support` and reads no table. */
  SUPPORT_DB: Pick<Hyperdrive, "connectionString">;
  /** What shows the database that a sign-in comes from this Worker. It keeps the hash. */
  PORTAL_KEY: string;
  /** The team's name at Cloudflare Access, and which of its applications this is. */
  ACCESS_TEAM: string;
  ACCESS_AUDIENCE: string;
  /** A key that may start the restore at Amazon and do nothing else (docs/RESTORE.md). */
  RESTORE_KEY_ID: string;
  RESTORE_KEY_SECRET: string;
  /** The restore's address at Amazon: arn:aws:states:<region>:<account>:stateMachine:loonext-restore */
  RESTORE_MACHINE: string;
}
