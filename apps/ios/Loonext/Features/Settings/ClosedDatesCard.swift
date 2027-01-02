import SwiftUI

private let noteMaxLength = 200

/// #402 — the dates the weekly schedule cannot know about.
///
/// Christmas Day falls on a Thursday. The schedule says Thursday 08:00–17:00,
/// so the product believed the shop was open and a homeowner with a burst pipe
/// got silence. An auto-reply matters MORE on a holiday than on an ordinary
/// evening: at 9pm on a Tuesday the customer knows why nobody replied, but on
/// Christmas Day silence is ambiguous, and they resolve that by calling
/// somebody else.
///
/// Sits directly under the weekly hours it overrides — these dates only mean
/// anything as an exception to that schedule, and an owner looking for "we're
/// shut on Boxing Day" looks where they set their hours.
///
/// Same copy as web and Android, deliberately: a rule worded three ways is
/// three rules.
@MainActor
struct ClosedDatesCard: View {
    let scope: SettingsScope
    let company: CompanyView
    let onCompanyUpdated: @MainActor (CompanyView) -> Void

    @Environment(\.appLocale) private var appLocale

    @State private var saving = false
    @State private var error: String?
    @State private var adding = false

    private var canEdit: Bool { SettingsRoleGate.canEditWorkspace(scope.role) }
    private var saved: [HoursException] { company.business_hours_exceptions }

    /// "2026-12-25", where the business is.
    private var today: String {
        var calendar = Calendar.current
        calendar.timeZone = TimeZone(identifier: company.timezone) ?? .current
        return TaskRepeatDraft.dayString(Date(), calendar: calendar)
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        let today = self.today
        let upcoming = upcomingClosures(saved, today: today)
        SettingsCard(
            title: t("settings.closedDatesTitle"), anchor: "closed-dates",
            description: t("settings.closedDatesIntro")
        ) {
            ForEach(Array(upcoming.enumerated()), id: \.offset) { pair in
                row(pair.element, today: today)
            }

            if adding {
                ClosureForm(
                    today: today,
                    saving: saving,
                    onSave: { entry in
                        commit(saved + [entry], message: t("settings.closedDatesAdded")) {
                            adding = false
                        }
                    },
                    onCancel: {
                        error = nil
                        adding = false
                    }
                )
            } else if canEdit {
                Button(t("settings.closedDatesAdd")) { adding = true }
                    .buttonStyle(.secondary)
                    .disabled(saving)
            } else if upcoming.isEmpty {
                ReadOnlyLine(t("settings.closedDatesEmpty"))
            }

            InlineError(error)
        }
    }

    private func row(_ entry: HoursException, today: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(closureLabel(entry, today: today, locale: appLocale))
                    .font(.golos(15))
                if let note = entry.note, !note.isBlank {
                    Text(note)
                        .font(.golos(13))
                        .foregroundStyle(.secondary)
                }
            }
            Spacer()
            if canEdit {
                Button(t("settings.closedDatesRemove")) { remove(entry) }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .disabled(saving)
            }
        }
        .padding(.vertical, 4)
    }

    private func remove(_ entry: HoursException) {
        var next = saved
        guard let index = next.firstIndex(of: entry) else { return }
        next.remove(at: index)
        commit(next, message: t("settings.closedDatesRemoved")) {}
    }

    private func commit(
        _ next: [HoursException],
        message: String,
        onDone: @escaping @MainActor () -> Void
    ) {
        error = nil
        saving = true
        let payload = JSONValue.array(
            next.map { entry in
                var fields: [String: JSONValue] = [
                    "from": .string(entry.from),
                    "to": .string(entry.to),
                    // Closed all day. The weekly schedule already handles the
                    // shape of a short day.
                    "hours": .null,
                ]
                if let note = entry.note, !note.isBlank {
                    fields["note"] = .string(note)
                }
                return .object(fields)
            }
        )
        let body = JSONValue.object(["business_hours_exceptions": payload])
        Task {
            do {
                let updated = try await scope.repo.updateCompany(scope.companyId, patch: body)
                onCompanyUpdated(updated)
                scope.showMessage(message)
                onDone()
            } catch {
                self.error = error.userMessage
            }
            saving = false
        }
    }
}

