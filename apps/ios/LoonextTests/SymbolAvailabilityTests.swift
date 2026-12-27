import UIKit
import XCTest

/// A symbol this iOS doesn't have draws as nothing, with no error. Run on iOS 17, this finds
/// an icon that only newer phones have.
final class SymbolAvailabilityTests: XCTestCase {
    @MainActor
    func testThisIOSHasEveryIcon() throws {
        let base = try UiPatternScan.sourceRoot()
        let use = try NSRegularExpression(pattern: #"\bsystem(?:Image|Name):([^\n]*)"#)
        let name = try NSRegularExpression(pattern: #""([a-z0-9]+(?:\.[a-z0-9]+)*)""#)
        var found: Set<String> = []
        let files = try XCTUnwrap(FileManager.default.enumerator(at: base, includingPropertiesForKeys: nil))
        for case let url as URL in files where url.pathExtension == "swift" {
            let text = try String(contentsOf: url, encoding: .utf8)
            for match in use.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
                let line = String(text[Range(match.range(at: 1), in: text)!])
                for hit in name.matches(in: line, range: NSRange(line.startIndex..., in: line)) {
                    found.insert(String(line[Range(hit.range(at: 1), in: line)!]))
                }
            }
        }
        // Words compared on the same line as an icon, not icons.
        found.subtract(["better", "faster"])
        XCTAssertGreaterThan(found.count, 60, "The scan no longer finds the icons.")
        XCTAssertEqual(found.sorted().filter { UIImage(systemName: $0) == nil }, [])
    }
}
