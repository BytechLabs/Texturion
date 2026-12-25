/**
 * The numbers US carriers would not attach to the workspace's registration, read off the campaign
 * row. Usually the old texting provider still holds the number, and only the customer can ask for it.
 */
export function numberAssignmentBlocked(data: unknown): string[] {
  if (data === null || typeof data !== "object") return [];
  const ledger = (data as { numberAssignments?: unknown }).numberAssignments;
  if (ledger === null || typeof ledger !== "object" || Array.isArray(ledger)) return [];
  return Object.entries(ledger).filter(([, state]) => state === "failed").map(([number]) => number);
}
