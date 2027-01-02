import SwiftUI

/// A workspace setting that is on or off, saved the moment it is switched.
@MainActor
private struct CompanySwitch<Shown: View>: View {
    let scope: SettingsScope
    let settingKey: String
    let saved: Bool
    let onCompanyUpdated: @MainActor (CompanyView) -> Void
    @ViewBuilder let shown: (CardSwitch) -> Shown

    /// Where the switch was just put, until the server answers.
    @State private var pending: Bool?

    var body: some View {
        shown(
            CardSwitch(
                isOn: pending ?? saved,
                enabled: SettingsRoleGate.canEditWorkspace(scope.role) && pending == nil,
                onChange: change
            )
        )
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

/// A card about one workspace setting that is on or off.
///
/// `content` is what the switch opens, given where it stands now.
@MainActor
struct CompanySwitchCard<Content: View>: View {
    let anchor: String
    let scope: SettingsScope
    let settingKey: String
    let saved: Bool
    let onByDefault: Bool
    let label: String
    var supporting: String?
    /// What goes out while it is on, on the card's one line until it is opened.
    var summary: String?
    /// What needs somebody, given where the switch stands now.
    var notice: ((Bool) -> AnyView)?
    let onCompanyUpdated: @MainActor (CompanyView) -> Void
    @ViewBuilder let content: (Bool) -> Content

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        CompanySwitch(
            scope: scope, settingKey: settingKey, saved: saved, onCompanyUpdated: onCompanyUpdated
        ) { toggle in
            SettingsCard(
                title: label, anchor: anchor, description: supporting, toggle: toggle,
                summary: toggle.isOn ? summary : nil, notice: notice?(toggle.isOn)
            ) {
                SettingChoiceNote(
                    scope: scope,
                    settingKey: settingKey,
                    current: .bool(saved),
                    defaultLabel: settingOnOffLabel(onByDefault, locale: appLocale)
                )
                content(toggle.isOn)
            }
        }
    }
}

/// One such setting in a card that holds several.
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

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        CompanySwitch(
            scope: scope, settingKey: settingKey, saved: saved, onCompanyUpdated: onCompanyUpdated
        ) { toggle in
            LabeledToggleRow(
                label: label,
                supporting: supporting,
                isOn: toggle.isOn,
                enabled: toggle.enabled,
                onChange: toggle.onChange
            )
            SettingChoiceNote(
                scope: scope,
                settingKey: settingKey,
                current: .bool(saved),
                defaultLabel: settingOnOffLabel(onByDefault, locale: appLocale)
            )
            content(toggle.isOn)
        }
    }
}
