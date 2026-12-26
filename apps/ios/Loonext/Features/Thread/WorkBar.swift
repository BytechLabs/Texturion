import SwiftUI

/// Quieter than the words over it, and still easy to read on a colour.
let underOpacity = 0.85

/// The line under a customer's name (D245). It says the one thing that needs somebody
/// now, with the one button for it, in a colour that says which kind it is, and slides
/// in when that changes. With nothing pressing it says quietly what comes next, and
/// with nothing open it isn't there. Pressing it anywhere else opens everything behind it.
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
                words(minWidth: 150)
                step
                chevron
            }
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 6) {
                    words(minWidth: nil)
                    step
                }
                chevron
            }
        }
        .padding(.leading, 16)
        .padding(.trailing, 14)
        .padding(.vertical, 8)
        .frame(minHeight: 52)
        .background(lead.tone.fill)
        .contentShape(Rectangle())
        .onTapGesture(perform: onOpen)
        .id(lead.id)
        .transition(.move(edge: .top).combined(with: .opacity))
    }

    private func words(minWidth: CGFloat?) -> some View {
        Button(action: onOpen) {
            VStack(alignment: .leading, spacing: 1) {
                Text(lead.title)
                    .font(.golos(15, weight: lead.isQuiet ? .regular : .semibold))
                    .foregroundStyle(lead.tone.ink)
                    .lineLimit(2)
                if !lead.detail.isEmpty {
                    LineUnder(text: lead.detail, isVisit: lead.isVisit, color: lead.tone.ink.opacity(underOpacity))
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

    private var chevron: some View {
        Image(systemName: "chevron.down")
            .font(.scaled(IconSize.small, weight: .medium))
            .foregroundStyle(lead.tone.ink)
            .accessibilityHidden(true)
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
