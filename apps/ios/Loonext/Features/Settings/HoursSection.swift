import SwiftUI


private let weekendKeys: Set<String> = ["sat", "sun"]

/// One weekday row's editable state.
struct DayForm: Equatable, Sendable {
    let weekday: String
    var enabled: Bool
    var open: String
    var close: String
}

func toFormState(_ hours: [String: DayHours?]) -> [DayForm] {
    weekdayKeys.map { key in
        let window = hours[key] ?? nil
        return DayForm(
            weekday: key,
            enabled: window != nil,
            open: window?.open ?? "08:00",
            close: window?.close ?? "17:00"
        )
    }
}

/// Monday to Friday at the default times: the week offered before any hours are saved.
func usualWeek() -> [DayForm] {
    toFormState([:]).map { day in
        var day = day
        day.enabled = !weekendKeys.contains(day.weekday)
        return day
    }
}

/// Business hours & away reply (#163): the per-weekday open/close grid with
/// enable switches, and the after-hours auto-reply with merge fields and a
/// live preview that matches the wire byte-for-byte.
@MainActor
struct HoursSectionView: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    var body: some View {
        BusinessHoursCard(scope: scope, company: company, onCompanyUpdated: onCompanyUpdated)
        // #402: directly under the weekly schedule it overrides. These dates
        // only mean anything as an exception to it, and an owner looking for
        // "we're shut on Boxing Day" looks where they set their hours.
        ClosedDatesCard(scope: scope, company: company, onCompanyUpdated: onCompanyUpdated)
        AwayReplyCard(scope: scope, company: company, onCompanyUpdated: onCompanyUpdated)
        // #460: under the away reply, whose words tell a customer what to text.
        EmergencyCard(scope: scope, company: company, onCompanyUpdated: onCompanyUpdated)
        OnCallCard(scope: scope)
        ReminderRulesCard(scope: scope)
    }
}

// MARK: - Business hours

private struct BusinessHoursCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @State private var days: [DayForm]
    @State private var saving = false
    @State private var error: String?

    init(scope: SettingsScope, company: CompanyView, onCompanyUpdated: @escaping @MainActor (CompanyView) -> Void) {
        self.scope = scope
        self.company = company
        self.onCompanyUpdated = onCompanyUpdated
        _days = State(
            initialValue: hasBusinessHours(company.business_hours)
                ? toFormState(company.business_hours)
                : usualWeek()
        )
    }

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var canEdit: Bool { SettingsRoleGate.canEditWorkspace(scope.role) }
    private var hoursSet: Bool { hasBusinessHours(company.business_hours) }
    private var dirty: Bool { days != toFormState(company.business_hours) }
    private var allValid: Bool {
        days.allSatisfy { !$0.enabled || isValidDayWindow(open: $0.open, close: $0.close) }
    }

    var body: some View {
        SettingsCard(
            title: t("settings.hoursTitle"), anchor: "business-hours",
            description: t(
                "settings.hoursIntro",
                ["timezone": TimestampFormat.timezoneName(company.timezone, locale: appLocale)]
            )
        ) {
            if !hoursSet {
                Text(
                    canEdit
                        ? t("settings.hoursNotSet") + " " + t("settings.hoursUsualWeek")
                        : t("settings.hoursNotSet")
                )
                .font(.callout)
                .padding(.bottom, 6)
            }
            if hoursSet || canEdit {
                ForEach($days, id: \.weekday) { $day in
                    WeekdayRow(day: $day, enabled: canEdit && !saving)
                }
            }
            if !allValid {
                ReadOnlyLine(t("settings.hoursInvalid"))
            }
            InlineError(error)
            if canEdit {
                if dirty {
                    Button(
                        saving ? t("common.saving") : t("settings.hoursSaveAction")
                    ) { save() }
                        .buttonStyle(.borderedProminent)
                        .tint(BrandColor.olive)
                        .disabled(!allValid || saving)
                        .padding(.top, 10)
                }
            } else {
                Spacer().frame(height: 4)
                ReadOnlyLine(t("settings.hoursReadOnly"))
            }
        }
    }

    private func save() {
        error = nil
        saving = true
        var hours: [String: JSONValue] = [:]
        for day in days where day.enabled {
            hours[day.weekday] = .object(["open": .string(day.open), "close": .string(day.close)])
        }
        let body = JSONValue.object(["business_hours": .object(hours)])
        Task {
            do {
                let updated = try await scope.repo.updateCompany(scope.companyId, patch: body)
                onCompanyUpdated(updated)
                scope.showMessage(t("settings.hoursSaved"))
            } catch {
                self.error = error.userMessage
            }
            saving = false
        }
    }
}

