import SwiftUI

@MainActor
struct LouTab: View {
    let graph: AppGraph
    let companyId: String
    let me: Me

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                ScreenTitle(text: AppStrings.translate(appLocale, "shell.navLou"))
                    .padding(.horizontal, 18)
                LouSectionView(
                    graph: graph,
                    companyId: companyId,
                    role: me.memberships.first { $0.company_id == companyId }?.role
                )
            }
            .padding(.vertical, 18)
        }
        .background(BrandColor.canvas)
    }
}
