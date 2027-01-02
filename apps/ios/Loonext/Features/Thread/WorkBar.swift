import SwiftUI

/// Quieter than the words over it, and still easy to read on a colour.
let underOpacity = 0.85

/// The line under a customer's name (D245). It says the one thing that needs somebody
/// now, with the one button for it, in a colour that says which kind it is, and slides
/// in when that changes. With nothing pressing it says quietly what comes next, and
/// with nothing open it isn't there. Its words open the customer's page, as the name
/// over it does.
///
/// Mirrors `apps/web/src/components/thread/work-bar.tsx`.
struct WorkBar: View {
    let lead: LeadLine
    let onOpen: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    private var spoken: String {
        let line = [lead.title, lead.detail].filter { !$0.isEmpty }.joined(separator: ", ")
        return AppStrings.translate(appLocale, "thread.openWorkAria", ["line": line])
    }

    var body: some View {
        HStack(spacing: 8) {
            calendar
            WordsAndStep(step: lead.step, tone: lead.tone) { words }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .frame(minHeight: 52)
        .background(lead.tone.fill)
        .contentShape(Rectangle())
        .onTapGesture(perform: onOpen)
        // A black text scrolling under a black line would look like one shape.
        .padding(.bottom, lead.tone == .plain ? 0 : 4)
        .background(BrandColor.talk)
        .id(lead.id)
        .transition(.move(edge: .top).combined(with: .opacity))
    }

    /// The customer was told another time than the one it has.
    private var isOutdated: Bool { lead.told == .outdated }

    /// Somebody is going there: "Today 9 AM" and "Due today 9 AM" are told apart before they are read.
    @ViewBuilder
    private var calendar: some View {
        if lead.isVisit {
            Image(systemName: isOutdated ? "exclamationmark.triangle" : "calendar")
                .font(.scaled(IconSize.large, weight: .medium))
                .foregroundStyle(lead.tone.ink)
                .accessibilityHidden(true)
        }
    }

    private var words: some View {
        Button(action: onOpen) {
            VStack(alignment: .leading, spacing: 1) {
                titleWithArrow(lead.title, "chevron.right", color: lead.tone.ink)
                    .font(.golos(15, weight: lead.isQuiet ? .regular : .semibold))
                    .foregroundStyle(lead.tone.ink)
                    // A time somebody was told is never cut off.
                    .lineLimit(lead.told == nil && !textSize.isAccessibilitySize ? 2 : nil)
                if lead.warns {
                    PlannerWarningRow(text: lead.detail).foregroundStyle(lead.tone.ink)
                } else if !lead.detail.isEmpty {
                    LineUnder(
                        text: lead.detail, isVisit: false, color: lead.tone.ink.opacity(underOpacity),
                        lines: isOutdated || textSize.isAccessibilitySize ? nil : 1
                    )
                }
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(spoken)
    }
}

/// The words of a line, and after the last of them the arrow that says what a press does:
/// beside the words, so it isn't taken for more of the button.
func titleWithArrow(_ title: String, _ symbol: String, color: Color) -> Text {
    let arrow = Text(Image(systemName: symbol))
        .font(.scaled(IconSize.small, weight: .medium))
        .foregroundStyle(color)
    return Text(verbatim: title + "\u{00A0}") + arrow
}

/// Words with their button beside them. With large text the button goes under them rather
/// than squeezing them.
struct WordsAndStep<Words: View>: View {
    let step: NextStep?
    let tone: LeadTone
    @ViewBuilder let words: Words

    /// Narrower than this and the words are hard to read. It grows with the text.
    @ScaledMetric(relativeTo: .body) private var least: CGFloat = 150
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        if let step {
            ViewThatFits(in: .horizontal) {
                if !textSize.isAccessibilitySize {
                    HStack(spacing: 8) {
                        words.frame(minWidth: least, idealWidth: least, maxWidth: .infinity)
                        NextStepButton(step: step, tone: tone)
                    }
                }
                VStack(alignment: .leading, spacing: 6) {
                    words
                    NextStepButton(step: step, tone: tone)
                }
            }
        } else {
            words
        }
    }
}

/// When somebody is expected, with a calendar, or when it is due, without one.
struct LineUnder: View {
    let text: String
    let isVisit: Bool
    let color: Color
    /// Nil for as many as it takes.
    var lines: Int? = 1

    var body: some View {
        HStack(spacing: 4) {
            if isVisit {
                Image(systemName: "calendar")
                    .font(.scaled(IconSize.small))
                    .accessibilityHidden(true)
            }
            Text(text)
                .font(.golos(13))
                .lineLimit(lines)
                .multilineTextAlignment(.leading)
        }
        .foregroundStyle(color)
    }
}
