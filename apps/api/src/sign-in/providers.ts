import { RefusalError } from "./refusals";

/**
 * Whose accounts people may sign in with, by the way they come: through the provider's
 * own page, or with a token an app already got from the phone. A test holds every button
 * in the apps against this list.
 */
export const PROVIDERS = {
  authorize: ["google"],
  id_token: ["apple"],
} as const;

export const isOffered = (way: keyof typeof PROVIDERS, provider: string | undefined): boolean =>
  PROVIDERS[way].some((offered) => offered === provider);

export const notOffered = () =>
  new RefusalError(400, "validation_failed", "Unsupported provider: provider is not enabled");
