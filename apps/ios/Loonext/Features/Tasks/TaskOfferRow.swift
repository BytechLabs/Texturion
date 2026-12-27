import SwiftUI

/// Where the visit goes on a task: the times its customer can pick from, or the one they picked (D277).
struct TaskOfferRow: View {
    let offer: VisitOffer
    let clock: TaskClock
    let isBusy: Bool
    /// Off for somebody who can only read.
    let canChange: Bool
    let onBook: @MainActor () -> Void
    let onStop: @MainActor () -> Void

    @State private var isStopping = false
    @Environment(\.appLocale) private var appLocale

    private func text(_ key: String) -> String { AppStrings.translate(appLocale, key) }

    private var isPicked: Bool { offer.pickedTime != nil }

    var body: some View {
        TaskRowWithActions {
            TaskRow(icon: isPicked ? "calendar.badge.clock" : "hourglass") {
                VStack(alignment: .leading, spacing: 2) {
                    Text(offer.line(clock: clock, locale: appLocale))
                    if isPicked {
                        if offer.clash { PlannerWarningRow(text: text("contactsTasks.offerBusy")) }
                    } else {
                        Text(offer.timesLine(clock: clock, locale: appLocale))
                            .font(.golos(13))
                            .foregroundStyle(BrandColor.muted600)
                    }
                }
            }
        } actions: {
            // Not free then: "Book a time" below it has other times and other people.
            if isPicked, canChange, !offer.clash {
                Button(text("contactsTasks.offerBook")) { onBook() }
                    .buttonStyle(.filled)
                    .controlSize(.small)
                    .disabled(isBusy)
            } else if !isPicked, canChange {
                TaskRowIconButton(title: text("contactsTasks.offerStop"), icon: "xmark") { isStopping = true }
                    .disabled(isBusy)
            }
        }
        .confirmDialog(
            text("contactsTasks.offerStopTitle"),
            isPresented: $isStopping,
            message: text("contactsTasks.offerStopDetail"),
            confirmLabel: text("contactsTasks.offerStop")
        ) { onStop() }
    }
}
