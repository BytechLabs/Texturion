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
        // #460: directly beneath the away message, which is the sentence that
        // TELLS a customer the word. An owner changing the word has to see the
        // offer in the same scroll.
        EmergencyCard(scope: scope, company: company, onCompanyUpdated: onCompanyUpdated)
        // #237: last, and on this screen rather than a section of its own.
        // Every card above answers "what do we send automatically, and in whose
        // words" — the away reply, the closed dates, the emergency reply. A
        // reminder is the same question with a different trigger, and the
        // settings list is already long enough that a two-rule form does not
        // earn another row.
        ReminderRulesCard(scope: scope)
        // #244: with the reminder card and everything above it — every card on
        // this screen answers "what happens outside working hours". The away
        // reply is what the CUSTOMER gets; this is who on the crew is woken.
        OnCallCard(scope: scope)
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
                ["timezone": company.timezone.replacingOccurrences(of: "_", with: " ")]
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

private struct AwayReplyCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @State private var enabled: Bool
    @State private var message: String
    @State private var emergency: Bool
    @State private var saving = false
    @State private var error: String?

    init(scope: SettingsScope, company: CompanyView, onCompanyUpdated: @escaping @MainActor (CompanyView) -> Void) {
        self.scope = scope
        self.company = company
        self.onCompanyUpdated = onCompanyUpdated
        _enabled = State(initialValue: company.away_enabled)
        _message = State(initialValue: company.away_message ?? Self.defaultText(company))
        _emergency = State(initialValue: company.emergency_keyword_enabled)
    }

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var canEdit: Bool { SettingsRoleGate.canEditWorkspace(scope.role) }

    private static func defaultText(_ company: CompanyView) -> String {
        defaultMessage(
            locale: company.locale,
            key: "settings.awayDefault",
            custom: company.away_message,
            effective: company.away_effective_message
        )
    }

    private var defaultText: String { Self.defaultText(company) }
    private var custom: String? { customMessage(message, defaultText: defaultText) }
    private var dirty: Bool {
        enabled != company.away_enabled
            || custom != customMessage(company.away_message ?? "", defaultText: defaultText)
            || emergency != company.emergency_keyword_enabled
    }

    /// The preview and the #414 emergency check both read this, so the screen
    /// never approves of a message that isn't the one sending.
    private var effectiveMessage: String { custom ?? defaultText }

    /// The preview reuses the wire's drop-empty semantics: {first_name} resolves
    /// to a sample name here because the away reply DOES carry the contact.
    private var preview: String {
        applyMergeFields(
            effectiveMessage,
            contactName: sampleFirstName,
            businessName: company.name
        )
    }

    private var emergencyNotice: AwayEmergencyNotice? {
        // #460: THIS workspace's words, resolved by the server. Warning against
        // the product list when the owner watches for their own would be the
        // product arguing with a setting it offers.
        awayEmergencyNotice(
            emergencyEnabled: emergency,
            awayMessage: effectiveMessage,
            keywords: company.effectiveEmergencyWords,
            locale: appLocale
        )
    }

    var body: some View {
        SettingsCard(
            title: t("settings.awayTitle"), anchor: "away-reply",
            description: t("settings.awayIntro")
        ) {
            LabeledToggleRow(
                label: t("settings.awayEnable"),
                supporting: t("settings.awayEnableHelp"),
                isOn: enabled,
                enabled: canEdit && !saving
            ) { enabled = $0 }
            SettingChoiceNote(
                scope: scope,
                settingKey: "away_enabled",
                current: .bool(company.away_enabled),
                defaultLabel: settingOnOffLabel(false, locale: appLocale)
            )
            // The send gates refuse a US destination until the campaign is
            // approved, and the away reply is best-effort: a refusal is
            // swallowed so it never breaks inbound ingest. A switch reading ON
            // while every US customer gets silence is the first week of every
            // US workspace.
            // #721: the reply fires outside the hours; with none set, only a
            // closed date sends it.
            if enabled, !hasBusinessHours(company.business_hours) {
                ReachNote(text: t("settings.awayNoHours"))
            }
            if enabled, !usSendApproved(company) {
                ReachNote(
                    text: t(
                        usTextingOff(company)
                            ? "settings.awayUsTextingOff"
                            : "settings.awayUsPending"
                    )
                )
            }
            if canEdit {
                AutoMessageField(
                    label: t("settings.awayTitle"),
                    text: $message,
                    defaultText: defaultText,
                    maxLength: 1000,
                    enabled: !saving,
                    hint: t("settings.awayHint")
                )
            }
            if !canEdit || preview != message.trimmingCharacters(in: .whitespacesAndNewlines) {
                PreviewBubble(label: t("settings.awayPreviewLabel"), text: preview)
            }
            // #414: the switch sits with the message that makes the offer, not
            // on a separate notifications screen. They are one decision — a
            // message inviting URGENT with the mechanism off is the exact
            // defect this issue is about, and an owner can only see it if the
            // two are on screen together.
            LabeledToggleRow(
                label: t("settings.awayEmergencySwitch"),
                // #460: names the words THIS workspace watches for. Hardcoding
                // the product's four was fine until an owner could change them,
                // at which point a switch naming words nothing matches is the
                // #414 defect in a different place.
                supporting: t(
                    "settings.awayEmergencySwitchHelp",
                    [
                        "words": emergencyWordList(
                            company.effectiveEmergencyWords, locale: appLocale
                        )
                    ]
                ),
                isOn: emergency,
                enabled: canEdit && !saving
            ) { emergency = $0 }
            SettingChoiceNote(
                scope: scope,
                settingKey: "emergency_keyword_enabled",
                current: .bool(company.emergency_keyword_enabled),
                defaultLabel: settingOnOffLabel(true, locale: appLocale)
            )
            // #453: which sentence appears is decided in SettingsLogic,
            // mirroring shared, so this screen, web and Android cannot drift
            // into three wordings of the same warning. Only the tone-to-colour
            // mapping is ours.
            if let notice = emergencyNotice {
                ReachNote(
                    text: notice.text,
                    tone: notice.tone == .warn ? .warn : .neutral
                )
            }
            InlineError(error)
            if canEdit {
                if dirty {
                    Button(
                        saving ? t("common.saving") : t("settings.awaySaveAction")
                    ) { save() }
                        .buttonStyle(.borderedProminent)
                        .tint(BrandColor.olive)
                        .disabled(saving)
                        .padding(.top, 10)
                }
            } else {
                Spacer().frame(height: 4)
                ReadOnlyLine(t("settings.awayReadOnly"))
            }
        }
    }

    private func save() {
        error = nil
        saving = true
        let body = JSONValue.object([
            "away_enabled": .bool(enabled),
            "away_message": custom.map(JSONValue.string) ?? .null,
            "emergency_keyword_enabled": .bool(emergency),
        ])
        Task {
            do {
                let updated = try await scope.repo.updateCompany(scope.companyId, patch: body)
                onCompanyUpdated(updated)
                scope.showMessage(t("settings.awaySaved"))
            } catch {
                self.error = error.userMessage
            }
            saving = false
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
