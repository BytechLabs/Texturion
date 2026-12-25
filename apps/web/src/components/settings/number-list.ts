import type {
  PhoneNumberSummary,
  PortRequest,
  TextEnablement,
} from "@/lib/api/types";

/**
 * The numbers that get a card: every number that works or is on hold, and a
 * bought one while it is set up. One still on its way from another carrier is
 * its transfer's to show, and a released one is gone.
 */
export function numbersWithCard(
  numbers: readonly PhoneNumberSummary[],
): PhoneNumberSummary[] {
  return numbers.filter(
    ({ status, source }) =>
      status === "active" ||
      status === "suspended" ||
      (status !== "released" && (source ?? "provisioned") === "provisioned"),
  );
}

/**
 * Whether a transfer still has something to report. Once the number has moved
 * and can text, its own card says everything. A number on hold or released
 * says it there too, so a finished transfer never reads as good news over it.
 */
export function isTransferOpen(
  port: PortRequest,
  numbers: readonly PhoneNumberSummary[],
): boolean {
  if (port.status === "cancelled" || port.status === "cancel-pending") {
    return false;
  }
  if (port.status !== "ported") return true;
  const canText =
    (port.messaging_port_status === "ported" ||
      port.messaging_port_status === "not_applicable") &&
    !port.assignment_blocked;
  return (
    !canText &&
    numbers.some(
      (number) =>
        number.status === "active" && number.number_e164 === port.phone_e164,
    )
  );
}

export function isLandlineOrderOpen({ status }: TextEnablement): boolean {
  return status !== "completed" && status !== "cancelled";
}
