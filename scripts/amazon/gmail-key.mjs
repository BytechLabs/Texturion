#!/usr/bin/env node
/**
 * Makes the user name and password that Gmail sends email with (docs/deploy/10-email-inbox.md),
 * and puts both in Amazon's Parameter Store. The password is never printed.
 *
 *   aws login && node scripts/amazon/gmail-key.mjs
 */
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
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

/** Secrets go in through stdin, because other programs can read a command's arguments. */
function aws(args, input) {
  const output = execFileSync("aws", [...args, "--region", REGION, "--output", "json"], {
    input: input && JSON.stringify(input),
    encoding: "utf8",
    stdio: ["pipe", "pipe", "inherit"],
  });
  return output ? JSON.parse(output) : undefined;
}

function main() {
  const { AccessKeyId, SecretAccessKey } = aws(["iam", "create-access-key", "--user-name", USER]).AccessKey;
  const save = (Name, Value) =>
    aws(["ssm", "put-parameter", "--cli-input-json", "file:///dev/stdin"], {
      Name,
      Value,
      Type: "SecureString",
      Overwrite: true,
    });
  try {
    save("/loonext/gmail/username", AccessKeyId);
    save("/loonext/gmail/password", smtpPassword(SecretAccessKey, REGION));
  } catch (error) {
    aws(["iam", "delete-access-key", "--user-name", USER, "--access-key-id", AccessKeyId]);
    throw error;
  }
  console.log("Saved in Parameter Store as /loonext/gmail/username and /loonext/gmail/password.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
