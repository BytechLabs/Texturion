import XCTest

@testable import Loonext

/// Android's twin of these checks is in `AppStringsTest.kt`.
final class RecordMenuStringsTests: XCTestCase {
    func testTheDeleteRefusalDoesNotPromiseTheCreatorCanDelete() {
        // Since #691 a member is refused even on a task they created; only an admin or the owner deletes.
        let english = AppStrings.translate(MessageLocale.en, "contactsTasks.deleteForbidden")
        let french = AppStrings.translate(MessageLocale.frCA, "contactsTasks.deleteForbidden")
        XCTAssertFalse(english.contains("creator"), "EN still names the creator: \(english)")
        XCTAssertTrue(english.contains("admin"), "EN does not name the admin: \(english)")
        XCTAssertFalse(french.contains("créateur"), "FR still names the creator: \(french)")
        XCTAssertTrue(french.contains("administrateur"), "FR does not name the admin: \(french)")
    }
}
