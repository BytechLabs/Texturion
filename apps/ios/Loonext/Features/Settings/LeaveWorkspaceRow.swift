import SwiftUI

/// Leaving a workspace yourself. It isn't red: nothing is deleted, and what the
/// person sent keeps their name.
struct LeaveWorkspaceRow: View {
    let scope: SettingsScope
    let workspaceName: String
    let onLeft: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    @State private var confirming = false
    @State private var leaving = false
    @State private var error: String?

    var body: some View {
        SettingsRowAnchor(anchor: "leave-workspace") {
            ItemRow(
                title: t(leaving ? "settings.leavePending" : "account.leaveWorkspace"),
                onOpen: { confirming = true }
            )
            .disabled(leaving)
            ErrorLine(error: error)
        }
        .confirmDialog(
            AppStrings.translate(
                appLocale, "settings.leaveConfirmTitle", ["workspace": workspaceName]
            ),
            isPresented: $confirming,
            message: t("settings.leaveConfirmBody"),
            confirmLabel: t("account.leaveWorkspace"),
            cancelLabel: t("settings.leaveStay"),
            tone: .standard,
            confirmDisabled: leaving
        ) {
            leave()
        }
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private func leave() {
        error = nil
        leaving = true
        Task {
            do {
                try await scope.repo.leaveWorkspace(scope.companyId)
                onLeft()
            } catch {
                self.error = error.userMessage(appLocale)
            }
            leaving = false
        }
    }
}
