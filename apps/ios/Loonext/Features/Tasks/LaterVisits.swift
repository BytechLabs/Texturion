import SwiftUI

/// The visits after the next one, each a line that opens it. A long job stays short until the rest is asked for.
struct LaterVisits: View {
    let visits: [TaskWhen]
    let clock: TaskClock
    /// Nil for somebody who can only read.
    let onOpen: (@MainActor (Date?) -> Void)?

    /// With more visits than this, only the next one and `shownAtFirst` later ones show at first.
    private static let mostShown = 4
    private static let shownAtFirst = 2

    @State private var showsAll = false
    @Environment(\.appLocale) private var appLocale

    private var shown: [TaskWhen] {
        showsAll || visits.count < Self.mostShown ? visits : Array(visits.prefix(Self.shownAtFirst))
    }

    var body: some View {
        ForEach(shown, id: \.at) { visit in
            line(visit)
        }
        if shown.count < visits.count {
            Button { showsAll = true } label: {
                TaskRow(icon: nil) {
                    Text(AppStrings.translate(
                        appLocale, "contactsTasks.showCount", ["count": String(visits.count - shown.count)]
                    ))
                    .foregroundStyle(BrandColor.muted600)
                }
            }
            .buttonStyle(.plain)
        }
    }

    @ViewBuilder
    private func line(_ visit: TaskWhen) -> some View {
        let words = formatWhen(visit, clock: clock, underHeading: false, locale: appLocale).capitalizedFirst
        if let onOpen {
            Button { onOpen(visit.at) } label: {
                TaskRow(icon: nil) { Text(words) }
            }
            .buttonStyle(.plain)
        } else {
            TaskRow(icon: nil) { Text(words) }
        }
    }
}
