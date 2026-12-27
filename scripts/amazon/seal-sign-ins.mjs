/**
 * Seals what came along from Supabase with SIGN_IN_SECRET, once, after the last copy:
 * password hashes, authenticator secrets and recovery codes. Our own sign-in reads no
 * other kind (apps/api/src/sign-in). A second run changes nothing.
 *
 *   SIGN_IN_SECRET=… bash scripts/amazon/with-database.sh node scripts/amazon/seal-sign-ins.mjs
 */
import { execFileSync } from "node:child_process";
import { createCipheriv, createHmac, randomBytes } from "node:crypto";

const hmac = (key, text) => createHmac("sha256", key).update(text).digest();
const keyFor = (secret, purpose) => hmac(secret, `sign-in:${purpose}`);

/** The same as `encrypt` in apps/api/src/sign-in/secrets.ts. */
function seal(secret, purpose, text) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(secret, purpose), iv);
  const sealed = Buffer.concat([cipher.update(text, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return `sealed1:${iv.toString("base64url")}.${sealed.toString("base64url")}`;
}

export const sealPassword = (secret, hash) => `moved1:${seal(secret, "moved-password", hash)}`;
export const sealAuthenticator = (secret, base32) => seal(secret, "factor", base32);
export const keyRecoveryCode = (secret, sha256) =>
  `keyed1:${hmac(keyFor(secret, "recovery-code"), sha256).toString("hex")}`;

function psql(sql) {
  return execFileSync("psql", ["-X", "-At", "-v", "ON_ERROR_STOP=1", "-1", "-f", "-"], {
    input: sql,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
}

/** Seals one column of one table. What is in it never reaches the log. */
function sealColumn({ table, column, where, by }) {
  const rows = psql(`select json_build_object('id', id, 'value', ${column}) from ${table} where ${where};`)
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  if (rows.length > 0) {
    const changes = JSON.stringify(rows.map(({ id, value }) => ({ id, was: value, value: by(value) })));
    psql(`update ${table} t set ${column} = c.value
      from json_to_recordset($sealed$${changes}$sealed$) as c(id uuid, was text, value text)
      where t.id = c.id and t.${column} = c.was;`);
  }
  const left = Number(psql(`select count(*) from ${table} where ${where};`));
  if (left > 0) throw new Error(`${left} rows of ${table} are still not sealed`);
  console.log(`${table}: sealed ${rows.length}`);
}

function main() {
  const secret = process.env.SIGN_IN_SECRET ?? "";
  if (secret.length < 32) throw new Error("SIGN_IN_SECRET is missing");
  sealColumn({
    table: "auth.users",
    column: "encrypted_password",
    where: "encrypted_password <> '' and encrypted_password not like 'moved1:%' and encrypted_password not like 'keyed1:%'",
    by: (hash) => sealPassword(secret, hash),
  });
  sealColumn({
    table: "auth.mfa_factors",
    column: "secret",
    where: "secret is not null and secret not like 'sealed1:%'",
    by: (base32) => sealAuthenticator(secret, base32),
  });
  sealColumn({
    table: "public.mfa_recovery_codes",
    column: "code_hash",
    where: "code_hash not like 'keyed1:%'",
    by: (hash) => keyRecoveryCode(secret, hash),
  });
}

if (import.meta.main) main();
