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
/// - **The escalation promise is on the card.** Putting one person on call is
///   only a good decision if the owner knows what happens when that person
///   sleeps through it.
/// - **Ending a shift takes one tap and no confirmation.** It is instantly
///   reversible and it FAILS SAFE — with nobody on call everyone is woken,
///   which is the pre-#244 behaviour. *Applying: Ethical Friction, on the
///   irreversible edge only, and this edge is the opposite of that.*
///
/// Mirrors the web and Android cards; `OnCallCopyTests` keeps the sentences
/// identical.
@MainActor
struct OnCallCard: View {
    let scope: SettingsScope

    @State private var loaded = false
    @State private var loadError: String?
    @State private var shifts: [OnCallShift] = []
    @State private var roster: [Member] = []
    @State private var chosen: String?
    @State private var busy = false

    @Environment(\.appLocale) private var appLocale

    private var canEdit: Bool { SettingsRoleGate.canEditWorkspace(scope.role) }

    private var live: OnCallShift? {
        let now = Date().timeIntervalSince1970
        return shifts.first {
            parseIso($0.starts_at) <= now && parseIso($0.ends_at) > now
        }
    }

    private var upcoming: [OnCallShift] {
        shifts.filter { $0.id != live?.id }
    }

    private var isAlone: Bool { roster.count == 1 }

    var body: some View {
        SettingsCard(
            title: AppStrings.translate(appLocale, "settingsMore.onCallTitle"), anchor: "on-call",
            description: isAlone ? nil : AppStrings.translate(appLocale, OnCall.escalationKey)
        ) {
            if !loaded, let loadError {
                LoadError(message: loadError, variant: .inline) {
                    self.loadError = nil
                    Task { await reload() }
                }
            } else if !loaded {
                Text(AppStrings.translate(appLocale, "settingsMore.onCallChecking"))
                    .font(.golos(13))
                    .foregroundStyle(.secondary)
            } else if let live {
                HStack {
                    Text(OnCall.line(
                        name(of: live.user_id),
                        until: until(live.ends_at),
                        locale: appLocale
                    ))
                        .font(.golos(14))
                    Spacer(minLength: 8)
                    if canEdit {
                        Button(
                            AppStrings.translate(appLocale, "settingsMore.onCallEndShift")
                        ) { end(live.id) }
                            .buttonStyle(.secondary)
                            .controlSize(.small)
                            .disabled(busy)
                    }
                }
            } else {
                // Not "no shifts". The sentence says what the state costs.
                Text(
                    AppStrings.translate(
                        appLocale, isAlone ? "settingsMore.onCallAlone" : OnCall.nobodyKey
                    )
                )
                    .font(.golos(13))
                    .foregroundStyle(.secondary)
            }

            if !upcoming.isEmpty {
                Divider().padding(.vertical, 6)
                ForEach(upcoming) { shift in
                    HStack {
                        Text(
                            AppStrings.translate(
                                appLocale,
                                "settingsMore.onCallUpcoming",
                                [
                                    "name": name(of: shift.user_id),
                                    "start": until(shift.starts_at),
                                    "end": until(shift.ends_at),
                                ]
                            )
                        )
                        .font(.golos(13))
                        .foregroundStyle(.secondary)
                        Spacer(minLength: 8)
                        if canEdit {
                            Button(
                                AppStrings.translate(appLocale, "settingsMore.remove")
                            ) { end(shift.id) }
                                .buttonStyle(.secondary)
                                .controlSize(.small)
                                .disabled(busy)
                        }
                    }
                }
            }

            if canEdit, !isAlone {
                Divider().padding(.vertical, 8)
                Text(AppStrings.translate(appLocale, "settingsMore.onCallPut"))
                    .font(.golos(12, weight: .medium))
                SearchablePicker(
                    options: roster.map { PickerOption($0.user_id, title: $0.display_name) },
                    selected: chosen ?? roster.first?.user_id,
                    label: AppStrings.translate(appLocale, "settingsMore.onCallWho"),
                    enabled: !roster.isEmpty,
                    onSelect: { chosen = $0 }
                )
                ForEach(OnCall.localisedPresets(appLocale), id: \.key) { preset in
                    Button { put(preset.key) } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(preset.label)
                                .font(.golos(15))
                            Text(preset.detail)
                                .font(.golos(13))
                                .foregroundStyle(.secondary)
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(BrandColor.ink.opacity(0.1), in: RoundedRectangle(cornerRadius: 16))
                    }
                    .buttonStyle(.plain)
                    .disabled(busy || roster.isEmpty)
                    .padding(.top, 6)
                }
            } else if !canEdit {
                Text(AppStrings.translate(appLocale, OnCall.readOnlyKey))
                    .font(.golos(12))
                    .foregroundStyle(.secondary)
                    .padding(.top, 6)
            }
        }
        .task {
            if let members = try? await scope.repo.members(scope.companyId) {
                roster = members.data
            }
            await reload()
        }
    }

    private func name(of userId: String) -> String {
        roster.first { $0.user_id == userId }?.display_name
            ?? AppStrings.translate(appLocale, "settingsMore.someone")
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

    private func put(_ preset: String) {
        guard !busy, let target = chosen ?? roster.first?.user_id else { return }
        busy = true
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
                        user_id: target,
                        starts_at: window.startsAt,
                        ends_at: window.endsAt
                    )
                )
                await reload()
                scope.showMessage(
                    AppStrings.translate(
                        appLocale,
                        "settingsMore.onCallNowOn",
                        ["name": name(of: target)]
                    )
                )
            } catch {
                scope.showMessage(error.userMessage)
            }
            busy = false
        }
    }

    private func end(_ id: String) {
        guard !busy else { return }
        busy = true
        Task {
            do {
                try await scope.repo.endOnCallShift(scope.companyId, id: id)
                await reload()
            } catch {
                scope.showMessage(error.userMessage)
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
