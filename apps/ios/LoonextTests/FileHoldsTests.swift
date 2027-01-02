import XCTest
@testable import Loonext

/// D349: what a screen found out about a reported file, against what its list says.
@MainActor
final class FileHoldsTests: XCTestCase {
    private func file(heldSince: String? = nil) -> AttachmentSummary {
        AttachmentSummary(id: "f1", content_type: "application/pdf", size_bytes: 193_000, quarantined_at: heldSince)
    }

    func testAReleasedFileStaysReleasedWhileTheListIsOld() {
        let holds = FileHolds()
        let listed = file(heldSince: "2026-07-15T14:00:00Z")
        XCTAssertTrue(holds.isHeld(listed))
        holds.set(listed, isHeld: false)
        XCTAssertFalse(holds.isHeld(listed))
        // Reported again since: the list knows better.
        XCTAssertTrue(holds.isHeld(file(heldSince: "2026-07-15T15:00:00Z")))
    }

    func testAFileThatTurnsOutToBeOnHoldSaysWhy() {
        let holds = FileHolds()
        XCTAssertFalse(holds.isHeld(file()))
        holds.setAndExplain(file())
        XCTAssertTrue(holds.isHeld(file()))
        XCTAssertEqual(holds.asked?.id, "f1")
        XCTAssertTrue(holds.isAsking)
    }
}
