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

/// When the business is open, the days it is closed, and who is on call (#163).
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
        OnCallCard(scope: scope, company: company)
    }
}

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
        SettingsCard(anchor: "business-hours") {
            VStack(alignment: .leading, spacing: 0) {
                if !hoursSet {
                    Text(
                        canEdit
                            ? t("settings.hoursNotSet") + " " + t("settings.hoursUsualWeek")
                            : t("settings.hoursNotSet")
                    )
                    .font(.golos(15))
                    .padding(.bottom, 6)
                }
                if hoursSet || canEdit {
                    ForEach($days, id: \.weekday) { $day in
                        WeekdayRow(day: $day, enabled: canEdit && !saving)
                    }
                }
                ReadOnlyLine(t(
                    "settings.hoursIntro",
                    ["timezone": TimestampFormat.timezoneName(company.timezone, locale: appLocale)]
                ))
                .padding(.top, 8)
                if !allValid {
                    ReadOnlyLine(t("settings.hoursInvalid"))
                }
                InlineError(error)
                if canEdit {
                    if dirty {
                        Button(
                            saving ? t("common.saving") : t("settings.hoursSaveAction")
                        ) { save() }
                            .buttonStyle(.filled)
                            .disabled(!allValid || saving)
                            .padding(.top, 10)
                    }
                } else {
                    Spacer().frame(height: 4)
                    ReadOnlyLine(t("settings.hoursReadOnly"))
                }
            }
            .padding(.vertical, 10)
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

/// One weekday, shared by the workspace's hours and a single line's (#307).
///
/// Extracted rather than copied: a second grid would have drifted from this
/// one the first time either was touched, and the two would have disagreed
/// about what "closed" looks like.
struct WeekdayRow: View {
    @Binding var day: DayForm
    let enabled: Bool
    /// What a day off is called, which differs for a person and a business.
    var closedKey = "settings.hoursClosed"

    @Environment(\.appLocale) private var appLocale
    @State private var isOpen = false

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 10) {
                Toggle(dayName, isOn: $day.enabled)
                    .labelsHidden()
                    .tint(BrandColor.accentMark)
                    .disabled(!enabled)
                BesideOrUnder(spacing: 10, lineSpacing: 0) {
                    Text(dayName).font(.golos(15)).frame(maxWidth: .infinity, alignment: .leading)
                    if day.enabled {
                        hours
                    } else {
                        Text(t(closedKey))
                            .font(.golos(15))
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .frame(minHeight: 44)
            if day.enabled, isOpen {
                HStack(spacing: 10) {
                    timePicker(t("settings.hoursOpen"), value: $day.open)
                    Text(t("settings.hoursTo"))
                        .font(.golos(13))
                        .foregroundStyle(.secondary)
                    timePicker(t("settings.hoursClose"), value: $day.close)
                }
            }
        }
    }

    /// The hours in one line. Pressing them opens the two times.
    private var hours: some View {
        let range = TimestampFormat.clockRange(
            wallClockDate(day.open), wallClockDate(day.close), locale: appLocale, timeZone: .gmt
        )
        return Button { isOpen.toggle() } label: {
            HStack(spacing: 6) {
                if !isOpen {
                    Text(range)
                        .font(.golos(15))
                        .monospacedDigit()
                }
                Image(systemName: isOpen ? "chevron.up" : "chevron.down")
                    .font(.scaled(IconSize.small, weight: .semibold))
                    .foregroundStyle(BrandColor.muted600)
                    .accessibilityHidden(true)
            }
            .foregroundStyle(BrandColor.ink)
            .frame(minWidth: 44, minHeight: 44, alignment: .trailing)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .accessibilityLabel("\(dayName), \(range)")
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
