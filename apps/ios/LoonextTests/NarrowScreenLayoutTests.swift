import XCTest
@testable import Loonext

/// Words stay whole and in the case we wrote them, on a narrow iPhone and before iOS 26.
final class NarrowScreenLayoutTests: XCTestCase {
    func testSegmentsAreEqualWhileEveryWordFits() {
        XCTAssertEqual(SegmentRow.widths(natural: [60, 70, 50], available: 300), [100, 100, 100])
    }

    func testALongWordTakesRoomFromTheShortOnes() {
        // Timeline, Conversations, Calls and Tasks on a 375-point phone.
        let widths = SegmentRow.widths(natural: [58, 92, 38, 42], available: 322)
        XCTAssertEqual(widths, [81, 115, 61, 65])
    }

    func testSegmentsWrapEquallyWhenTheWordsCannotFit() {
        XCTAssertEqual(SegmentRow.widths(natural: [200, 300], available: 320), [160, 160])
        XCTAssertEqual(SegmentRow.widths(natural: [], available: 320), [])
    }

    /// `Section("Name")` is drawn in capitals before iOS 26, so forms use `Section(heading:)`.
    /// A menu keeps the plain one, which it draws as written.
    func testFormHeadingsAreNotDrawnInCapitals() throws {
        let menus: Set<String> = ["TasksTab.swift", "MoneyLines.swift", "SelectField.swift"]
        let base = try UiPatternScan.sourceRoot()
        let plain = try NSRegularExpression(pattern: #"(?<![.\w])Section\(\s*(?!heading:|\s)"#)
        let files = try XCTUnwrap(FileManager.default.enumerator(at: base, includingPropertiesForKeys: nil))
        var scanned = 0
        var found: [String] = []
        for case let url as URL in files where url.pathExtension == "swift" {
            scanned += 1
            guard !menus.contains(url.lastPathComponent) else { continue }
            let text = try String(contentsOf: url, encoding: .utf8)
            if plain.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil {
                found.append(url.lastPathComponent)
            }
        }
        XCTAssertGreaterThan(scanned, 100, "The scan no longer finds the sources.")
        XCTAssertEqual(found, [])
    }
}
