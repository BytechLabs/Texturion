import SwiftUI

/// Ours rather than the server's, which names only what a number waits on.
let paymentFailed = "payment_failed"

/// The one most pressing thing. An unpaid bill stops every text and takes a minute to fix, so it
/// goes first for whoever can pay it; then what a number waits on.
/// Nil while the first registration is unfinished, which has a line of its own.
func whatNeedsYou(_ company: CompanyView?, role: String?) -> NumberNeed? {
    guard let company, company.registration.completion_step == nil else { return nil }
    let isUnpaid = [SubscriptionStatus.pastDue, SubscriptionStatus.unpaid].contains(company.subscription_status)
    return isUnpaid && MemberRole.has(role, Capability.billingManage)
        ? NumberNeed(kind: paymentFailed) : company.needs_you
}

/// The line and the button for something a number waits on, by the server's name for it.
/// Nil for a name this version has no words for, which a newer server may send.
func numberNeedWords(_ need: NumberNeed, locale: String?) -> (message: String, action: String)? {
    let keys: (String, String)? = switch need.kind {
    case "registration_rejected": ("needsYouRegistrationRejected", "needsYouFix")
    case "registration_suspended": ("needsYouRegistrationSuspended", "needsYouSeeMore")
    case "registration_code": ("needsYouRegistrationCode", "needsYouEnterCode")
    case "transfer_rejected": ("needsYouTransferRejected", "needsYouFix")
    case "transfer_documents": ("needsYouTransferDocuments", "needsYouAddDocuments")
    case "transfer_campaign": ("needsYouTextingFailed", "needsYouSeeMore")
    case "texting_failed": ("needsYouTextingFailed", "needsYouSeeMore")
    case paymentFailed: ("needsYouPaymentFailed", "needsYouUpdateCard")
    default: nil
    }
    guard let keys else { return nil }
    return (
        AppStrings.translate(locale, "shell.\(keys.0)", ["number": need.number.map { formatPhone($0) } ?? ""]),
        AppStrings.translate(locale, "shell.\(keys.1)")
    )
}

/// What the workspace waits on, for somebody who can do it.
struct NumberNeedsYouBanner: View {
    let need: NumberNeed
    let onOpen: () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if let words = numberNeedWords(need, locale: appLocale) {
            HStack(spacing: 10) {
                Image(systemName: "exclamationmark.triangle")
                    .font(.scaled(IconSize.standard))
                    .foregroundStyle(BrandColor.overdueAmber)
                    .accessibilityHidden(true)
                BesideOrUnder(spacing: 10, lineSpacing: 8) {
                    Text(words.message)
                        .font(.golos(13))
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Button(words.action, action: onOpen)
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                        .frame(minHeight: 32)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(BrandColor.amberBg)
        }
    }
}
