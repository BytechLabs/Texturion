import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class EmergencyReplyOffCardTests: XCTestCase {
    private func company(wentOff: Bool?) throws -> CompanyView {
        let extra = wentOff.map { ",\"emergency_reply_went_off\":\($0)" } ?? ""
        let json = """
        {"id":"c1","name":"Harbour Painting","country":"CA","us_texting_enabled":false,
        "requested_area_code":"416","timezone":"America/Toronto","subscription_status":"active",
        "emergency_effective_message":"Flagged as urgent - the whole team has been alerted now. Do not wait on us. If anyone is in danger, call 911.",
        "created_at":"2026-01-01T00:00:00Z","updated_at":"2026-01-01T00:00:00Z"\(extra)}
        """
        return try JSONDecoder().decode(CompanyView.self, from: Data(json.utf8))
    }

    func testAnOlderServerSaysNothingWentOff() throws {
        XCTAssertFalse(try company(wentOff: nil).emergency_reply_went_off)
        XCTAssertTrue(try company(wentOff: true).emergency_reply_went_off)
    }

    func testTheCardInBothThemes() async throws {
        let told = try company(wentOff: true)
        try await keepPictures("emergency reply is off", height: 420) { _ in card(told) }
    }

    func testTheCardInFrenchWithLargeText() async throws {
        let told = try company(wentOff: true)
        try await keepPictures("emergency reply is off, large text", height: 900, locale: "fr-CA") { _ in
            card(told).environment(\.dynamicTypeSize, .accessibility2)
        }
    }

    private func card(_ company: CompanyView) -> some View {
        VStack {
            EmergencyReplyOffCard(company: company, role: MemberRole.owner, isSaving: false, onAnswer: { _ in })
            Spacer()
        }
        .padding(16)
        .background(BrandColor.canvas)
    }
}
