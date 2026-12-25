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
}

/// One payment or one quote, in one line with its latest state.
struct MoneyLine: Identifiable {
    enum Tone { case plain, good, alert }

    let id: String
    /// What needs somebody first: the lowest is the line that shows.
    let rank: Int
    let symbol: String
    var tone: Tone = .plain
    let title: String
    let detail: String
    var main: NextStep?
    /// Everything else, in the menu.
    var more: [LineAction] = []
}

/// The money in this conversation (D239): one line above the message box, for the
/// payment or quote that needs somebody first, with its next step. The others open
/// from it. What already happened is in the conversation itself.
///
/// Mirrors `apps/web/src/components/thread/money-strip.tsx`.
struct MoneyStrip: View {
    let lines: [MoneyLine]

    @Environment(\.appLocale) private var appLocale
    @State private var showsAll = false

    private var sorted: [MoneyLine] {
        lines.enumerated()
            .sorted { ($0.element.rank, $0.offset) < ($1.element.rank, $1.offset) }
            .map(\.element)
    }

    private var shown: [MoneyLine] { showsAll ? sorted : Array(sorted.prefix(1)) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(shown) { line in
                MoneyLineRow(line: line, isFirst: line.id == sorted.first?.id)
            }
            if lines.count > 1 { expander }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.leading, 16)
        .padding(.trailing, 6)
    }

    private var expander: some View {
        Button {
            showsAll.toggle()
        } label: {
            HStack(spacing: 4) {
                Text(
                    showsAll
                        ? AppStrings.translate(appLocale, "payments.showLess")
                        : AppStrings.translate(appLocale, "payments.showMore", ["count": String(lines.count - 1)])
                )
                .font(.golos(13, weight: .medium))
                Image(systemName: showsAll ? "chevron.up" : "chevron.down")
                    .font(.scaled(IconSize.small, weight: .medium))
                    .accessibilityHidden(true)
            }
            .foregroundStyle(BrandColor.ink)
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

private struct MoneyLineRow: View {
    let line: MoneyLine
    let isFirst: Bool

    @Environment(\.appLocale) private var appLocale

    /// One button in view: the other lines keep their next step in the menu.
    private var more: [LineAction] {
        isFirst ? line.more : (line.main?.actions ?? []) + line.more
    }

    private var tint: Color {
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
                words.frame(minWidth: 150, maxWidth: .infinity, alignment: .leading)
                controls
            }
            VStack(alignment: .leading, spacing: 2) {
                words
                controls
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.vertical, 4)
    }

    private var words: some View {
        HStack(spacing: 10) {
            Image(systemName: line.symbol)
                .font(.scaled(IconSize.standard))
                .foregroundStyle(tint)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text(line.title)
                    .font(.golos(14, weight: .medium))
                    .foregroundStyle(BrandColor.ink)
                Text(line.detail)
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted500)
            }
            .lineLimit(1)
        }
    }

    private var controls: some View {
        HStack(spacing: 2) {
            if isFirst, let main = line.main { NextStepButton(step: main) }
            if !more.isEmpty {
                Menu {
                    LineActionButtons(actions: more)
                } label: {
                    Image(systemName: "ellipsis")
                        .font(.scaled(IconSize.small, weight: .semibold))
                        .foregroundStyle(BrandColor.ink)
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel(AppStrings.translate(appLocale, "payments.moreFor", ["what": line.title]))
            }
        }
        .fixedSize(horizontal: true, vertical: false)
    }
}

private struct NextStepButton: View {
    let step: NextStep

    var body: some View {
        content
            .buttonStyle(.secondary)
            .controlSize(.small)
            .disabled(step.isBusy)
    }

    @ViewBuilder
    private var content: some View {
        if step.actions.count == 1, let only = step.actions.first {
            Button(step.label) { only.onSelect() }
        } else {
            Menu {
                LineActionButtons(actions: step.actions, isShort: true)
            } label: {
                HStack(spacing: 6) {
                    Text(step.label)
                    Image(systemName: "chevron.down")
                        .font(.scaled(IconSize.small, weight: .medium))
                        .accessibilityHidden(true)
                }
            }
            .menuStyle(.button)
        }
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
