import type { SupabaseClient } from "@supabase/supabase-js";

import { credentialKeyring } from "../calendar/config";
import { openCredential, sealCredential } from "../calendar/crypto";
import type { Env } from "../env";

/** The secret columns of `webhook_endpoints`: either `secret`, or the three sealed ones. */
export interface StoredSigningSecret {
  secret: string | null;
  secret_ciphertext: string | null;
  secret_iv: string | null;
  secret_key_version: string | null;
}

export const SIGNING_SECRET_COLUMNS = "secret,secret_ciphertext,secret_iv,secret_key_version";

const SEAL_BATCH = 50;

/** A sealed secret opens only for the endpoint it was sealed for. */
function boundTo(companyId: string, endpointId: string): string {
  return `webhook-signing-secret\0v1\0${companyId}\0${endpointId}`;
}

/** Without a keyring the secret is stored as it is, and `sealStoredSecrets` seals it once there is one. */
export async function sealSigningSecret(
  env: Env,
  endpoint: { companyId: string; endpointId: string },
  secret: string,
): Promise<StoredSigningSecret> {
  const keyring = credentialKeyring(env);
  if (!keyring) return { secret, secret_ciphertext: null, secret_iv: null, secret_key_version: null };
  const sealed = await sealCredential(secret, boundTo(endpoint.companyId, endpoint.endpointId), keyring);
  return {
    secret: null,
    secret_ciphertext: sealed.ciphertext,
    secret_iv: sealed.iv,
    secret_key_version: sealed.keyVersion,
  };
}

export async function openSigningSecret(
  env: Env,
  row: StoredSigningSecret & { id: string; company_id: string },
): Promise<string> {
  if (row.secret) return row.secret;
  const keyring = credentialKeyring(env);
  if (!keyring || !row.secret_ciphertext || !row.secret_iv || !row.secret_key_version) {
    throw new Error(`webhook signing secret cannot be opened for ${row.id}`);
  }
  return openCredential(
    { ciphertext: row.secret_ciphertext, iv: row.secret_iv, keyVersion: row.secret_key_version },
    boundTo(row.company_id, row.id),
    keyring,
  );
}

type SecretRow = StoredSigningSecret & { id: string; company_id: string };

/** Seals secrets stored before there was a key, and reseals those under a retired one. */
export async function sealStoredSecrets(env: Env, db: SupabaseClient): Promise<number> {
  const keyring = credentialKeyring(env);
  if (!keyring) return 0;
  const columns = `id,company_id,${SIGNING_SECRET_COLUMNS}`;
  const reads = await Promise.all([
    db.from("webhook_endpoints").select(columns).not("secret", "is", null).limit(SEAL_BATCH),
    db.from("webhook_endpoints").select(columns).neq("secret_key_version", keyring.activeVersion).limit(SEAL_BATCH),
  ]);

  const failures: unknown[] = [];
  let sealed = 0;
  for (const { data, error } of reads) {
    if (error) throw new Error(`webhook secrets to seal could not be read: ${error.message}`);
    for (const row of data as unknown as SecretRow[]) {
      try {
        await sealStoredSecret(env, db, row);
        sealed += 1;
      } catch (error_) {
        // One secret whose key is gone must not keep the others waiting.
        failures.push(error_);
      }
    }
  }
  if (failures.length > 0) throw new AggregateError(failures, "webhook secrets could not be sealed");
  return sealed;
}

async function sealStoredSecret(env: Env, db: SupabaseClient, row: SecretRow): Promise<void> {
  const sealed = await sealSigningSecret(
    env,
    { companyId: row.company_id, endpointId: row.id },
    await openSigningSecret(env, row),
  );
  const update = db.from("webhook_endpoints").update({
    secret: sealed.secret,
    secret_ciphertext: sealed.secret_ciphertext,
    secret_iv: sealed.secret_iv,
    secret_key_version: sealed.secret_key_version,
  }).eq("id", row.id);
  // A secret replaced since the read above no longer matches, and is left alone.
  const { error } = await (row.secret_ciphertext
    ? update.eq("secret_ciphertext", row.secret_ciphertext)
    : update.not("secret", "is", null));
  if (error) throw new Error(`webhook secret could not be sealed for ${row.id}: ${error.message}`);
}
