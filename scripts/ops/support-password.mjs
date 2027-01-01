/**
 * [D337] Gives the support portal a new password for the database (docs/SUPPORT-PORTAL.md).
 *
 *   node scripts/ops/support-password.mjs --host <the database's address> --out ~/loonext-support-sign-in
 *       Makes one and the portal's key, writes both to a file that only you can read, and prints
 *       the command that saves a verifier and a hash. Nobody can sign in with those.
 *   bash scripts/amazon/build.sh <commit> support-password --verifier '<verifier>' --key <hash> --apply
 *       Saves them. The ones before stop working at once, and everybody in support is signed out.
 */
import { createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

import { fail, parseArgs, runScript } from "./lib.mjs";
import { newPassword, scramVerifier } from "./set-agent-diag-password.mjs";

const { host, out, verifier, key: keyHash } = parseArgs();

if (verifier === undefined) {
  if (typeof host !== "string" || typeof out !== "string") fail("--host <address> and --out <new file> are required.");
  const password = newPassword();
  const key = randomBytes(32).toString("base64url");
  // `wx`: never over a file that is there.
  writeFileSync(out, `postgres://support_portal:${password}@${host}:5432/postgres\n${key}\n`, { mode: 0o600, flag: "wx" });
  console.log(`
  The first line of ${out} is the sign-in for Hyperdrive, and the second one is PORTAL_KEY.
  Save what the database checks them with:
    bash scripts/amazon/build.sh <commit> support-password --verifier '${scramVerifier(password)}' --key ${createHash("sha256").update(key).digest("hex")} --apply
`);
} else {
  if (typeof keyHash !== "string") fail("--key <hash> is required with --verifier.");
  await runScript("support-password", async ({ apply, db }) => {
    console.log("  The support portal gets a new password and a new key.");
    if (!apply) return;
    await db.ownerRpc("support_portal_password", { p_verifier: verifier, p_key_hash: keyHash });
    console.log("  Done.");
  });
}
