import SwiftUI

/// #244: who is holding the phone tonight. Mirrors the web and Android cards.
///
/// - With nobody on call, the card says what that means under the workspace's own
///   after-hours setting.
/// - Three presets instead of start and end times. "Dana has tonight" is the
///   decision, and a form does not get filled in from a van.
/// - What being on call does is said where the person is chosen.
/// - A shift is a row, and pressing it ends it. The question only says which one:
///   ending one fails safe. Shifts that have not started are under "Coming up".
@MainActor
struct OnCallCard: View {
    let scope: SettingsScope
    let company: CompanyView

    @State private var loaded = false
    @State private var loadError: String?
    @State private var shifts: [OnCallShift] = []
    @State private var members: [Member] = []
    @State private var isAdding = false
    @State private var ending: OnCallShift?
    @State private var busy = false
    @State private var endError: String?

    @Environment(\.appLocale) private var appLocale

    private var canEdit: Bool { SettingsRoleGate.canEditWorkspace(scope.role) }
    private var workers: [Member] { members.workers() }
    private var isAlone: Bool { !members.hasTeammates }
    private var hasHours: Bool { hasBusinessHours(company.business_hours) }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        SettingsCard(title: t("settingsMore.onCallTitle"), anchor: "on-call") {
            if loaded {
                rows
            } else if let loadError {
                LoadError(message: loadError, variant: .inline) {
                    self.loadError = nil
                    Task { await reload() }
                }
            } else {
                ReadOnlyLine(t("settingsMore.onCallChecking"))
            }
        }
        .task {
            if let everyone = try? await scope.repo.members(scope.companyId) {
                members = everyone.data
            }
            await reload()
        }
        .sheet(isPresented: $isAdding) {
            PutOnCallSheet(
                scope: scope,
                people: workers,
                rings: t(OnCall.ringsKey(hasHours: hasHours, afterHoursCalls: company.after_hours_calls)),
                onPut: { shift in
                    await reload()
                    scope.showMessage(line(shift))
                },
                onDismiss: { isAdding = false }
            )
        }
        .sheet(item: $ending) { shift in
            ConfirmSheet(
                title: endWords(shift),
                message: line(shift),
                confirmLabel: endWords(shift),
                pending: busy,
                error: endError,
                dismissLabel: t("settingsMore.keepIt"),
                onConfirm: { end(shift) },
                onDismiss: {
                    ending = nil
                    endError = nil
                }
            )
        }
    }

    @ViewBuilder
    private var rows: some View {
        let live = shifts.filter(isLive)
        let later = shifts.filter { !isLive($0) }
        if live.isEmpty {
            ReadOnlyLine(t(OnCall.nobodyKey(
                isAlone: isAlone,
                hasHours: hasHours,
                afterHoursCalls: company.after_hours_calls
            )))
        }
        shiftRows(live)
        if !later.isEmpty {
            Text(t("settingsMore.onCallLater"))
                .font(.golos(13))
                .foregroundStyle(.secondary)
                .accessibilityAddTraits(.isHeader)
                .padding(.top, 12)
            shiftRows(later)
        }
        if !canEdit {
            ReadOnlyLine(t(OnCall.readOnlyKey))
                .padding(.top, 8)
        } else if !isAlone && !workers.isEmpty {
            Button(t("settingsMore.onCallPut")) { isAdding = true }
                .buttonStyle(.secondary)
                .padding(.top, 10)
        }
    }

    private func shiftRows(_ rows: [OnCallShift]) -> some View {
        ForEach(rows) { shift in
            if shift.id != rows.first?.id { RowDivider() }
            if canEdit {
                ItemRow(title: line(shift), onOpen: { ending = shift })
            } else {
                ItemRow(title: line(shift))
            }
        }
    }

    /// A shift that has not started has nothing to end.
    private func endWords(_ shift: OnCallShift) -> String {
        t(isLive(shift) ? "settingsMore.onCallEndShift" : "settingsMore.onCallRemoveShift")
    }

    private func isLive(_ shift: OnCallShift) -> Bool {
        let now = Date().timeIntervalSince1970
        return parseIso(shift.starts_at) <= now && parseIso(shift.ends_at) > now
    }

    private func line(_ shift: OnCallShift) -> String {
        let name = members.first { $0.user_id == shift.user_id }?.display_name
            ?? t("settingsMore.someone")
        if isLive(shift) { return OnCall.line(name, until: shiftTime(shift.ends_at), locale: appLocale) }
        return t(
            "settingsMore.onCallUpcoming",
            ["name": name, "start": shiftTime(shift.starts_at), "end": shiftTime(shift.ends_at)]
        )
    }

    private func reload() async {
        do {
            shifts = try await scope.repo.onCallShifts(scope.companyId).data
            loaded = true
        } catch is CancellationError {
            return
        } catch {
            loadError = error.userMessage
        }
    }

    private func end(_ shift: OnCallShift) {
        busy = true
        endError = nil
        Task {
            do {
                try await scope.repo.endOnCallShift(scope.companyId, id: shift.id)
                ending = nil
                await reload()
            } catch {
                endError = error.userMessage
            }
            busy = false
        }
    }
}

