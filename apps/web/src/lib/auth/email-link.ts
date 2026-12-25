/** Where an email link waits for a yes while somebody is already signed in. */
export const SWITCH_ACCOUNT_PATH = "/auth/switch-account";

const LINK_PARAMS = ["type", "token_hash", "next"] as const;

/** The parts of an email link its confirmation reads, and nothing else. */
export function emailLinkQuery(params: { get: (name: string) => string | null }): string {
  const query = new URLSearchParams();
  for (const name of LINK_PARAMS) {
    const value = params.get(name);
    if (value) query.set(name, value);
  }
  return `?${query}`;
}
