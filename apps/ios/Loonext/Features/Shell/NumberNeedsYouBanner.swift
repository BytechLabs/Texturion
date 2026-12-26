import SwiftUI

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
    default: nil
    }
    guard let keys else { return nil }
    return (
        AppStrings.translate(locale, "shell.\(keys.0)", ["number": need.number.map { formatPhone($0) } ?? ""]),
        AppStrings.translate(locale, "shell.\(keys.1)")
    )
}

/// What the workspace's texting waits on. The server sends it only to somebody who can do it.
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
                Text(words.message)
                    .font(.golos(13))
                    .frame(maxWidth: .infinity, alignment: .leading)
                Button(words.action, action: onOpen)
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .frame(minHeight: 32)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(BrandColor.amberBg)
        }
    }
}
