import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class ReferralCardTests: XCTestCase {
    private let link = "https://loonext.com/?ref=ABCD2345"

    func testTheCardInBothThemes() async throws {
        try await keepPictures("refer another business", height: 420) { _ in
            VStack {
                ReferralCard(view: ReferralsView(code: "ABCD2345", link: link), onCopied: {})
                Spacer()
            }
            .padding(16)
            .background(BrandColor.canvas)
        }
    }

    func testTheCardOnceTheLinkHasBeenUsed() async throws {
        let view = ReferralsView(
            code: "ABCD2345",
            link: link,
            referrals: [
                ReferralRow(id: "r1", created_at: "2026-11-21T12:00:00Z", stage: "rewarded"),
                ReferralRow(id: "r2", created_at: "2026-12-03T12:00:00Z", stage: "invited"),
            ],
            rewarded_this_year: 1
        )
        try await keepPictures("referrals so far", height: 420) { _ in
            VStack {
                ReferralCard(view: view, onCopied: {})
                Spacer()
            }
            .padding(16)
            .background(BrandColor.canvas)
        }
    }

    func testTheAskInBothThemes() async throws {
        try await keepPictures("ask to refer a business", height: 420) { _ in
            VStack {
                ReferralAskCard(
                    moment: ReferralMoment(ask: true, customers: 37),
                    referrals: ReferralsView(code: "ABCD2345", link: link),
                    onAnswered: {}
                )
                Spacer()
            }
            .padding(16)
            .background(BrandColor.canvas)
        }
    }
}
