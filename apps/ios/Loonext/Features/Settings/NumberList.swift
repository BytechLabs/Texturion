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
