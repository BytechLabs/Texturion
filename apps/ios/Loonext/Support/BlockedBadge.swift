import SwiftUI

/// The one sign for a blocked number, wherever a call or a customer is shown.
struct BlockedBadge: View {
    var body: some View { SignBadge(symbol: "nosign", key: "thread.blockedBadge") }
}

/// The one sign for a customer who doesn't want texts, wherever they are shown.
struct OptedOutBadge: View {
    var body: some View {
        SignBadge(symbol: "bubble.left.and.exclamationmark.bubble.right", key: "thread.optedOut")
    }
}

private struct SignBadge: View {
    let symbol: String
    let key: String

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: symbol).accessibilityHidden(true)
            Text(AppStrings.translate(appLocale, key))
        }
        .font(.golos(11, weight: .semibold))
        .foregroundStyle(BrandColor.muted600)
        .padding(.horizontal, 8)
        .padding(.vertical, 3)
        .background(BrandColor.insetDeep, in: Capsule())
        .fixedSize()
    }
}
