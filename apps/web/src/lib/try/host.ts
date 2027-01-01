/**
 * The website where anybody can press around in a sample business (D340). It is the real app on its
 * own address, so nothing it keeps in the browser meets a signed-in crew's. Unset, it is off.
 */
export const TRY_ORIGIN = process.env.NEXT_PUBLIC_TRY_ORIGIN || undefined;

/** Whether this tab shows the sample business. Never true on the server. */
export function isTrying(): boolean {
  return TRY_ORIGIN !== undefined && typeof window !== "undefined" && window.location.origin === TRY_ORIGIN;
}