/// One closure. It starts as today only, and the last day follows the first.
@MainActor
private struct ClosureForm: View {
    let saving: Bool
    let onSave: @MainActor (HoursException) -> Void
    let onCancel: @MainActor () -> Void
    private let earliest: Date

    @State private var first: Date
    @State private var last: Date
    @State private var note = ""

    @Environment(\.appLocale) private var appLocale

    init(
        today: String,
        saving: Bool,
        onSave: @escaping @MainActor (HoursException) -> Void,
        onCancel: @escaping @MainActor () -> Void
    ) {
        self.saving = saving
        self.onSave = onSave
        self.onCancel = onCancel
        let day = TaskRepeatDraft.parseDay(today) ?? Date()
        earliest = day
        _first = State(initialValue: day)
        _last = State(initialValue: day)
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            DatePicker(
                t("settings.closedDatesFirstDay"),
                selection: $first,
                in: earliest...,
                displayedComponents: .date
            )
            DatePicker(
                t("settings.closedDatesLastDay"),
                selection: $last,
                in: first...,
                displayedComponents: .date
            )
            Text(t("settings.closedDatesNoteLabel"))
                .font(.golos(15))
            TextField(t("settings.closedDatesNotePlaceholder"), text: $note)
                .textFieldStyle(.roundedBorder)
                .accessibilityLabel(t("settings.closedDatesNoteLabel"))
                .onChange(of: note) { _, value in
                    if value.count > noteMaxLength { note = String(value.prefix(noteMaxLength)) }
                }
            Text(t("settings.closedDatesNoteHint"))
                .font(.golos(12))
                .foregroundStyle(.secondary)
            WrappingRows(spacing: 12) {
                Button(
                    saving ? t("common.saving") : t("settings.closedDatesAdd")
                ) { save() }
                    .buttonStyle(.filled)
                Button(t("common.cancel")) { onCancel() }
                    .buttonStyle(.secondary)
            }
        }
        .disabled(saving)
        .padding(.top, 8)
        .onChange(of: first) { old, new in
            last = lastDayAfter(new, from: old, last: last)
        }
    }

    private func save() {
        let trimmed = note.trimmingCharacters(in: .whitespaces)
        onSave(
            HoursException(
                from: TaskRepeatDraft.dayString(first),
                to: TaskRepeatDraft.dayString(last),
                note: trimmed.isEmpty ? nil : trimmed
            )
        )
    }
}

/// What to list, soonest first. A closure that is over stays saved for the
/// record, and off the list.
func upcomingClosures(_ saved: [HoursException], today: String) -> [HoursException] {
    saved.filter { $0.to >= today }.sorted { $0.from < $1.from }
}

/// The last day once the first one moves: a one-day closure stays one day.
func lastDayAfter(_ newFirst: Date, from first: Date, last: Date) -> Date {
    last == first || last < newFirst ? newFirst : last
}

/// "Fri Dec 25", or "Fri Dec 25 to Mon Dec 28". The year shows only when it is not this one.
func closureLabel(_ entry: HoursException, today: String, locale: String?) -> String {
    func day(_ value: String) -> String {
        guard let date = TaskRepeatDraft.parseDay(value) else { return value }
        return TimestampFormat.weekdayDate(
            date, includeYear: value.prefix(4) != today.prefix(4), locale: locale
        )
    }
    if entry.from == entry.to { return day(entry.from) }
    return AppStrings.translate(
        locale,
        "settings.closedDatesRange",
        ["from": day(entry.from), "to": day(entry.to)]
    )
}
