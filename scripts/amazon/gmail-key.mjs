#!/usr/bin/env node
/**
 * Makes the user name and password that Gmail sends email with (docs/deploy/10-email-inbox.md),
 * and puts both in Amazon's Parameter Store. The password is never printed.
 *
 *   aws login && node scripts/amazon/gmail-key.mjs
 */
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const USER = "loonext-gmail-sender";
const REGION = "us-east-2";

/** https://docs.aws.amazon.com/ses/latest/dg/smtp-credentials.html */
export function smtpPassword(secretAccessKey, region) {
  const key = ["11111111", region, "ses", "aws4_request", "SendRawEmail"].reduce(
    (previous, text) => createHmac("sha256", previous).update(text).digest(),
    `AWS4${secretAccessKey}`,
  );
  return Buffer.concat([Buffer.from([4]), key]).toString("base64");
}

function aws(args) {
  const output = execFileSync("aws", [...args, "--region", REGION, "--output", "json"], { encoding: "utf8" });
  return output ? JSON.parse(output) : undefined;
}

/** The value goes in through a file only we can read: other programs can see a command's arguments. */
function save(Name, Value) {
  const folder = mkdtempSync(join(tmpdir(), "gmail-key-"));
  const file = join(folder, "parameter.json");
  try {
    writeFileSync(file, JSON.stringify({ Name, Value, Type: "SecureString", Overwrite: true }), { mode: 0o600 });
    aws(["ssm", "put-parameter", "--cli-input-json", `file://${file}`]);
  } finally {
    rmSync(folder, { recursive: true });
  }
}

function main() {
  const { AccessKeyId, SecretAccessKey } = aws(["iam", "create-access-key", "--user-name", USER]).AccessKey;
  try {
    save("/loonext/gmail-username", AccessKeyId);
    save("/loonext/gmail-password", smtpPassword(SecretAccessKey, REGION));
  } catch (error) {
    aws(["iam", "delete-access-key", "--user-name", USER, "--access-key-id", AccessKeyId]);
    throw error;
  }
  console.log("Saved in Parameter Store as /loonext/gmail-username and /loonext/gmail-password.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
