import XCTest
@testable import Loonext

/// A text that didn't go and was sent again is only the one sent last: these are the
/// website's and Android's own cases.
final class ResentTextsTests: XCTestCase {
    private struct Case: Decodable {
        let name: String
        let messages: [Message]
        let resent: [String: String]
    }

    private func cases() throws -> [Case] {
        var dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        while dir.path != "/" {
            let file = dir.appendingPathComponent("packages/shared/vectors/resent-texts.json")
            if FileManager.default.fileExists(atPath: file.path) {
                return try JSONDecoder().decode([Case].self, from: Data(contentsOf: file))
            }
            dir = dir.deletingLastPathComponent()
        }
        XCTFail("resent-texts vectors not found")
        return []
    }

    func testTheSharedCasesStandForEachOtherTheSameWay() throws {
        let all = try cases()
        XCTAssertGreaterThanOrEqual(all.count, 12)
        for one in all {
            XCTAssertEqual(resentTexts(one.messages), one.resent, one.name)
        }
    }
}
