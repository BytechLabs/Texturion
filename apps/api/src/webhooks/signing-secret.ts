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

/** Seals secrets stored before there was a key, and reseals those under a retired one. */
export async function sealStoredSecrets(env: Env, db: SupabaseClient): Promise<number> {
  const keyring = credentialKeyring(env);
  if (!keyring) return 0;
  const { data, error } = await db
    .from("webhook_endpoints")
    .select(`id,company_id,${SIGNING_SECRET_COLUMNS}`)
    .or(`secret.not.is.null,secret_key_version.neq."${keyring.activeVersion}"`)
    .limit(SEAL_BATCH);
  if (error) throw new Error(`webhook secrets to seal could not be read: ${error.message}`);

  const rows = (data ?? []) as unknown as (StoredSigningSecret & { id: string; company_id: string })[];
  for (const row of rows) {
    const sealed = await sealSigningSecret(
      env,
      { companyId: row.company_id, endpointId: row.id },
      await openSigningSecret(env, row),
    );
    const update = db.from("webhook_endpoints").update(sealed).eq("id", row.id);
    // A secret replaced since the read above no longer matches, and is left alone.
    const { error: sealError } = await (row.secret_ciphertext
      ? update.eq("secret_ciphertext", row.secret_ciphertext)
      : update.not("secret", "is", null));
    if (sealError) throw new Error(`webhook secret could not be sealed for ${row.id}: ${sealError.message}`);
  }
  return rows.length;
}
