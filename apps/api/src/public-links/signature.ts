import { purposeKey } from "../auth/purpose-key";
import type { Env } from "../env";

/**
 * The signature that goes in a link a browser opens. A browser cannot send a sign-in, so
 * the signature is the permission. One made for one `purpose` opens nothing else.
 */
export async function signLink(env: Env, purpose: string, link: string): Promise<string> {
  const signature = await crypto.subtle.sign("HMAC", await purposeKey(env, purpose), bytesOf(link));
  return Buffer.from(signature).toString("hex");
}

export async function isSignedLink(
  env: Env,
  purpose: string,
  link: string,
  signature: string,
): Promise<boolean> {
  return crypto.subtle.verify(
    "HMAC",
    await purposeKey(env, purpose),
    Uint8Array.from(Buffer.from(signature, "hex")),
    bytesOf(link),
  );
}

function bytesOf(link: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(new TextEncoder().encode(link));
}
