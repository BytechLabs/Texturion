import SwiftUI

/// What to change about a waiting text. `sendNow` goes by the server's clock.
struct ScheduledTextChange: Equatable, Sendable {
    var body: String?
    var at: Date?
    var sendNow = false
    var quietHoursConfirmed = false
}

/// #233: what this conversation is about to say, under what it has said. An outlined
/// text on our side, with a clock and when it goes out, so it can't be taken for one
/// that went. Pressing it changes or stops it.
///
/// A held one says why in the words the server chose, in amber, with the way out under
/// it (docs/DECISIONS.md: a text never disappears in silence).
@MainActor
struct ScheduledStrip: View {
    let rows: [ScheduledMessage]
    let clock: DestinationClock?
    let onUpdate: @MainActor (String, ScheduledTextChange) async -> ScheduleOutcome
    let onCancel: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale
    @State private var showsAll = false

    /// Below this many, all of them show.
    nonisolated static let foldsFrom = 3

    /// The next one and any that is stuck: a held text is never folded away.
    nonisolated static func folded(_ rows: [ScheduledMessage]) -> [ScheduledMessage] {
        guard rows.count >= foldsFrom else { return rows }
        let next = rows.first { !$0.isHeld }?.id
        return rows.filter { $0.isHeld || $0.id == next }
    }

    var body: some View {
        if !rows.isEmpty {
            let shown = showsAll ? rows : Self.folded(rows)
            VStack(alignment: .trailing, spacing: 8) {
                ForEach(shown) { row in
                    ScheduledText(
                        row: row,
                        clock: clock,
                        onUpdate: { change in await onUpdate(row.id, change) },
                        onCancel: { onCancel(row.id) }
                    )
                }
                if shown.count < rows.count {
                    Button(AppStrings.translate(appLocale, "quotes.showAll", ["count": String(rows.count)])) {
                        showsAll = true
                    }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                }
            }
            .frame(maxWidth: .infinity, alignment: .trailing)
            .padding(.leading, 16 + otherSide)
            .padding(.trailing, 16)
            .padding(.vertical, 4)
        }
    }
}

@MainActor
private struct ScheduledText: View {
    let row: ScheduledMessage
    let clock: DestinationClock?
    let onUpdate: @MainActor (ScheduledTextChange) async -> ScheduleOutcome
    let onCancel: @MainActor () -> Void

    /// What was asked for, and the hour it is there, until somebody confirms it.
    private struct Late: Identifiable {
        let id = UUID()
        let change: ScheduledTextChange
        let localHour: Int?
    }

    @Environment(\.appLocale) private var appLocale
    @State private var editing = false
    @State private var pickingTime = false
    @State private var late: Late?
    @State private var saving = false
    @State private var draft = ""

    private var mediaLabel: String? { scheduledMediaLabel(row) }
    private var canEdit: Bool { row.allowed_actions.allows("edit") }
    private var ink: Color { row.isHeld ? BrandColor.overdueAmber : BrandColor.muted500 }

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    private var actions: [LineAction] {
        var found: [LineAction] = []
        if canEdit {
            found.append(LineAction(id: "now", label: t("thread.sendNow")) { sendNow() })
            found.append(LineAction(id: "edit", label: t("thread.scheduledEditText")) {
                draft = row.body
                editing = true
            })
            found.append(LineAction(id: "time", label: t("thread.scheduledChangeTime")) { pickingTime = true })
        }
        // #722: no cancel where the server will not take it.
        if row.allowed_actions.allows("cancel") {
            found.append(LineAction(id: "cancel", label: t("thread.scheduledDontSend"), isDestructive: true) {
                Haptics.reject()
                onCancel()
            })
        }
        return found
    }

