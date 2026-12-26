/**
 * What a customer has to know once their number has a date to move, on all three clients.
 *
 * Cancelling the old service before the number has moved can release it back to the
 * carrier, and that is the one way a business loses the number on its trucks.
 */

/** The statuses in which the old carrier has agreed a date and the number hasn't moved. */
export const PORT_DATED_STATUSES: readonly string[] = [
  "foc-date-confirmed",
  "activation-in-progress",
];

/** Whether the advice below applies. A status added later says nothing until it is listed. */
export function isPortDated(status: string): boolean {
  return PORT_DATED_STATUSES.includes(status);
}

/** Catalogue keys, the one that can lose the number first. */
export const PORT_DATED_ADVICE = [
  "settingsMore.cutoverKeepOld",
  "settingsMore.cutoverTextsTrail",
] as const;
