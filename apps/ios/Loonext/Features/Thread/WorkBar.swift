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

    private var spoken: String {
        let line = [lead.title, lead.detail].filter { !$0.isEmpty }.joined(separator: ", ")
        return AppStrings.translate(appLocale, "thread.openWorkAria", ["line": line])
    }

    var body: some View {
        // With large text the button goes under the words rather than squeezing them.
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) {
                calendar
                words(minWidth: 150)
                step
            }
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 8) {
                    calendar
                    words(minWidth: nil)
                }
                step
            }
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

    /// Somebody is going there: "Today 9 AM" and "Due today 9 AM" are told apart before they are read.
    @ViewBuilder
    private var calendar: some View {
        if lead.isVisit {
            Image(systemName: "calendar")
                .font(.scaled(IconSize.large, weight: .medium))
                .foregroundStyle(lead.tone.ink)
                .accessibilityHidden(true)
        }
    }

    private func words(minWidth: CGFloat?) -> some View {
        Button(action: onOpen) {
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 4) {
                    Text(lead.title)
                        .font(.golos(15, weight: lead.isQuiet ? .regular : .semibold))
                        .lineLimit(2)
                    // Beside the words, as it is beside the name, so it isn't taken for
                    // more of the button.
                    Image(systemName: "chevron.right")
                        .font(.scaled(IconSize.small, weight: .medium))
                        .accessibilityHidden(true)
                }
                .foregroundStyle(lead.tone.ink)
                if !lead.detail.isEmpty {
                    LineUnder(text: lead.detail, isVisit: false, color: lead.tone.ink.opacity(underOpacity))
                }
            }
            .multilineTextAlignment(.leading)
            .frame(minWidth: minWidth, maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(spoken)
    }

    @ViewBuilder
    private var step: some View {
        if let step = lead.step { NextStepButton(step: step, tone: lead.tone) }
    }
}

/// When somebody is expected, with a calendar, or when it is due, without one.
struct LineUnder: View {
    let text: String
    let isVisit: Bool
    let color: Color
    var lines = 1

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
