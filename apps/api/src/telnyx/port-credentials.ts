import type { SupabaseClient } from "@supabase/supabase-js";

import { credentialKeyring } from "../calendar/config";
import { openCredential, sealCredential } from "../calendar/crypto";
import type { Env } from "../env";
import { captureException } from "../observability/capture";

/**
 * The losing carrier's account number and PIN, encrypted while a transfer is
 * open (a finished one keeps neither). The value stays in the column it was
 * always in, as `enc:v1:<key version>:<iv>:<ciphertext>`, with the key ring the
 * calendar connections use. Without a key ring the value is stored as typed,
 * and sealStoredPortCredentials encrypts it once there is one.
 */
const SEALED_PREFIX = "enc:v1:";

export const PORT_CREDENTIAL_FIELDS = ["account_number", "pin_passcode"] as const;
export type PortCredentialField = (typeof PORT_CREDENTIAL_FIELDS)[number];

interface PortIdentity {
  companyId: string;
  portRequestId: string;
}

function boundTo(field: PortCredentialField, port: PortIdentity): string {
  return `port-credential\0v1\0${field}\0${port.companyId}\0${port.portRequestId}`;
}

export function isSealed(value: string): boolean {
  return value.startsWith(SEALED_PREFIX);
}

export async function sealPortCredential(
  env: Env,
  field: PortCredentialField,
  value: string,
  port: PortIdentity,
): Promise<string> {
  const keyring = credentialKeyring(env);
  if (!keyring) return value;
  const sealed = await sealCredential(value, boundTo(field, port), keyring);
  return `${SEALED_PREFIX}${encodeURIComponent(sealed.keyVersion)}:${sealed.iv}:${sealed.ciphertext}`;
}

export async function openPortCredential(
  env: Env,
  field: PortCredentialField,
  stored: string,
  port: PortIdentity,
): Promise<string> {
  if (!isSealed(stored)) return stored;
  const keyring = credentialKeyring(env);
  if (!keyring) {
    throw new Error("a port credential is encrypted but no key ring is configured");
  }
  const [keyVersion, iv, ciphertext] = stored.slice(SEALED_PREFIX.length).split(":");
  if (!keyVersion || !iv || !ciphertext) {
    throw new Error("a stored port credential is malformed");
  }
  return openCredential(
    { keyVersion: decodeURIComponent(keyVersion), iv, ciphertext },
    boundTo(field, port),
    keyring,
  );
}

interface StoredCredentials {
  id: string;
  company_id: string;
  account_number: string | null;
  pin_passcode: string | null;
}

/** Encrypt what open transfers still hold as typed. Returns how many it wrote. */
export async function sealStoredPortCredentials(
  env: Env,
  db: SupabaseClient,
): Promise<number> {
  const { data, error } = await db
    .from("port_requests")
    .select("id,company_id,account_number,pin_passcode")
    .neq("status", "ported")
    .neq("status", "cancelled");
  if (error) throw new Error(`port_requests lookup failed: ${error.message}`);
  const rows = (data ?? []) as StoredCredentials[];
  const unsealed = rows.flatMap((row) =>
    PORT_CREDENTIAL_FIELDS.flatMap((field) => {
      const value = row[field];
      return value !== null && !isSealed(value) ? [{ row, field, value }] : [];
    }),
  );
  if (unsealed.length === 0) return 0;
  if (!credentialKeyring(env)) {
    void captureException(
      env,
      "port credentials are stored unencrypted: set CALENDAR_TOKEN_ENCRYPTION_KEYS and CALENDAR_TOKEN_ENCRYPTION_ACTIVE_KEY",
      { source: "api", level: "warning" },
    );
    return 0;
  }
  let written = 0;
  for (const { row, field, value } of unsealed) {
    const sealed = await sealPortCredential(env, field, value, {
      companyId: row.company_id,
      portRequestId: row.id,
    });
    // Matched on the old value, so an edit saved meanwhile is not overwritten.
    const { data: updated, error: updateError } =
      field === "account_number"
        ? await db
            .from("port_requests")
            .update({ account_number: sealed })
            .eq("id", row.id)
            .eq("account_number", value)
            .select("id")
        : await db
            .from("port_requests")
            .update({ pin_passcode: sealed })
            .eq("id", row.id)
            .eq("pin_passcode", value)
            .select("id");
    if (updateError) {
      throw new Error(`port_requests update failed: ${updateError.message}`);
    }
    written += (updated ?? []).length;
  }
  return written;
}
