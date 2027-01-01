import { createRemoteJWKSet, jwtVerify } from "jose";

import type { OpsEnv } from "./env";

/** Kept between requests, because jose keeps the keys it read for ten minutes. */
const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

/**
 * Who Cloudflare Access let in, or null. Access stands in front of the whole address and
 * signs each request it lets through. That is checked again here, so a request that came
 * another way gets nowhere.
 */
export async function whoCameIn(env: OpsEnv, request: Request): Promise<string | null> {
  const token = request.headers.get("cf-access-jwt-assertion");
  // Without either, jose would leave that check out.
  if (token === null || !env.ACCESS_TEAM || !env.ACCESS_AUDIENCE) return null;
  const issuer = `https://${env.ACCESS_TEAM}.cloudflareaccess.com`;
  let keys = keySets.get(issuer);
  if (keys === undefined) {
    keys = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
    keySets.set(issuer, keys);
  }
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer, audience: env.ACCESS_AUDIENCE, algorithms: ["RS256"], requiredClaims: ["exp", "iat", "email"],
    });
    // A service token has no person behind it.
    return payload.type === "app" && typeof payload.email === "string" && payload.email !== "" ? payload.email.toLowerCase() : null;
  } catch {
    return null;
  }
}
