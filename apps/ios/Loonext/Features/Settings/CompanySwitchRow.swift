import SwiftUI

/// A workspace setting that is on or off, saved the moment it is switched.
///
/// `content` is what the switch opens, given where it stands now.
@MainActor
struct CompanySwitchRow<Content: View>: View {
    let scope: SettingsScope
    let settingKey: String
    let saved: Bool
    let onByDefault: Bool
    let label: String
    var supporting: String?
    let onCompanyUpdated: @MainActor (CompanyView) -> Void
    @ViewBuilder let content: (Bool) -> Content

    /// Where the switch was just put, until the server answers.
    @State private var pending: Bool?

    @Environment(\.appLocale) private var appLocale

    private var isOn: Bool { pending ?? saved }

    var body: some View {
        LabeledToggleRow(
            label: label,
            supporting: supporting,
            isOn: isOn,
            enabled: SettingsRoleGate.canEditWorkspace(scope.role) && pending == nil
        ) { change(to: $0) }
        SettingChoiceNote(
            scope: scope,
            settingKey: settingKey,
            current: .bool(saved),
            defaultLabel: settingOnOffLabel(onByDefault, locale: appLocale)
        )
        content(isOn)
    }

    private func change(to next: Bool) {
        pending = next
        Task {
            do {
                let updated = try await scope.repo.updateCompany(
                    scope.companyId,
                    patch: .object([settingKey: .bool(next)])
                )
                onCompanyUpdated(updated)
            } catch {
                scope.showMessage(error.userMessage)
            }
            pending = nil
        }
    }
}
