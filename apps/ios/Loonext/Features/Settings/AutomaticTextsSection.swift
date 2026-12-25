import SwiftUI

/// The cards behind "More options", which open it when a search asks for one.
private let moreAnchors: Set<String> = ["auto-text-reply", "auto-text-wait"]

/// Every text the product sends by itself, one card for each (#689).
///
/// Numbers are picked from a short list, never typed, and the list says which
/// one is the default. Each control saves on its own, and a refused change
/// keeps the saved value.
@MainActor
struct AutomaticTextsSectionView: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void
    let onOpenHours: @MainActor () -> Void

    /// Starts folded away, unless a value in there has been changed.
    @State private var isMoreOpen: Bool

    @Environment(\.appLocale) private var appLocale
    @Environment(\.settingsAnchor) private var settingsAnchor

    init(
        scope: SettingsScope,
        company: CompanyView,
        onCompanyUpdated: @escaping @MainActor (CompanyView) -> Void,
        onOpenHours: @escaping @MainActor () -> Void
    ) {
        self.scope = scope
        self.company = company
        self.onCompanyUpdated = onCompanyUpdated
        self.onOpenHours = onOpenHours
        _isMoreOpen = State(initialValue: AutomaticTexts.isAnyHoldingSettingChanged(company))
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        // A text to a US number is dropped without a trace until US texting is
        // approved, so the page has to say so.
        if !usSendApproved(company) {
            ReachNote(
                text: t(
                    usTextingOff(company) ? "domain.autoTextsUsOff" : "domain.autoTextsUsPending"
                )
            )
            .padding(.horizontal, 16)
        }
        MissedCallTextCard(scope: scope, company: company, onCompanyUpdated: onCompanyUpdated)
        AwayReplyCard(
            scope: scope, company: company,
            onCompanyUpdated: onCompanyUpdated, onOpenHours: onOpenHours
        )
        // #460: under the away reply, whose words tell a customer what to text.
        EmergencyCard(scope: scope, company: company, onCompanyUpdated: onCompanyUpdated)
        ReminderRulesCard(scope: scope)
        ratingCard
        moreOptions
        VStack(alignment: .leading, spacing: 6) {
            if !SettingsRoleGate.canEditWorkspace(scope.role) {
                ReadOnlyLine(t("domain.autoTextsReadOnly"))
            }
            ReadOnlyLine(t("domain.autoTextsFixedRules"))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 20)
        .padding(.vertical, 10)
    }

    /// The question a customer gets once their task is done.
    private var ratingCard: some View {
        SettingsCard(title: t("domain.autoTextsRatingTitle"), anchor: "auto-text-rating") {
            VStack(alignment: .leading, spacing: 10) {
                switchRow(.ratingEnabled)
                if company.rating_ask_enabled {
                    PreviewBubble(
                        label: t("domain.autoTextsRatingPreview"),
                        text: applyMergeFields(
                            AppStrings.translate(company.locale, "settings.ratingAskDefault"),
                            contactName: nil,
                            businessName: company.name
                        )
                    )
                    pickerRows(AutoTextNumber.rating)
                }
            }
        }
    }

    /// When a text waits for somebody, and for how long.
    @ViewBuilder
    private var moreOptions: some View {
        Button { isMoreOpen.toggle() } label: {
            HStack(spacing: 6) {
                Text(t("domain.autoTextsMore"))
                Image(systemName: "chevron.down")
                    .font(.scaled(IconSize.small))
                    .rotationEffect(.degrees(isMoreOpen ? 180 : 0))
                    .accessibilityHidden(true)
            }
        }
        .buttonStyle(.secondary)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
        .onAppear {
            if let settingsAnchor, moreAnchors.contains(settingsAnchor) { isMoreOpen = true }
        }

        if isMoreOpen {
            SettingsCard(
                title: t("domain.autoTextsHoldTitle"), anchor: "auto-text-reply",
                description: t("domain.autoTextsHoldIntro")
            ) {
                VStack(alignment: .leading, spacing: 10) {
                    ForEach(AutoTextFlag.onReply, id: \.self) { switchRow($0) }
                }
            }
            SettingsCard(title: t("domain.autoTextsWaitTitle"), anchor: "auto-text-wait") {
                VStack(alignment: .leading, spacing: 10) {
                    pickerRows(AutoTextNumber.waits)
                    switchRow(.holdUnverifiedCalendar)
                }
            }
        }
    }

    private func switchRow(_ flag: AutoTextFlag) -> some View {
        AutoTextSwitchRow(
            flag: flag, scope: scope, company: company, onCompanyUpdated: onCompanyUpdated
        )
    }

    private func pickerRows(_ numbers: [AutoTextNumber]) -> some View {
        ForEach(numbers, id: \.self) { number in
            AutoTextPickerRow(
                number: number, scope: scope, company: company, onCompanyUpdated: onCompanyUpdated
            )
        }
    }
}

/// One on/off setting, saved the moment it is switched.
@MainActor
private struct AutoTextSwitchRow: View {
    let flag: AutoTextFlag
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @State private var saving = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private var canEdit: Bool { SettingsRoleGate.canEditWorkspace(scope.role) }

    var body: some View {
        LabeledToggleRow(
            label: AppStrings.translate(appLocale, flag.titleKey),
            supporting: flag.noteKey.map { AppStrings.translate(appLocale, $0) },
            isOn: flag.value(in: company),
            enabled: canEdit && !saving
        ) { save($0) }
        .frame(minHeight: 44)

        InlineError(error)
    }

    private func save(_ isOn: Bool) {
        error = nil
        saving = true
        let body = AutomaticTexts.patch(flag, isOn: isOn)
        Task {
            do {
                let updated = try await scope.repo.updateCompany(scope.companyId, patch: body)
                onCompanyUpdated(updated)
            } catch {
                self.error = error.userMessage
            }
            saving = false
        }
    }
}

/// One integer setting, picked from a fixed list that says which choice is the default.
@MainActor
private struct AutoTextPickerRow: View {
    let number: AutoTextNumber
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @State private var saving = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private var canEdit: Bool { SettingsRoleGate.canEditWorkspace(scope.role) }

    var body: some View {
        let current = number.value(in: company)
        let title = AppStrings.translate(appLocale, number.titleKey)

        VStack(alignment: .leading, spacing: 2) {
            Text(title)
                .font(.golos(13.5, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
            SelectField(
                options: AutomaticTexts.choices(number, current: current).map { value in
                    SelectOption(
                        value,
                        title: AutomaticTexts.label(number, value: value, locale: appLocale)
                    )
                },
                selected: current,
                label: title,
                enabled: canEdit && !saving,
                onSelect: { save($0) }
            )
            InlineError(error)
        }
    }

    private func save(_ value: Int) {
        error = nil
        saving = true
        let body = AutomaticTexts.patch(number, value: value)
        Task {
            do {
                let updated = try await scope.repo.updateCompany(scope.companyId, patch: body)
                onCompanyUpdated(updated)
            } catch {
                self.error = error.userMessage
            }
            saving = false
        }
    }
}
