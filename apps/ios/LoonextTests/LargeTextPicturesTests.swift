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
}
