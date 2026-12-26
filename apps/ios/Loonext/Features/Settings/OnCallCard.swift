import SwiftUI

/// #244 — who is holding the phone tonight.
///
/// Design notes, and the principles behind them:
///
/// - **The empty state is the default, and it states the CONSEQUENCE.** Every
///   existing workspace has no rota, so a blank card would read as a gap
///   somebody forgot to fill. What an owner needs to know is what "nobody on
///   call" costs them — everyone gets woken. *Applying: Loss Aversion — frame
///   the choice around what the crew is currently losing, their nights.*
/// - **Three presets, not a datetime builder.** The real decision is "Dana has
///   tonight". *Applying: Chunking & Smart Defaults.*
/// - **The escalation promise is where somebody is chosen.** Putting one person
///   on call is only a good decision if the owner knows what happens when that
///   person sleeps through it.
/// - **A shift is a row, and pressing it ends it.** The question only says which
///   shift: ending one FAILS SAFE, because with nobody on call the alert goes to
///   everyone.
///
/// Mirrors the web and Android cards; `OnCallCopyTests` keeps the sentences
/// identical.
@MainActor
struct OnCallCard: View {
    let scope: SettingsScope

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
    private var roster: [Member] { members.filter { $0.deactivated_at == nil } }
    private var isAlone: Bool { roster.count == 1 }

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
            PutOnCallSheet(scope: scope, roster: roster, onPut: reload) { isAdding = false }
        }
        .sheet(item: $ending) { shift in
            ConfirmSheet(
                title: t("settingsMore.onCallEndShift"),
                message: line(shift),
                confirmLabel: t("settingsMore.onCallEndShift"),
                pending: busy,
                error: endError,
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
        // Not "no shifts". The sentence says what the state costs.
        if !shifts.contains(where: isLive) {
            ReadOnlyLine(t(isAlone ? "settingsMore.onCallAlone" : OnCall.nobodyKey))
        }
        ForEach(shifts) { shift in
            if shift.id != shifts.first?.id { RowDivider() }
            if canEdit {
                ItemRow(title: line(shift), onOpen: { ending = shift })
            } else {
                ItemRow(title: line(shift))
            }
        }
        if !canEdit {
            ReadOnlyLine(t(OnCall.readOnlyKey))
                .padding(.top, 8)
        } else if roster.count > 1 {
            Button(t("settingsMore.onCallPut")) { isAdding = true }
                .buttonStyle(.secondary)
                .padding(.top, 10)
        }
    }

    private func isLive(_ shift: OnCallShift) -> Bool {
        let now = Date().timeIntervalSince1970
        return parseIso(shift.starts_at) <= now && parseIso(shift.ends_at) > now
    }

    private func line(_ shift: OnCallShift) -> String {
        let name = members.first { $0.user_id == shift.user_id }?.display_name
            ?? t("settingsMore.someone")
        if isLive(shift) { return OnCall.line(name, until: until(shift.ends_at), locale: appLocale) }
        return t(
            "settingsMore.onCallUpcoming",
            ["name": name, "start": until(shift.starts_at), "end": until(shift.ends_at)]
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
    let roster: [Member]
    let onPut: @MainActor () async -> Void
    let onDismiss: @MainActor () -> Void

    @State private var chosen: String?
    @State private var chosenPreset: String?
    @State private var busy = false
    @State private var error: String?

    @Environment(\.appLocale) private var appLocale

    private var person: String { chosen ?? roster.first?.user_id ?? "" }
    private var presets: [OnCall.Preset] { OnCall.localisedPresets(appLocale) }
    private var preset: String { chosenPreset ?? presets.first?.key ?? "" }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    var body: some View {
        SettingSheet(title: t("settingsMore.onCallPut"), message: t(OnCall.escalationKey)) {
            SelectField(
                options: roster.map { SelectOption($0.user_id, title: $0.display_name) },
                selected: person,
                label: t("settingsMore.onCallWho"),
                enabled: !busy,
                fillsWidth: true,
                onSelect: { chosen = $0 }
            )
            ChoiceCards(
                options: presets.map { ChoiceOption($0.key, title: $0.label, detail: $0.detail) },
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
                // `secondsFromGMT(for:)`, NOT the zone's standard offset: that
                // would put every shift out by an hour through the summer — a
                // "6pm" window starting at 5pm, silently, half the year.
                let at = Date()
                let offset = TimeZone.current.secondsFromGMT(for: at) / 60
                let window = OnCall.window(preset, now: at, offsetMinutes: offset)
                _ = try await scope.repo.createOnCallShift(
                    scope.companyId,
                    body: OnCallShiftBody(
                        user_id: person,
                        starts_at: window.startsAt,
                        ends_at: window.endsAt
                    )
                )
                await onPut()
                let name = roster.first { $0.user_id == person }?.display_name
                scope.showMessage(
                    t("settingsMore.onCallNowOn", ["name": name ?? t("settingsMore.someone")])
                )
                onDismiss()
            } catch {
                self.error = error.userMessage
            }
            busy = false
        }
    }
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

/// "Sat 8:00 AM" — the crew's own clock, because that is when they wake up.
private func until(_ iso: String) -> String {
    TimestampFormat.label(iso, style: .long)
}
