import SwiftUI

private struct SourceKind {
    let icon: String
    let name: String
}

private let sourceKinds: [String: SourceKind] = [
    "conversation": SourceKind(icon: "message", name: "trash.kindConversation"),
    "note": SourceKind(icon: "note.text", name: "thread.modeNote"),
    "task": SourceKind(icon: "list.clipboard", name: "shell.louSourceTask"),
    "contact": SourceKind(icon: "person", name: "trash.kindContact"),
    "call": SourceKind(icon: "phone.arrow.down.left", name: "trash.kindCall"),
    "payment": SourceKind(icon: "dollarsign.circle", name: "shell.louSourcePayment"),
    "quote": SourceKind(icon: "doc.text", name: "shell.louSourceQuote"),
    "file": SourceKind(icon: "paperclip", name: "trash.kindFile"),
    "photo": SourceKind(icon: "photo", name: "thread.photo"),
]

private struct SourceState {
    let name: String
    let icon: String
    var tone = PillTone.neutral
}

private let sourceStates: [String: SourceState] = [
    "late": SourceState(name: "contactsTasks.overdue", icon: "exclamationmark.triangle", tone: .warn),
    "done": SourceState(name: "contactsTasks.timelineDone", icon: "checkmark"),
    "paid": SourceState(name: "payments.statePaid", icon: "checkmark"),
    "accepted": SourceState(name: "quotes.statusAccepted", icon: "checkmark"),
    "refunded": SourceState(name: "payments.stateRefunded", icon: "arrow.uturn.backward"),
    "disputed": SourceState(name: "payments.stateDisputed", icon: "exclamationmark.triangle", tone: .warn),
    "cancelled": SourceState(name: "payments.stateCancelled", icon: "xmark"),
    "declined": SourceState(name: "quotes.statusDeclined", icon: "xmark"),
    "expired": SourceState(name: "quotes.statusExpired", icon: "xmark"),
    "withdrawn": SourceState(name: "quotes.statusWithdrawn", icon: "xmark"),
]

/// One question and what Lou said: the answer first, then the records it came from.
struct LouTurnView: View {
    let turn: LouTurn
    let onAskAgain: @MainActor () -> Void
    let opening: @MainActor (LouSource) -> (@MainActor () -> Void)?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            question
            if let result = turn.result {
                reply(result)
                if !result.sources.isEmpty { sources(result.sources) }
            } else {
                looking
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var question: some View {
        Text(turn.question)
            .font(.golos(15))
            .foregroundStyle(BrandColor.canvas)
            .padding(.horizontal, 14)
            .padding(.vertical, 11)
            .background(
                UnevenRoundedRectangle(
                    topLeadingRadius: 20,
                    bottomLeadingRadius: 20,
                    bottomTrailingRadius: 6,
                    topTrailingRadius: 20,
                    style: .continuous
                )
                .fill(BrandColor.ink)
            )
            .frame(maxWidth: 300, alignment: .trailing)
            .frame(maxWidth: .infinity, alignment: .trailing)
    }

    private var looking: some View {
        HStack(spacing: 10) {
            AiOrb(state: .thinking)
            Text(AppStrings.translate(appLocale, "shell.louAskLooking"))
                .font(.golos(15))
                .foregroundStyle(BrandColor.muted600)
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private func reply(_ result: LouAnswer) -> some View {
        if let answer = result.answer {
            Text(answer)
                .font(.golos(15))
                .foregroundStyle(BrandColor.ink)
                .textSelection(.enabled)
        } else {
            LoadError(
                message: AppStrings.translate(appLocale, askLouFailureKey(result.reason)),
                variant: .inline,
                onRetry: canAskAgain(result.reason) ? onAskAgain : nil
            )
        }
    }

    private func sources(_ sources: [LouSource]) -> some View {
        PaperCard {
            ForEach(Array(sources.enumerated()), id: \.offset) { index, source in
                if index > 0 { RowDivider().padding(.horizontal, 16) }
                LouSourceRow(source: source, onOpen: opening(source))
                    .padding(.horizontal, 16)
            }
        }
    }
}

private struct LouSourceRow: View {
    let source: LouSource
    let onOpen: (@MainActor () -> Void)?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        let value = sourceValue(source, locale: appLocale)
        ItemRow(
            title: title,
            detail: text.isEmpty ? nil : TimedText(visible: text, spoken: text),
            value: value?.visible,
            valueSpoken: value?.spoken,
            onOpen: onOpen,
            leading: { icon },
            sign: { sign }
        )
    }

    private var text: String {
        guard source.from_crew else { return source.text }
        return AppStrings.translate(appLocale, "inbox.rowPreviewYou", ["body": source.text])
    }

    private var title: String {
        guard source.title.isEmpty else { return source.title }
        return AppStrings.translate(appLocale, source.kind == "photo" ? "thread.photo" : "trash.unknownContact")
    }

    /// What has ended is signed, and what is late. Anything else open is what a row means by itself.
    @ViewBuilder
    private var sign: some View {
        if source.kind == "note" {
            StatusPill(label: AppStrings.translate(appLocale, "thread.modeNote"), tone: .neutral)
        } else if let state = source.state.flatMap({ sourceStates[$0] }) {
            StatusPill(label: AppStrings.translate(appLocale, state.name), tone: state.tone, systemImage: state.icon)
        }
    }

    /// A kind this version doesn't know still opens its conversation.
    @ViewBuilder
    private var icon: some View {
        if let kind = sourceKinds[source.kind] ?? sourceKinds["conversation"] {
            Image(systemName: kind.icon)
                .font(.scaled(IconSize.standard))
                .foregroundStyle(BrandColor.muted600)
                .frame(width: 24)
                .accessibilityLabel(AppStrings.translate(appLocale, kind.name))
                .accessibilityHidden(source.kind == "photo" || source.kind == "note")
        }
    }
}

/// One figure: what it costs, or else when it was.
func sourceValue(
    _ source: LouSource, locale: String?, now: Date = Date(), timeZone: TimeZone = .current
) -> TimedText? {
    if let cents = source.amount_cents, let currency = source.currency.flatMap(BillingCurrency.init(rawValue:)) {
        let amount = formatMoneyIn(cents, currency, audience: currency, locale: locale)
        return TimedText(visible: amount, spoken: amount)
    }
    guard let at = source.at else { return nil }
    if source.all_day {
        var calendar = Calendar.current
        calendar.timeZone = timeZone
        guard let date = TaskRepeatDraft.parseDay(String(at.prefix(10)), calendar: calendar) else { return nil }
        let day = TimestampFormat.shortDate(date, locale: locale, timeZone: timeZone)
        return TimedText(visible: day, spoken: day)
    }
    if source.hour_only, let date = parseWireTimestamp(at) {
        let hour = TimestampFormat.clock(date, locale: locale, timeZone: timeZone)
        return timedText(locale: locale, now: now, timeZone: timeZone, drawTime: { _ in hour }) { time in time(at) }
    }
    // A task is ahead of now, so its day and hour are what matters.
    guard source.kind == "task" else {
        return timedText(locale: locale, now: now, timeZone: timeZone) { time in time(at) }
    }
    return timedText(
        locale: locale, now: now, timeZone: timeZone,
        drawTime: { TimestampFormat.label($0, style: .long, locale: locale, now: now, timeZone: timeZone) }
    ) { time in time(at) }
}
