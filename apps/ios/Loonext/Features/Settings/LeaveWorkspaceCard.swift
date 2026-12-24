import SwiftUI

/// #406 — leaving a workspace yourself.
///
/// Every membership action was something done TO a member and never BY one, so
/// a tech who quit on Friday still had the customer list on Monday: the app
/// kept working until the owner remembered to open settings. The person with
/// the strongest reason to sever the connection was the only one who could not.
///
/// The phone is where this actually happens — the person leaving is a field
/// tech, not somebody at a desk.
///
/// Deliberately not dressed as destruction: nothing is deleted, everything they
/// sent stays attributed to them, and the workspace carries on. It still
/// confirms, because one tap in a truck should not end somebody's access.
struct LeaveWorkspaceCard: View {
    let scope: SettingsScope
    let workspaceName: String
    let onLeft: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    @State private var confirming = false
    @State private var leaving = false
    @State private var error: String?

    var body: some View {
        SettingsCard(
            title: t("settings.leaveTitle"), anchor: "leave-workspace",
            description: AppStrings.translate(
                appLocale, "settings.leaveIntro", ["workspace": workspaceName]
            )
        ) {
            Button(t("settings.leaveAction")) { confirming = true }
                .buttonStyle(.secondary)
                .disabled(leaving)
            InlineError(error)
        }
        .confirmDialog(
            AppStrings.translate(
                appLocale, "settings.leaveConfirmTitle", ["workspace": workspaceName]
            ),
            isPresented: $confirming,
            message: t("settings.leaveConfirmBody"),
            confirmLabel: leaving ? t("settings.leavePending") : t("settings.leaveAction"),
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
                self.error = error.userMessage
            }
            leaving = false
        }
    }
}
