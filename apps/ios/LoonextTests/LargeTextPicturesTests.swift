import SwiftUI
import XCTest
@testable import Loonext

/// What stood side by side goes one under the other in large text, so no word is cut or broken.
@MainActor
final class LargeTextPicturesTests: XCTestCase {
    func testTheUnpaidNoticeAndBusinessHours() async throws {
        try await keepPictures("notice and hours in large text", height: 844, locale: MessageLocale.frCA) { _ in
            VStack(spacing: 16) {
                NumberNeedsYouBanner(need: NumberNeed(kind: paymentFailed)) {}
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(toFormState(["mon": DayHours(open: "08:00", close: "17:00"), "wed": DayHours(open: "08:00", close: "17:00")]).prefix(3), id: \.weekday) { day in
                        WeekdayRow(day: .constant(day), enabled: true)
                    }
                }
                .padding(.horizontal, 18)
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .background(BrandColor.canvas)
            .dynamicTypeSize(.accessibility2)
        }
    }

    /// Nobody gets past these two without their button, so they scroll.
    func testTheSecondStepAndAnUpdateThatIsNeeded() async throws {
        try await keepPictures("second step in large text", height: 700, locale: MessageLocale.frCA) { server in
            MfaGateView(graph: AppGraph(sessionStore: signedInStore(), transport: server), enrolmentRequired: true, onSatisfied: {}, onSignOut: {})
                .dynamicTypeSize(.accessibility2)
        }
        try await keepPictures("update needed in large text", height: 700, locale: MessageLocale.frCA) { _ in
            UpdatePrompt(state: UpdateState(requirement: .block, policy: AppReleasePolicy()))
                .dynamicTypeSize(.accessibility2)
        }
    }

    /// A sheet is as tall as what it says, and its buttons go under each other when they must.
    func testSheetsWithTwoButtons() async throws {
        let ask = NotificationAsk()
        try await keepPictures("question about notifications in French", height: 420, locale: MessageLocale.frCA) { _ in
            NotificationPrimerSheet(ask: ask) {}
        }
        try await keepPictures("question about notifications in large text", height: 760, locale: MessageLocale.frCA) { _ in
            NotificationPrimerSheet(ask: ask) {}
                .dynamicTypeSize(.accessibility2)
        }
    }
}