    var body: some View {
        VStack(alignment: .trailing, spacing: 4) {
            if actions.isEmpty {
                bubble
            } else {
                Menu {
                    LineActionButtons(actions: actions)
                } label: {
                    bubble
                }
                .disabled(saving)
            }
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Image(systemName: row.isHeld ? "exclamationmark.triangle" : "clock")
                    .font(.scaled(IconSize.small))
                    .accessibilityHidden(true)
                Text(scheduledWords(row, locale: appLocale))
                    .font(.golos(13))
                    .fixedSize(horizontal: false, vertical: true)
            }
            .foregroundStyle(ink)
            .padding(.horizontal, 4)
            if row.isHeld, canEdit {
                Button(t("thread.sendNow")) { sendNow() }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .disabled(saving)
            }
        }
        .sheet(isPresented: $editing) { editor }
        .sheet(isPresented: $pickingTime) {
            SendLaterPicker(clock: clock) { at in save(ScheduledTextChange(at: at)) }
        }
        .confirmDialog(
            t("thread.quietHoursTitle"),
            item: $late,
            message: { quietHoursScheduleMessage(localHour: $0.localHour, locale: appLocale) },
            confirmLabel: t(late?.change.sendNow == true ? "thread.sendNow" : "thread.scheduleAnyway"),
            cancelLabel: t(late?.change.sendNow == true ? "common.cancel" : "thread.pickAnotherTime"),
            tone: .standard,
            onCancel: { pickingTime = late?.change.sendNow == false }
        ) { asked in
            var change = asked.change
            change.quietHoursConfirmed = true
            save(change)
        }
    }

    private var bubble: some View {
        VStack(alignment: .leading, spacing: 2) {
            if !row.body.isEmpty {
                Text(row.body)
                    .font(.golos(16))
                    .lineSpacing(3)
                    .lineLimit(4)
            }
            if let mediaLabel {
                Text(mediaLabel)
                    .font(.golos(row.body.isEmpty ? 16 : 13))
                    .foregroundStyle(row.body.isEmpty ? BrandColor.ink : BrandColor.muted500)
            }
        }
        .foregroundStyle(BrandColor.ink)
        .multilineTextAlignment(.leading)
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .frame(minHeight: 44)
        .background(BrandColor.paper, in: speechShape(MessageDirection.outbound))
        .overlay { speechShape(MessageDirection.outbound).strokeBorder(ink, lineWidth: 1) }
        .contentShape(speechShape(MessageDirection.outbound))
    }

    private var editor: some View {
        NavigationStack {
            TextEditor(text: $draft)
                .padding()
                .accessibilityLabel(t("thread.scheduledEditText"))
                .navigationTitle(t("thread.scheduledEditText"))
                .toolbar {
                    SheetDismissAction {
                        Button(t("common.cancel")) { editing = false }
                    }
                    SheetMainAction {
                        Button(t("common.save")) { save(ScheduledTextChange(body: draft)) }
                            .disabled(saving || draft.utf16.count > ScheduledSend.bodyMax
                                || (mediaLabel == nil && draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty))
                    }
                }
        }
    }

    private func sendNow() { save(ScheduledTextChange(sendNow: true)) }

    private func save(_ change: ScheduledTextChange) {
        guard !saving else { return }
        saving = true
        Task { @MainActor in
            defer { saving = false }
            switch await onUpdate(change) {
            case .scheduled:
                editing = false
            case .needsQuietHoursConfirm(let localHour):
                late = Late(change: change, localHour: localHour)
            case .failed:
                break
            }
        }
    }
}

/// When it goes out, or why it hasn't.
func scheduledWords(_ row: ScheduledMessage, locale: String, now: Date = Date()) -> String {
    if row.isHeld {
        let reason = ScheduledSend.holdText(
            reasonKey: row.held_reason_key, storedEnglish: row.held_reason, locale: locale
        )
        if let reason, !reason.isEmpty { return reason }
        return AppStrings.translate(locale, "thread.scheduledWaiting")
    }
    guard let at = parseSnoozeInstant(row.send_at) else {
        return AppStrings.translate(locale, "thread.scheduledWaiting")
    }
    if at <= now { return AppStrings.translate(locale, "thread.scheduledGoingOut") }
    return AppStrings.translate(locale, "thread.scheduledGoesOut", ["when": sendAtOf(row, locale: locale)])
}

/// "2 photos", or nil when the text is only words.
func scheduledMediaLabel(_ row: ScheduledMessage) -> String? {
    guard let media = row.media, !media.isEmpty else { return nil }
    return attachmentLabel(kind: sharedMediaKind(media.map { MediaKind.of($0.content_type) }), count: media.count)
}

/// "Tue, 8:00 AM" in the DESTINATION's zone, and this device's when they differ (#539).
///
/// The zone stored on the row, not this device's: a dispatcher in Toronto
/// looking at a send scheduled for a customer in Vancouver has to see the time
/// that customer will experience, because that is the time the sender chose.
/// #228: `locale` is LAST and DEFAULTED, so `SendLaterTests` keeps calling this
/// with one argument and keeps reading the English, while the row that knows its
/// reader passes `appLocale`.
func sendAtOf(_ row: ScheduledMessage, locale: String? = nil) -> String {
    // `parseSnoozeInstant` rather than a formatter written here: PostgREST
    // renders timestamptz with a fractional part only sometimes, and a single
    // ISO8601DateFormatter silently returns nil for the other shape. That
    // helper already carries both, and a scheduled row falling back to
    // "Scheduled" because of a missing `.SSS` would hide the one fact this
    // strip exists to show.
    guard let at = parseSnoozeInstant(row.send_at) else { return "Scheduled" }
    let zone = TimeZone(identifier: row.clock_timezone) ?? .current
    let there = sendAtLabel(at, in: zone)
    let mine = sendAtLabel(at, in: .current)
    if TwoClocks.sameClock(there, mine) { return there }
    // The day is said once when it is the same day for both.
    let sameDay = localDateKey(at, in: zone) == localDateKey(at, in: .current)
    return TwoClocks.bothClocks(there, sameDay ? clockOf(at, in: .current) : mine, locale: locale)
}

private func localDateKey(_ at: Date, in zone: TimeZone) -> DateComponents {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = zone
    return calendar.dateComponents([.year, .month, .day], from: at)
}
