import type {
  NeedsYou,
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

/** A transfer that only moves again once somebody here does something. */
export function portNeedsSomebody(port: PortRequest): boolean {
  return port.status === "exception" || port.status === "draft" || port.assignment_blocked;
}

/** The same for texting being added to a landline. */
export function landlineNeedsSomebody(order: TextEnablement): boolean {
  return (
    order.status === "failed" ||
    order.status === "action-required" ||
    (order.status === "pending" && (!order.has_loa || !order.has_bill))
  );
}

/** The number the app's banner names goes first; the rest keep their order. */
export function bannerNumberFirst<T extends { phone_e164: string }>(
  items: readonly T[],
  needs: NeedsYou | null | undefined,
): T[] {
  const rank = (item: T) => (item.phone_e164 === needs?.number ? 0 : 1);
  return items.toSorted((a, b) => rank(a) - rank(b));
}
