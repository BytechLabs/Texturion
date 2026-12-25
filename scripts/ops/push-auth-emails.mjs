/**
 * Publish the sign-in emails and sign-in rules to the hosted Supabase project.
 *
 *   node scripts/ops/push-auth-emails.mjs            # say what differs
 *   node scripts/ops/push-auth-emails.mjs --apply    # write it, then read it back
 *
 * The emails live in supabase/templates and their subjects in
 * supabase/config.toml, which only the local stack reads. The website and both
 * apps ask for the code these emails carry, so an email left behind by a
 * release leaves people at a screen asking for a code they were never sent.
 * How long a code lasts, when a password change asks for one, how long an unused
 * session stays signed in and how many second steps an account holds are
 * published with them.
 *
 * Needs SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { fail } from "./lib.mjs";

const REPO = join(import.meta.dirname, "../..");

const TEMPLATE = /^\[auth\.email\.template\.(\w+)\]\nsubject = (.+)\ncontent_path = "(.+)"$/gm;

/** A TOML string: single quotes hold it as written, double quotes take JSON's escapes. */
const tomlString = (quoted) =>
  quoted.startsWith("'") ? quoted.slice(1, -1) : JSON.parse(quoted);

/** The first uncommented `name = value`, parsed. */
function tomlValue(config, name) {
  const written = new RegExp(String.raw`^${name} = (\S+)$`, "m").exec(config)?.[1];
  if (written === undefined) throw new Error(`supabase/config.toml has no ${name}.`);
  return JSON.parse(written);
}

/** "720h" as 720, the unit Supabase's API takes. */
function tomlHours(config, name) {
  const hours = /^(\d+)h$/.exec(tomlValue(config, name))?.[1];
  if (hours === undefined) throw new Error(`${name} must be whole hours, like "720h".`);
  return Number(hours);
}

/** The project settings this repository decides, by the names Supabase's API gives them. */
export function authEmailSettings(read = (path) => readFileSync(join(REPO, path), "utf8")) {
  const config = read("supabase/config.toml").replaceAll("\r\n", "\n");
  const settings = {
    mailer_otp_length: tomlValue(config, "otp_length"),
    mailer_otp_exp: tomlValue(config, "otp_expiry"),
    security_update_password_require_reauthentication: tomlValue(config, "secure_password_change"),
    sessions_inactivity_timeout: tomlHours(config, "inactivity_timeout"),
    mfa_max_enrolled_factors: tomlValue(config, "max_enrolled_factors"),
    // Refuses passwords known from leaks. config.toml has no name for this one.
    password_hibp_enabled: true,
  };
  for (const [, name, subject, path] of config.matchAll(TEMPLATE)) {
    settings[`mailer_subjects_${name}`] = tomlString(subject);
    settings[`mailer_templates_${name}_content`] = read(path);
  }
  return settings;
}

export const settingsThatDiffer = (wanted, hosted) =>
  Object.keys(wanted).filter((name) => wanted[name] !== hosted[name]);

async function main() {
  const { SUPABASE_ACCESS_TOKEN: token, SUPABASE_PROJECT_REF: ref } = process.env;
  if (!token || !ref) fail("SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF must be set.");

  const call = async (init) => {
    const response = await fetch(`https://api.supabase.com/v1/projects/${ref}/config/auth`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    });
    if (!response.ok) fail(`Supabase answered ${response.status}: ${await response.text()}`);
    return response.json();
  };

  const wanted = authEmailSettings();
  const stale = settingsThatDiffer(wanted, await call());
  if (stale.length === 0) {
    console.log("The hosted emails and sign-in rules already match the repository.");
    return;
  }
  console.log(`Different on the hosted project:\n  ${stale.join("\n  ")}`);
  if (!process.argv.includes("--apply")) {
    console.log("\nNothing was written. Run again with --apply to publish.");
    return;
  }
  await call({
    method: "PATCH",
    body: JSON.stringify(Object.fromEntries(stale.map((name) => [name, wanted[name]]))),
  });
  const left = settingsThatDiffer(wanted, await call());
  if (left.length > 0) fail(`Still different after writing: ${left.join(", ")}`);
  console.log("\nPublished.");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
