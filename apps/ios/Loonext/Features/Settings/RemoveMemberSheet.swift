import SwiftUI

/// Removes somebody, and asks who takes over when they have open work.
struct RemoveMemberSheet: View {
    let scope: SettingsScope
    let member: Member
    let name: String
    /// Everybody else still on the team.
    let teammates: [Member]
    let onDismiss: @MainActor () -> Void
    let onRemoved: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    @State private var holdings: MemberHoldings?
    @State private var loading = true
    @State private var takesOver: String?
    @State private var removing = false
    @State private var error: String?

    init(
        scope: SettingsScope,
        member: Member,
        name: String,
        teammates: [Member],
        onDismiss: @escaping @MainActor () -> Void,
        onRemoved: @escaping @MainActor () -> Void
    ) {
        self.scope = scope
        self.member = member
        self.name = name
        self.teammates = teammates
        self.onDismiss = onDismiss
        self.onRemoved = onRemoved
        _takesOver = State(initialValue: scope.me.user_id)
    }

    var body: some View {
        ConfirmSheet(
            title: t("settingsMore.removeTitle", ["name": name]),
            message: t("settingsMore.removeBody"),
            confirmLabel: t("settingsMore.remove"),
            destructive: true,
            pending: removing,
            error: error,
            confirmEnabled: !loading,
            onConfirm: { remove() },
            onDismiss: onDismiss
        ) {
            TakesOver(
                holdings: holdings, teammates: teammates, meUserId: scope.me.user_id,
                enabled: !removing, selected: $takesOver
            )
        }
        .task {
            // Not knowing what they hold doesn't stop the removal: the work still goes to `takesOver`.
            holdings = try? await scope.repo.memberHoldings(scope.companyId, memberId: member.id)
            loading = false
        }
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private func remove() {
        removing = true
        error = nil
        Task {
            do {
                try await scope.repo.removeMember(scope.companyId, memberId: member.id, takesOver: takesOver)
                onRemoved()
            } catch let failure {
                error = failure.userMessage
            }
            removing = false
        }
    }
}
