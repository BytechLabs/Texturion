/**
 * [D337] Who works in the support portal, and the link somebody adds a passkey with.
 *
 *   node scripts/ops/support-staff.mjs --email helga@example.com
 *       Makes a link on this computer and prints the command that saves its hash.
 *   bash scripts/amazon/build.sh <commit> support-staff --email helga@example.com --link-hash <hash> --apply
 *       Saves it. The link then works once, for an hour, and only for whoever Cloudflare
 *       Access let in with that address.
 *   bash scripts/amazon/build.sh <commit> support-staff --email helga@example.com --leaves --apply
 *       Ends their sessions and deletes their passkeys.
 *
 * Only the database's owner may do either, so the server and the portal can't. Don't run
 * this as a GitHub job: its log is public, and it names people.
 */
import { createHash, randomBytes } from "node:crypto";

import { fail, parseArgs, runScript } from "./lib.mjs";

const { email, "link-hash": hash, leaves } = parseArgs();
if (typeof email !== "string" || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail("--email <address> is required.");

if (hash === undefined && leaves !== true) {
  const token = randomBytes(32).toString("base64url");
  console.log(`
  Save it first:
    bash scripts/amazon/build.sh <commit> support-staff --email ${email} --link-hash ${createHash("sha256").update(token).digest("hex")} --apply

  Then ${email} opens this, once and within an hour:
    https://ops.loonext.com/passkey#${token}
`);
} else {
  await runScript("support-staff", async ({ apply, db }) => {
    console.log(leaves === true ? `  ${email} leaves support.` : `  ${email} may add a passkey with the link of ${hash}.`);
    if (!apply) return;
    const isDone = leaves === true
      ? await db.ownerRpc("support_staff_leaves", { p_email: email })
      : await db.ownerRpc("support_staff_link", { p_email: email, p_link_hash: hash });
    console.log(isDone === false ? "  They didn't work in support." : "  Done.");
  });
}
