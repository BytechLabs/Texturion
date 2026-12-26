import XCTest
@testable import Loonext

/// The line under a customer's name leads with the same thing on every client:
/// these are the website's and Android's own cases.
final class ConversationLeadTests: XCTestCase {
    private struct Case: Decodable {
        let name: String
        let facts: LeadFacts
        let lead: Lead?
    }

    private func cases() throws -> [Case] {
        var dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        while dir.path != "/" {
            let file = dir.appendingPathComponent("packages/shared/vectors/conversation-lead.json")
            if FileManager.default.fileExists(atPath: file.path) {
                return try JSONDecoder().decode([Case].self, from: Data(contentsOf: file))
            }
            dir = dir.deletingLastPathComponent()
        }
        XCTFail("conversation-lead vectors not found")
        return []
    }

    func testTheLineLeadsWithTheSameThingOnEveryClient() throws {
        let all = try cases()
        XCTAssertGreaterThanOrEqual(all.count, 20)
        for one in all {
            XCTAssertEqual(conversationLead(one.facts), one.lead, one.name)
        }
    }

    func testALongTextAndAPhotoCountForMoreThanAShortText() {
        XCTAssertEqual(linesOf("Ok", hasMedia: false), 3)
        let long = "The kitchen faucet drips too, by the way. Could you look at that?"
        XCTAssertEqual(linesOf(long, hasMedia: false), 5)
        XCTAssertEqual(linesOf("", hasMedia: true), 10)
    }
}
