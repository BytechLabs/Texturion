import type { Translate } from "@/i18n/translate";

export type LinkedAccount = "google" | "apple";

const ACCOUNT_NAMES: Record<LinkedAccount, string> = { google: "Google", apple: "Apple" };

/** "Google", "Google or Apple", or null for somebody who only has a password. */
export function linkedAccountsName(accounts: LinkedAccount[], t: Translate): string | null {
  if (accounts.length > 1) return t("settings.signInGoogleOrApple");
  return accounts[0] ? ACCOUNT_NAMES[accounts[0]] : null;
}

/** Apple's private-relay email domain (`@privaterelay.appleid.com`). */
const APPLE_RELAY_DOMAIN = "privaterelay.appleid.com";

/**
 * True when `email` is an Apple private-relay address (§1.8). Such accounts may
 * have no reachable real inbox, so the Account screen shows the email read-only
 * with a "routed through Apple" note and steers the user to "Set a password"
 * as the reliable desktop-login path rather than offering inline email edit.
 */
export function isApplePrivateRelay(email: string | null | undefined): boolean {
  if (!email) return false;
  const at = email.lastIndexOf("@");
  if (at === -1) return false;
  return email.slice(at + 1).toLowerCase() === APPLE_RELAY_DOMAIN;
}

/** An unchanged address would send two emails for nothing. */
export function isEmailChanged(current: string | null | undefined, next: string): boolean {
  const address = next.trim().toLowerCase();
  return address.length > 0 && (current ?? "").trim().toLowerCase() !== address;
}
