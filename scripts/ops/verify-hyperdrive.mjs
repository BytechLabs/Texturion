#!/usr/bin/env node
/**
 * Every Hyperdrive that a Worker of ours names must have query caching off and check the
 * database's certificate. With caching on, a screen shows what was there before a change.
 * It may open only a few connections: each takes memory on the database, and questions
 * that wait a moment for a free one are answered sooner than forty at once.
 *
 *   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/ops/verify-hyperdrive.mjs
 *
 * The token needs "Hyperdrive: Read".
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { parseJsonc } from "../../tools/rig/src/jsonc.mjs";

const WORKER = join(import.meta.dirname, "..", "..", "apps", "api", "wrangler.jsonc");

const MOST_CONNECTIONS = 15;

/** What is wrong with one Hyperdrive in Cloudflare's answer, or null. */
export function hyperdriveProblem({ caching, mtls, origin_connection_limit: connections }) {
  if (caching?.disabled !== true) return "caches answers";
  if (mtls?.sslmode !== "verify-full") return "does not check the database's certificate";
  if (!(connections <= MOST_CONNECTIONS)) return `may open more than ${MOST_CONNECTIONS} connections`;
  return null;
}

async function main() {
  const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account } = process.env;
  if (!token || !account) throw new Error("CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID must be set");
  const { hyperdrive } = parseJsonc(readFileSync(WORKER, "utf8"));
  for (const { binding, id } of hyperdrive) {
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/hyperdrive/configs/${id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.status === 403) {
      console.log("::warning title=Hyperdrive not checked::The Cloudflare token needs Hyperdrive: Read to see whether caching is off.");
      return;
    }
    if (!response.ok) throw new Error(`${binding}: Cloudflare answered ${response.status}`);
    const problem = hyperdriveProblem((await response.json()).result);
    if (problem !== null) throw new Error(`${binding} ${problem}`);
    console.log(`${binding} never caches, checks the certificate and keeps to ${MOST_CONNECTIONS} connections`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
