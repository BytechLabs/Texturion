#!/usr/bin/env node
/**
 * The bucket with copies of deleted files must refuse changes for 90 days, delete them
 * itself after that, and have no public address.
 *
 *   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/ops/verify-locked-files.mjs
 *
 * The token needs "Workers R2 Storage: Read".
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { parseJsonc } from "../../tools/rig/src/jsonc.mjs";

const KEEPER = join(import.meta.dirname, "..", "..", "apps", "api", "wrangler.keeper.jsonc");
const KEPT_S = 90 * 86_400;

/** What is wrong with the bucket's rules in Cloudflare's answers, or null. */
export function lockedFilesProblem({ lock, lifecycle, publicAddress, domains }) {
  // The longest lock counts, so a second one could keep the copies for longer than we say.
  const locks = (lock.rules ?? []).filter(({ enabled }) => enabled === true);
  const areRight = locks.every(
    ({ prefix, condition }) =>
      (prefix ?? "") === "" && condition?.type === "Age" && condition.maxAgeSeconds === KEPT_S,
  );
  if (locks.length === 0 || !areRight) return "is not locked for 90 days";
  const isEmptied = (lifecycle.rules ?? []).some((rule) => {
    const when = rule.deleteObjectsTransition?.condition;
    return rule.enabled === true && (rule.conditions?.prefix ?? "") === "" && when?.type === "Age" && when.maxAge === KEPT_S;
  });
  if (!isEmptied) return "does not delete files after 90 days";
  if (publicAddress.enabled !== false || (domains.domains ?? []).length > 0) return "has a public address";
  return null;
}

async function main() {
  const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account } = process.env;
  if (!token || !account) throw new Error("CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID must be set");
  const { r2_buckets: buckets } = parseJsonc(readFileSync(KEEPER, "utf8"));
  const { bucket_name: bucket } = buckets.find(({ binding }) => binding === "DELETED_FILES");
  const ask = async (what) => {
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/${bucket}/${what}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.status === 403) throw new Error("The Cloudflare token needs Workers R2 Storage: Read");
    if (!response.ok) throw new Error(`${bucket}: Cloudflare answered ${response.status} about ${what}`);
    return (await response.json()).result;
  };
  const [lock, lifecycle, publicAddress, domains] = await Promise.all(
    ["lock", "lifecycle", "domains/managed", "domains/custom"].map(ask),
  );
  const problem = lockedFilesProblem({ lock, lifecycle, publicAddress, domains });
  if (problem !== null) throw new Error(`${bucket} ${problem}. See docs/deploy/05-workers-deploy.md`);
  console.log(`${bucket} is locked for 90 days, deletes files after that, and has no public address`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
