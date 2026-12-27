import XCTest
@testable import Loonext

final class DebouncedTextSaveTests: XCTestCase {
    @MainActor
    func testFlushSavesTheLatestDraftOnce() async {
        let autosave = DebouncedTextSave("old")
        let didWrite = XCTestExpectation(description: "saved the latest edit")
        didWrite.assertForOverFulfill = true
        var writes: [String] = []

        autosave.schedule("first edit") { value in
            writes.append(value)
            return true
        }
        autosave.schedule(" latest edit ") { value in
            writes.append(value)
            didWrite.fulfill()
            return true
        }
        autosave.flush()
        autosave.flush()

        let result = await XCTWaiter.fulfillment(of: [didWrite], timeout: 60)
        XCTAssertEqual(result, .completed)
        XCTAssertEqual(writes, ["latest edit"])
    }

    @MainActor
    func testATextThatDidNotSaveIsKeptForTheNextTry() async {
        let autosave = DebouncedTextSave("old")
        var writes: [String] = []
        var hasSignal = false
        autosave.schedule("gate code 0110") { value in
            writes.append(value)
            return hasSignal
        }

        let first = await autosave.finish()
        XCTAssertFalse(first)
        XCTAssertEqual(writes, ["gate code 0110"])

        hasSignal = true
        let second = await autosave.finish()
        XCTAssertTrue(second)
        XCTAssertEqual(writes, ["gate code 0110", "gate code 0110"])

        let nothingLeft = await autosave.finish()
        XCTAssertTrue(nothingLeft)
        XCTAssertEqual(writes.count, 2)
    }

    @MainActor
    func testFinishingWaitsForTheSaveOnItsWay() async {
        let autosave = DebouncedTextSave("old")
        var writes = 0
        autosave.schedule("new") { _ in
            writes += 1
            try? await Task.sleep(for: .milliseconds(100))
            return false
        }
        autosave.flush()
        try? await Task.sleep(for: .milliseconds(30))
        let isSaved = await autosave.finish()
        XCTAssertFalse(isSaved)
        XCTAssertEqual(writes, 1)
    }

    @MainActor
    func testAFormNamesTheFieldThatDidNotSaveAndTriesTheOthers() async {
        let name = DebouncedTextSave("")
        let notes = DebouncedTextSave("")
        let saves = FormSaves()
        saves.join("name", name)
        saves.join("notes", notes)
        var saved: [String] = []
        name.schedule("Dana") { _ in false }
        notes.schedule("Side door") { value in
            saved.append(value)
            return true
        }

        let unsaved = await saves.finish()
        XCTAssertEqual(unsaved, "name")
        XCTAssertEqual(saved, ["Side door"])

        let lost = XCTestExpectation(description: "said what was lost")
        saves.leave { lost.fulfill() }
        let result = await XCTWaiter.fulfillment(of: [lost], timeout: 60)
        XCTAssertEqual(result, .completed)

        saves.forget()
        let left = await saves.finish()
        XCTAssertNil(left)
    }
}
