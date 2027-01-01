import SwiftUI

/// The one thing to do next, or the ways to do it.
struct NextStep {
    let label: String
    let actions: [LineAction]
    var isBusy = false
    /// Over the ways to do it, when choosing one of them does it at once.
    var heading: String?
    /// Something else to do, under a line of its own.
    var instead: LineAction?
}

/// One payment or one quote, in one line with its latest state.
struct MoneyLine: Identifiable {
    enum Tone { case plain, good, alert, late, failed }

    let id: String
    /// What needs somebody first: the lowest is the line that comes first.
    let rank: Int
    var symbol: String
    var tone: Tone = .plain
    let title: String
    /// Where it stands, on a line of its own so it never reads as part of the work.
    var state: String?
    /// The work.
    let detail: String
    /// What a customer who can still pick is choosing between, to read out when they ring.
    var prices: [String] = []
    /// What the line under the name offers when it leads with this one.
    var main: NextStep?
    /// Everything else, in the menu.
    var more: [LineAction] = []
    /// The task they said yes to, while nobody has booked it: green, with its button.
    var toBook: String?

    /// While a form is open its button is the only one, and what the others did is in the menu of their line.
    var withoutButton: MoneyLine {
        var line = self
        line.more = (main?.actions ?? []) + more
        line.main = nil
        return line
    }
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
    /// What the line under the name says, when it leads with one of these.
    var lead: LeadLine?

    @Environment(\.appLocale) private var appLocale
    @State private var showsAll = false

    var body: some View {
        let hidden = lines.count - linesShown
        VStack(alignment: .leading, spacing: 0) {
            ForEach(showsAll ? lines : Array(lines.prefix(linesShown))) { line in
                MoneyLineRow(line: line, lead: lead?.id == line.id ? lead : nil)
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

/// Beside a row of amounts a button gets pressed for the wrong amount, so an amount keeps
/// it in the menu unless the conversation leads with it.
private struct MoneyLineRow: View {
    let line: MoneyLine
    let lead: LeadLine?

    @Environment(\.appLocale) private var appLocale

    private var step: NextStep? { lead?.step != nil || line.toBook != nil ? line.main : nil }
    private var title: String { lead?.title ?? line.title }
    private var state: String? { lead == nil ? line.state : nil }
    private var detail: String { lead?.detail ?? line.detail }

    private var more: [LineAction] {
        step != nil ? line.more : (line.main?.actions ?? []) + line.more
    }

    private var opens: Bool { !more.isEmpty || !line.prices.isEmpty }

    private var look: LeadTone? {
        if let lead { return lead.tone }
        if line.toBook != nil { return .good }
        switch line.tone {
        case .late: return .late
        case .failed: return .failed
        case .plain, .good, .alert: return nil
        }
    }

    private var quiet: Color { look?.ink.opacity(0.8) ?? BrandColor.muted500 }

    private var tint: Color {
        if let look { return look.ink }
        switch line.tone {
        case .good: return BrandColor.olive
        case .alert: return NoteAmber.ink
        case .plain, .late, .failed: return BrandColor.muted500
        }
    }

    var body: some View {
        WordsAndStep(step: step, tone: look ?? .plain) { pressable }
            .padding(.horizontal, 16)
            .padding(.bottom, step == nil ? 0 : 4)
            .background(look?.fill ?? Color.clear)
    }

    @ViewBuilder
    private var pressable: some View {
        if !opens {
            words
        } else {
            Menu {
                if !line.prices.isEmpty {
                    Section {
                        ForEach(Array(line.prices.enumerated()), id: \.offset) { Text($0.element) }
                    }
                }
                LineActionButtons(actions: more)
            } label: {
                words
            }
            .menuStyle(.button)
            // A menu that opens upwards puts its last row on top otherwise.
            .menuOrder(line.prices.isEmpty ? .automatic : .fixed)
            .buttonStyle(.plain)
            .accessibilityLabel([title, state, detail].compactMap { $0 }.joined(separator: ", "))
            .accessibilityHint(AppStrings.translate(appLocale, "payments.moreFor", ["what": title]))
        }
    }

    private var titled: Text {
        !opens ? Text(title) : titleWithArrow(title, "chevron.down", color: quiet)
    }

    private var words: some View {
        HStack(spacing: 12) {
            Image(systemName: line.symbol)
                .font(.scaled(IconSize.standard))
                .foregroundStyle(tint)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                titled
                    .font(.golos(15, weight: .medium))
                    .foregroundStyle(look?.ink ?? BrandColor.ink)
                    .multilineTextAlignment(.leading)
                if let state {
                    Text(state)
                        .font(.golos(13))
                        .foregroundStyle(quiet)
                        .multilineTextAlignment(.leading)
                }
                Text(detail)
                    .font(.golos(13))
                    .foregroundStyle(quiet)
                    .lineLimit(state == nil ? 2 : 1)
                    .multilineTextAlignment(.leading)
            }
        }
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
        .contentShape(Rectangle())
    }
}

/// Filled where what the conversation leads with has a colour, and plain on a plain line.
struct NextStepButton: View {
    let step: NextStep
    let tone: LeadTone

    private var style: CapsuleButtonStyle {
        switch tone {
        case .today, .failed: return CapsuleButtonStyle(fill: tone.ink, label: tone.fill)
        case .good, .late, .note: return .filled
        case .plain: return .secondary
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
        if step.instead == nil, step.actions.count == 1, let only = step.actions.first {
            Button(step.label) { only.onSelect() }
        } else {
            Menu {
                if let heading = step.heading {
                    Section(heading) { choices }
                } else {
                    choices
                }
                if let instead = step.instead {
                    Section { LineActionButtons(actions: [instead]) }
                }
            } label: {
                MenuButtonLabel(title: step.label)
            }
            .menuStyle(.button)
        }
    }

    private var choices: some View {
        LineActionButtons(actions: step.actions, isShort: true)
    }
}
