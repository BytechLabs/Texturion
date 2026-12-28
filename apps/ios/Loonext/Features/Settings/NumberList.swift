import Foundation

// What Settings > Numbers shows. Ports apps/web/src/components/settings/number-list.ts and
// `isRegistrationUnfinished` in registration-section.tsx.

/// The numbers that get a card: every number that works or is on hold, and a bought one while it is
/// set up. One still on its way from another carrier is its transfer's to show.
func numbersWithCard(_ numbers: [PhoneNumberSummary]) -> [PhoneNumberSummary] {
    numbers.filter { number in
        number.status == NumberStatus.active
            || number.status == NumberStatus.suspended
            || (number.status != NumberStatus.released && (number.source ?? "provisioned") == "provisioned")
    }
}

/// Released numbers the owner can still take back. Only the owner is sent `kept_until`.
func numbersToTakeBack(_ numbers: [PhoneNumberSummary]) -> [PhoneNumberSummary] {
    numbers.filter { $0.status == NumberStatus.released && $0.kept_until != nil }
}

/// Whether a transfer still has something to report. Once the number has moved and can text, its own
/// card says everything. A number on hold or released says it there too, so a finished transfer never
/// reads as good news over it.
func isTransferOpen(_ port: PortRequest, in numbers: [PhoneNumberSummary]) -> Bool {
    if port.status == PortStatus.cancelled || port.status == PortStatus.cancelPending { return false }
    if port.status != PortStatus.ported { return true }
    let textingMoved = port.messaging_port_status == "ported" || port.messaging_port_status == "not_applicable"
    if textingMoved && !port.assignment_blocked { return false }
    return numbers.contains { $0.status == NumberStatus.active && $0.number_e164 == port.phone_e164 }
}

func isLandlineOrderOpen(_ order: TextEnablementOrder) -> Bool {
    order.status != TextEnablementStatus.completed && order.status != TextEnablementStatus.cancelled
}

/// A transfer that only moves again once somebody here does something.
func portNeedsSomebody(_ port: PortRequest) -> Bool {
    port.status == PortStatus.exception || port.status == PortStatus.draft || port.assignment_blocked
}

/// The same for texting being added to a landline.
func landlineNeedsSomebody(_ order: TextEnablementOrder) -> Bool {
    order.status == TextEnablementStatus.failed || needsDocuments(order)
}

/// The number the app's banner names goes first; the rest keep their order.
func bannerNumberFirst<T>(_ items: [T], _ need: NumberNeed?, e164: (T) -> String?) -> [T] {
    guard let number = need?.number else { return items }
    return items.filter { e164($0) == number } + items.filter { e164($0) != number }
}

/// Whether US texting is still being registered. False where nobody asked for it yet.
func isRegistrationUnfinished(
    country: String, usTextingEnabled: Bool, registration: RegistrationDetailPair
) -> Bool {
    if country == "CA" && !usTextingEnabled { return false }
    guard let campaign = registration.campaign else { return true }
    let isApproved = registration.brand?.status != RegistrationStatus.rejected
        && campaign.status == RegistrationStatus.approved
        && campaign.deactivated_at == nil
    return !isApproved
}
