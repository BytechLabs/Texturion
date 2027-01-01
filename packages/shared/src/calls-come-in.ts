/**
 * While a late payment is being retried, customers' calls still ring and can
 * leave a voicemail (D97). Only what the business starts itself waits.
 */
export function callsStillComeIn(subscriptionStatus: string | null | undefined): boolean {
  return subscriptionStatus === "active" || subscriptionStatus === "past_due";
}
