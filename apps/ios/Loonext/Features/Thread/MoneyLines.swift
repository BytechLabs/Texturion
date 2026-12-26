import SwiftUI

/// Something to do about a payment or a quote.
struct LineAction: Identifiable {
    let id: String
    let label: String
    /// What it says under a button that already says the rest, such as "Cash".
    var short: String?
    var isDestructive = false
    let onSelect: @MainActor () -> Void
}

/// The one thing to do next, or the ways to do it.
struct NextStep {
    let label: String
    let actions: [LineAction]
    var isBusy = false
    /// Over the ways to do it, when choosing one of them does it at once.
    var heading: String?
    var note: String?
}

/// One payment or one quote, in one line with its latest state.
struct MoneyLine: Identifiable {
    enum Tone { case plain, good, alert }

    let id: String
    /// What needs somebody first: the lowest is the line that comes first.
    let rank: Int
    let symbol: String
    var tone: Tone = .plain
    let title: String
    let detail: String
    var main: NextStep?
    /// The next step is about its task, and the task carries it.
    var withTask = false
    /// Everything else, in the menu.
    var more: [LineAction] = []
}

extension [MoneyLine] {
    /// Most pressing first, and as they came where two press as much.
    var byRank: [MoneyLine] {
        enumerated()
            .sorted { ($0.element.rank, $0.offset) < ($1.element.rank, $1.offset) }
            .map(\.element)
    }
}

/// How many lines show before "more".
private let linesShown = 3

/// The money in this conversation (D243, D245): each payment and each quote in one
/// line, most pressing first. Pressing one opens what else can be done with it.
///
/// Mirrors `MoneyLines` in `apps/web/src/components/thread/use-money.tsx`.
struct MoneyLines: View {
    let lines: [MoneyLine]
    let pressing: LeadLine?

    @Environment(\.appLocale) private var appLocale
    @State private var showsAll = false

    var body: some View {
        let hidden = lines.count - linesShown
        VStack(alignment: .leading, spacing: 0) {
            ForEach(showsAll ? lines : Array(lines.prefix(linesShown))) { line in
                MoneyLineRow(
                    line: line,
                    isFirst: line.id == lines.first?.id,
                    tone: pressing?.id == line.id ? pressing?.tone : nil
                )
            }
            if hidden > 0 {
                FoldButton(
                    label: showsAll
                        ? AppStrings.translate(appLocale, "payments.showLess")
                        : AppStrings.translate(appLocale, "payments.showMore", ["count": String(hidden)]),
                    isOpen: $showsAll
                )
                .workFold()
            }
        }
    }
}

private struct MoneyLineRow: View {
    let line: MoneyLine
    let isFirst: Bool
    let tone: LeadTone?

    @Environment(\.appLocale) private var appLocale

    /// One button in view: the other lines keep their next step in the menu.
    private var step: NextStep? {
        (isFirst || tone != nil) && !line.withTask ? line.main : nil
    }

    private var more: [LineAction] {
        step != nil || line.withTask ? line.more : (line.main?.actions ?? []) + line.more
    }

    private var tint: Color {
        if let tone { return tone.ink }
        switch line.tone {
        case .plain: return BrandColor.muted500
        case .good: return BrandColor.olive
        case .alert: return NoteAmber.ink
        }
    }

    var body: some View {
        // With no room for both, the button goes under the words.
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) {
                pressable.frame(minWidth: 180, maxWidth: .infinity, alignment: .leading)
                button.padding(.trailing, 16)
            }
            VStack(alignment: .leading, spacing: 0) {
                pressable.frame(maxWidth: .infinity, alignment: .leading)
                button.padding(.horizontal, 16).padding(.bottom, 8)
            }
        }
        .background(tone?.fill ?? .clear)
    }

    @ViewBuilder
    private var button: some View {
        if let step { NextStepButton(step: step, tone: tone) }
    }

    @ViewBuilder
    private var pressable: some View {
        if more.isEmpty {
            words
        } else {
            Menu {
                LineActionButtons(actions: more)
            } label: {
                words
            }
            .menuStyle(.button)
            .buttonStyle(.plain)
            .accessibilityLabel("\(line.title), \(line.detail)")
            .accessibilityHint(AppStrings.translate(appLocale, "payments.moreFor", ["what": line.title]))
        }
    }

    private var words: some View {
        let quiet = tone?.ink.opacity(underOpacity) ?? BrandColor.muted500
        return HStack(spacing: 12) {
            Image(systemName: line.symbol)
                .font(.scaled(IconSize.standard))
                .foregroundStyle(tint)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 4) {
                    Text(line.title)
                        .font(.golos(15, weight: .medium))
                        .foregroundStyle(tone?.ink ?? BrandColor.ink)
                        .lineLimit(1)
                    if !more.isEmpty {
                        Image(systemName: "chevron.down")
                            .font(.scaled(IconSize.small, weight: .medium))
                            .foregroundStyle(quiet)
                            .accessibilityHidden(true)
                    }
                }
                Text(line.detail)
                    .font(.golos(13))
                    .foregroundStyle(quiet)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
            }
            Spacer(minLength: 0)
        }
        .padding(.leading, 16)
        .padding(.trailing, 8)
        .padding(.vertical, 8)
        .frame(minHeight: 48)
        .contentShape(Rectangle())
    }
}

/// Filled where it answers what the conversation leads with, and plain anywhere else.
struct NextStepButton: View {
    let step: NextStep
    var tone: LeadTone?

    private var style: CapsuleButtonStyle {
        switch tone {
        case .today: return CapsuleButtonStyle(fill: LeadTone.today.ink, label: LeadTone.today.fill)
        case .good, .late, .note: return .filled
        case .plain, nil: return .secondary
        }
    }

    var body: some View {
        content
            .buttonStyle(style)
            .controlSize(.small)
            .disabled(step.isBusy)
            .fixedSize()
    }

    @ViewBuilder
    private var content: some View {
        if step.actions.count == 1, let only = step.actions.first {
            Button(step.label) { only.onSelect() }
        } else {
            Menu {
                if let heading = step.heading {
                    Section(heading) { choices }
                } else {
                    choices
                }
            } label: {
                Text(step.label)
            }
            .menuStyle(.button)
        }
    }

    @ViewBuilder
    private var choices: some View {
        if let note = step.note { Text(note) }
        LineActionButtons(actions: step.actions, isShort: true)
    }
}

/// The actions of one line or one row, inside a menu.
struct LineActionButtons: View {
    let actions: [LineAction]
    var isShort = false

    var body: some View {
        ForEach(actions) { action in
            Button(role: action.isDestructive ? .destructive : nil) {
                action.onSelect()
            } label: {
                Text(isShort ? action.short ?? action.label : action.label)
            }
        }
    }
}
