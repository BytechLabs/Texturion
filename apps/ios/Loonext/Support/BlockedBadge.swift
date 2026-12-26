import SwiftUI

/// The one sign for a blocked number, wherever a call or a customer is shown.
struct BlockedBadge: View {
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: "nosign").accessibilityHidden(true)
            Text(AppStrings.translate(appLocale, "thread.blockedBadge"))
        }
        .font(.golos(11, weight: .semibold))
        .foregroundStyle(BrandColor.muted600)
        .padding(.horizontal, 8)
        .padding(.vertical, 3)
        .background(BrandColor.insetDeep, in: Capsule())
        .fixedSize()
    }
}
