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
/// it (docs/DECISIONS.md: a text never disappears in silence). One that nobody has said yes
/// to (D317) isn't stuck, so it is dashed and grey, with both answers under it.
@MainActor
struct ScheduledStrip: View {
    let rows: [ScheduledMessage]
    let clock: DestinationClock?
    let onUpdate: @MainActor (String, ScheduledTextChange) async -> ScheduleOutcome
    /// Says yes to one that nobody has sent yet.
    let onSend: @MainActor (String) async -> Void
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
                        onSend: { await onSend(row.id) },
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
    let onSend: @MainActor () async -> Void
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

    private var mediaLabel: String? { scheduledMediaLabel(row, locale: appLocale) }
    private var canEdit: Bool { row.allowed_actions.allows("edit") }
    // #722: no cancel where the server will not take it.
    private var canCancel: Bool { row.allowed_actions.allows("cancel") }
    private var ink: Color { row.isHeld && !row.isUnasked ? BrandColor.overdueAmber : BrandColor.muted500 }
    private var sendLabel: String { t(row.isUnasked ? "thread.send" : "thread.sendNow") }

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    private var actions: [LineAction] {
        var found: [LineAction] = []
        if canEdit {
            found.append(LineAction(id: "now", label: sendLabel) { sendNow() })
            found.append(LineAction(id: "edit", label: t("thread.scheduledEditText")) {
                draft = row.body
                editing = true
            })
            found.append(LineAction(id: "time", label: t("thread.scheduledChangeTime")) { pickingTime = true })
        }
        // An unasked one has it in sight, beside Send.
        if canCancel, !row.isUnasked {
            found.append(LineAction(id: "cancel", label: t("thread.scheduledDontSend"), isDestructive: true) { cancel() })
        }
        return found
    }

    var body: some View {
        VStack(alignment: .trailing, spacing: 4) {
            if actions.isEmpty {
                bubble
                line(opens: false)
            } else {
                Menu {
                    LineActionButtons(actions: actions)
                } label: {
                    VStack(alignment: .trailing, spacing: 4) {
                        bubble
                        line(opens: true)
                    }
                    .contentShape(Rectangle())
                }
                .disabled(saving)
            }
            if row.isHeld {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 8) { answers }
                    // Far enough apart that a press can't land on the other one.
                    VStack(alignment: .trailing, spacing: 14) { answers }
                }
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

    @ViewBuilder
    private var answers: some View {
        if canEdit {
            Button(sendLabel) { sendNow() }
                .buttonStyle(.secondary)
        }
        if canCancel, row.isUnasked {
            Button(t(row.isOptedOut ? "thread.scheduledMarkTold" : "thread.scheduledDontSend")) { cancel() }
                .buttonStyle(.secondary(row.isOptedOut ? BrandColor.ink : BrandColor.muted600))
        }
    }

    /// When it goes, or why it hasn't, with the arrow of something that opens.
    private func line(opens: Bool) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Image(systemName: row.sign)
                .font(.scaled(IconSize.small))
                .accessibilityHidden(true)
            Text(scheduledWords(row, locale: appLocale))
                .font(.golos(13))
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
            if opens {
                Image(systemName: "chevron.down")
                    .font(.scaled(IconSize.small))
                    .accessibilityHidden(true)
            }
        }
        .foregroundStyle(ink)
        .padding(.horizontal, 4)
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
        .edge(speechShape(MessageDirection.outbound), ink, dash: row.isUnasked ? [5, 4] : [])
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
        .interactiveDismissDisabled(saving || draft != row.body)
    }

    private func cancel() {
        Haptics.reject()
        onCancel()
    }

    /// An unasked one waits for the morning by itself, so there is no late hour to confirm.
    private func sendNow() {
        guard row.isUnasked else { return save(ScheduledTextChange(sendNow: true)) }
        guard !saving else { return }
        saving = true
        Task { @MainActor in
            await onSend()
            saving = false
        }
    }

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

extension ScheduledMessage {
    /// The same sign in the conversation and on the scheduled list.
    var sign: String {
        if isOptedOut { return "bubble.left.and.exclamationmark.bubble.right" }
        if isUnasked { return "ellipsis.bubble" }
        return isHeld ? "exclamationmark.triangle" : "clock"
    }
}

/// When it goes out, or why it hasn't.
func scheduledWords(_ row: ScheduledMessage, locale: String, now: Date = Date()) -> String {
    // The header and the foot of the conversation say why.
    if row.isOptedOut { return AppStrings.translate(locale, "thread.outboxNotSent") }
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
    // "8 AM" stays on one line.
    return AppStrings.translate(locale, "thread.scheduledGoesOut", ["when": sendAtOf(row, locale: locale)])
        .replacingOccurrences(of: #"(?<=\d) (?=(AM|PM|h)\b)"#, with: "\u{00A0}", options: .regularExpression)
}

/// "2 photos", or nil when the text is only words.
func scheduledMediaLabel(_ row: ScheduledMessage, locale: String?) -> String? {
    guard let media = row.media, !media.isEmpty else { return nil }
    let kind = sharedMediaKind(media.map { MediaKind.of($0.content_type) })
    return attachmentLabel(kind: kind, count: media.count, locale: locale)
}

/// "tomorrow 8 AM", on one clock.
func sendAtLabel(_ at: Date, in timeZone: TimeZone = .current, locale: String?) -> String {
    let clock = TaskClock(in: timeZone)
    let when = TaskWhen(day: clock.day(of: at), at: at, booked: false)
    return formatWhen(when, clock: clock, underHeading: false, locale: locale, phone: timeZone)
}

/// "Tue 8 AM" in the DESTINATION's zone, and this device's when they differ (#539).
///
/// The zone stored on the row, not this device's: a dispatcher in Toronto
/// looking at a send scheduled for a customer in Vancouver has to see the time
/// that customer will experience, because that is the time the sender chose.
/// #228: `locale` is LAST and DEFAULTED, so `SendLaterTests` keeps calling this
/// with one argument and keeps reading the English, while the row that knows its
/// reader passes `appLocale`.
func sendAtOf(_ row: ScheduledMessage, locale: String? = nil) -> String {
    // A single ISO8601DateFormatter reads only one of the two shapes PostgREST sends.
    guard let at = parseSnoozeInstant(row.send_at) else { return "Scheduled" }
    let zone = TimeZone(identifier: row.clock_timezone) ?? .current
    func said(_ timeZone: TimeZone) -> String { sendAtLabel(at, in: timeZone, locale: locale) }
    let there = said(zone)
    if TwoClocks.sameClock(there, said(.current)) { return there }
    // The day is said once when it is the same day for both.
    let sameDay = TaskClock(in: zone).day(of: at) == TaskClock(in: .current).day(of: at)
    let mine = sameDay ? TimestampFormat.briefClock(at, locale: locale) : said(.current)
    return TwoClocks.bothClocks(there, mine, locale: locale)
}
