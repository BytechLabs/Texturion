import XCTest

@testable import Loonext

/// D332: a hand port of `packages/shared/src/task-name.ts`, run against the
/// names the TypeScript wrote into `packages/shared/vectors/task-name.json`.
final class TaskNameTests: XCTestCase {
    private struct Vector: Decodable {
        let text: String
        let name: String
        let more: Bool
    }

    func testEveryVectorAgrees() throws {
        var dir = URL(fileURLWithPath: #filePath)
        var found: URL?
        while found == nil, dir.path != "/" {
            dir = dir.deletingLastPathComponent()
            let candidate = dir.appendingPathComponent("packages/shared/vectors/task-name.json")
            if FileManager.default.fileExists(atPath: candidate.path) { found = candidate }
        }
        let file = try XCTUnwrap(found, "run node scripts/generate-parity-vectors.mjs")
        let cases = try JSONDecoder().decode([Vector].self, from: Data(contentsOf: file))
        XCTAssertGreaterThan(cases.count, 80, "the vector file shrank")
        for vector in cases {
            XCTAssertEqual(TaskName.fromText(vector.text), vector.name, vector.text)
            XCTAssertEqual(TaskName.saysMore(vector.text, than: vector.name), vector.more, "says more: \(vector.text)")
        }
    }
}
