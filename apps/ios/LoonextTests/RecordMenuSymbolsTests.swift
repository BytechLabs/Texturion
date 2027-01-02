import Foundation
import XCTest

@testable import Loonext

/// Three dots stand for "more", so no single action may wear them.
final class RecordMenuSymbolsTests: XCTestCase {
    func testEveryActionHasASignOfItsOwn() throws {
        // A note is a sentence, with nothing to press.
        let notes: Set = ["carrier-stop"]
        let ids = try idsInTheSource().subtracting(notes)
        XCTAssertTrue(ids.isSuperset(of: ["plan-late", "remove-customer", "edit"]), "found only \(ids.sorted())")
        XCTAssertEqual(ids.filter { recordActionSymbol($0) == recordActionSymbol("unknown") }.sorted(), [])
    }

    /// The names in every `…ActionId`, and those written straight into a `RecordAction`.
    private func idsInTheSource() throws -> Set<String> {
        let app = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Loonext")
        let walker = try XCTUnwrap(FileManager.default.enumerator(at: app, includingPropertiesForKeys: nil))
        var ids = Set<String>()
        for case let file as URL in walker where file.pathExtension == "swift" {
            let source = try String(contentsOf: file, encoding: .utf8)
            for list in source.matches(of: /enum \w*ActionId\b[^{]*\{([^}]*)\}/) {
                ids.formUnion(list.output.1.matches(of: /static let \w+ = "([^"]+)"/).map { String($0.output.1) })
            }
            ids.formUnion(source.matches(of: /RecordAction\(\s*id: "([^"]+)"/).map { String($0.output.1) })
        }
        return ids
    }
}