/// Who, and for how long.
@MainActor
private struct PutOnCallSheet: View {
    let scope: SettingsScope
    /// Only those who answer customers: a call rings nobody else.
    let people: [Member]
    /// What being on call does under the workspace's own after-hours setting.
    let rings: String
    let onPut: @MainActor (OnCallShift) async -> Void
    let onDismiss: @MainActor () -> Void

    @State private var chosen: String?
    @State private var opened = Date()
    @State private var chosenPreset: String?
    @State private var busy = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private var person: String { chosen ?? people.first?.user_id ?? "" }
    private var presets: [OnCall.Preset] { OnCall.localisedPresets(appLocale) }
    private var preset: String { chosenPreset ?? presets.first?.key ?? "" }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        SettingSheet(title: t("settingsMore.onCallPut"), message: rings) {
            SelectField(
                options: people.map { SelectOption($0.user_id, title: $0.display_name) },
                selected: person,
                label: t("settingsMore.onCallWho"),
                enabled: !busy,
                fillsWidth: true,
                onSelect: { chosen = $0 }
            )
            ChoiceCards(
                options: presets.map {
                    ChoiceOption($0.key, title: $0.label, detail: OnCall.windowLine(
                        windowFrom($0.key, at: opened), now: opened, locale: appLocale, time: shiftTime
                    ))
                },
                selected: preset,
                enabled: !busy,
                onSelect: { chosenPreset = $0 }
            )
            .padding(.vertical, 12)
            InlineError(error)
            Button { put() } label: {
                Text(t("settingsMore.onCallPutConfirm")).frame(maxWidth: .infinity)
            }
            .buttonStyle(.filled)
            .disabled(busy)
        }
    }

    private func put() {
        busy = true
        error = nil
        Task {
            do {
                let window = windowFrom(preset, at: Date())
                let created = try await scope.repo.createOnCallShift(
                    scope.companyId,
                    body: OnCallShiftBody(
                        user_id: person,
                        starts_at: window.startsAt,
                        ends_at: window.endsAt
                    )
                )
                await onPut(created.data)
                onDismiss()
            } catch {
                self.error = error.userMessage
            }
            busy = false
        }
    }
}

/// `secondsFromGMT(for:)`, NOT the zone's standard offset: that would put every shift out by
/// an hour through the summer.
private func windowFrom(_ preset: String, at now: Date) -> OnCall.Window {
    OnCall.window(preset, now: now, offsetMinutes: TimeZone.current.secondsFromGMT(for: now) / 60)
}

/// Epoch seconds from an ISO instant, or 0 when it will not parse.
private func parseIso(_ value: String) -> TimeInterval {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    if let parsed = formatter.date(from: value) {
        return parsed.timeIntervalSince1970
    }
    formatter.formatOptions = [.withInternetDateTime]
    return formatter.date(from: value)?.timeIntervalSince1970 ?? 0
}

/// "Sat 8 AM": the crew's own clock, because that is when they wake up.
private func shiftTime(_ iso: String) -> String {
    TimestampFormat.label(iso, style: .schedule)
}
