import XCTest
@testable import Loonext

/// Who told the customer they are coming is read the same on every client (D245):
/// these are the website's and Android's own cases.
final class OnTheWayTests: XCTestCase {
    private func cases() throws -> [[String: Any]] {
        var dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        while dir.path != "/" {
            let file = dir.appendingPathComponent("packages/shared/vectors/on-the-way.json")
            if FileManager.default.fileExists(atPath: file.path) {
                let all = try JSONSerialization.jsonObject(with: Data(contentsOf: file))
                return try XCTUnwrap(all as? [[String: Any]])
            }
            dir = dir.deletingLastPathComponent()
        }
        XCTFail("on-the-way vectors not found")
        return []
    }

    private func message(_ text: [String: Any], _ index: Int) throws -> Message {
        var whole = text
        whole["id"] = "m\(index)"
        whole["conversation_id"] = "c1"
        return try JSONDecoder().decode(Message.self, from: JSONSerialization.data(withJSONObject: whole))
    }

    func testTheSamePersonIsOnTheWayOnEveryClient() throws {
        let all = try cases()
        XCTAssertGreaterThanOrEqual(all.count, 9)
        for one in all {
            let name = one["name"] as? String ?? ""
            let texts = try XCTUnwrap(one["texts"] as? [[String: Any]]).enumerated().map { try message($0.element, $0.offset) }
            let now = try XCTUnwrap(parseWireTimestamp(one["now"] as? String ?? ""))
            let found = OnMyWay.onTheWay(texts, now: now)
            let way = one["way"] as? [String: Any]
            XCTAssertEqual(found?.by, way?["by"] as? String, name)
            XCTAssertEqual(found?.isDriving, way?["driving"] as? Bool, name)
            let there = (way?["there_at"] as? String).flatMap { parseWireTimestamp($0) }
            XCTAssertEqual(found?.thereAt, there, name)
        }
    }
}
