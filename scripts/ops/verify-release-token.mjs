#!/usr/bin/env node
/**
 * A release starts here, before it changes anything: may its Cloudflare token do what the
 * later steps need? Without this, a missing right would stop it after the migrations.
 *
 *   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/ops/verify-release-token.mjs
 *
 * A token can't list its own rights. So this asks Cloudflare to make a thing without a
 * name, which it never does: it says that the right is missing, or that the name is.
 */
import { pathToFileURL } from "node:url";

const REFUSED = new Set([9106, 9109, 10_000]);

/** Whether Cloudflare's answer to an unfinished request says that the right is missing. */
export const isRefused = ({ status, errors }) =>
  status === 401 || status === 403 || errors.some(({ code }) => REFUSED.has(code));

async function mayMake(what, { token, account }) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/${what}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: "{}",
  });
  if (response.status >= 500) throw new Error(`Cloudflare answered ${response.status} about ${what}`);
  const { errors } = await response.json();
  return !isRefused({ status: response.status, errors: errors ?? [] });
}

async function main() {
  const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account } = process.env;
  if (!token || !account) throw new Error("CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID must be set");
  const [queues, buckets] = await Promise.all(["queues", "r2/buckets"].map((what) => mayMake(what, { token, account })));
  if (!queues) throw new Error("The release's Cloudflare token needs Queues: Edit. See docs/deploy/05-workers-deploy.md");
  if (buckets) console.log("::warning title=Cloudflare token::The release only needs Workers R2 Storage: Read, not Edit.");
  console.log("The Cloudflare token may do what the release needs");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