// MARK: - Away reply

/// Whether customers are texted back while the business is closed, and with what.
private struct AwayReplyCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        SettingsCard(title: t("settings.awayTitle"), anchor: "away-reply") {
            CompanySwitchRow(
                scope: scope,
                settingKey: "away_enabled",
                saved: company.away_enabled,
                onByDefault: false,
                label: t("settings.awayEnable"),
                onCompanyUpdated: onCompanyUpdated
            ) { on in
                if on {
                    reach
                    form
                }
            }
            if !SettingsRoleGate.canEditWorkspace(scope.role) {
                Spacer().frame(height: 4)
                ReadOnlyLine(t("settings.awayReadOnly"))
            }
        }
    }

    /// Why the reply may reach nobody yet.
    @ViewBuilder
    private var reach: some View {
        // #721: with no hours set, only a closed date sends the reply.
        if !hasBusinessHours(company.business_hours) {
            ReachNote(text: t("settings.awayNoHours"))
        }
        // A reply to a US number is dropped without a trace until US texting is
        // approved, so the switch has to say so.
        if !usSendApproved(company) {
            ReachNote(
                text: t(
                    usTextingOff(company)
                        ? "settings.awayUsTextingOff"
                        : "settings.awayUsPending"
                )
            )
        }
    }

    private var form: some View {
        AutoMessageForm(
            scope: scope,
            settingKey: "away_message",
            label: t("settings.awayMessageLabel"),
            hint: t("settings.awayHint"),
            saved: company.away_message,
            defaultText: awayDefaultText(company),
            saveLabel: t("settings.awaySaveAction"),
            savedNotice: t("settings.awaySaved"),
            onCompanyUpdated: onCompanyUpdated
        ) { message in
            // {first_name} gets a sample name: the away reply does carry the contact's.
            let preview = applyMergeFields(
                message,
                contactName: sampleFirstName,
                businessName: company.name
            )
            if preview != message {
                PreviewBubble(label: t("settings.awayPreviewLabel"), text: preview)
            }
            // With the emergency alert off, the Emergency card says so.
            if company.emergency_keyword_enabled {
                EmergencyNotice(
                    notice: awayEmergencyNotice(
                        emergencyEnabled: true,
                        awayMessage: message,
                        keywords: company.effectiveEmergencyWords,
                        locale: appLocale
                    )
                )
            }
        }
    }
}

/// The product's own away message, in the language the business works in.
func awayDefaultText(_ company: CompanyView) -> String {
    defaultMessage(
        locale: company.locale,
        key: "settings.awayDefault",
        custom: company.away_message,
        effective: company.away_effective_message
    )
}

/// Where the away message and the emergency alert disagree.
struct EmergencyNotice: View {
    let notice: AwayEmergencyNotice?

    var body: some View {
        if let notice {
            ReachNote(text: notice.text, tone: notice.tone == .warn ? .warn : .neutral)
        }
    }
}

/// One weekday, shared by the workspace's hours and a single line's (#307).
///
/// Extracted rather than copied: a second grid would have drifted from this
/// one the first time either was touched, and the two would have disagreed
/// about what "closed" looks like.
struct WeekdayRow: View {
    @Binding var day: DayForm
    let enabled: Bool

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 10) {
                Toggle(dayName, isOn: $day.enabled)
                    .labelsHidden()
                    .tint(BrandColor.olive)
                    .disabled(!enabled)
                Text(dayName).font(.callout)
                Spacer()
                if !day.enabled {
                    Text(t("settings.hoursClosed"))
                        .font(.callout)
                        .foregroundStyle(.secondary)
                }
            }
            if day.enabled {
                HStack(spacing: 10) {
                    timePicker(t("settings.hoursOpen"), value: $day.open)
                    Text(t("settings.hoursTo"))
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                    timePicker(t("settings.hoursClose"), value: $day.close)
                }
            }
        }
        .padding(.vertical, 4)
    }

    private var dayName: String { weekdayLabel(day.weekday, locale: appLocale) }

    private func timePicker(_ label: String, value: Binding<String>) -> some View {
        DatePicker(
            label,
            selection: Binding(
                get: { wallClockDate(value.wrappedValue) },
                set: { value.wrappedValue = wallClockHhmm($0) }
            ),
            displayedComponents: .hourAndMinute
        )
        .labelsHidden()
        .disabled(!enabled)
        .environment(\.timeZone, .gmt)
        .environment(\.locale, Locale(identifier: appLocale))
    }
}
