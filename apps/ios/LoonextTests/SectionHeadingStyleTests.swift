import SwiftUI
import XCTest
@testable import Loonext

/// #731: a settings group heading must not look like the rows under it. Web
/// pins this with `GROUP_HEADING_CLASS` (12px, semibold, muted) against
/// `NAV_LINK_CLASS` (14px, medium, ink); this pins the phone's heading against a
/// row's title. Mirrors `SectionHeadingStyleTest.kt`.
final class SectionHeadingStyleTests: XCTestCase {
    func testAHeadingIsSmallerThanARowTitle() {
        XCTAssertLessThan(SectionHeadingStyle.size, SettingsRowStyle.titleSize)
        XCTAssertEqual(SectionHeadingStyle.size, 12.5)
    }

    func testNoWordsAreStoredInCapitals() {
        // An example of a keyword a customer texts.
        let keywords: Set = ["settings.emergencyAddWordPlaceholder"]
        let shouted = (Array(AppStrings.en) + Array(AppStrings.frCA)).filter { key, words in
            !keywords.contains(key)
                && words.filter(\.isLetter).count > 5
                && words == words.uppercased()
        }
        XCTAssertEqual(shouted.map { "\($0.key): \($0.value)" }, [])
    }
}
