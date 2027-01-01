import XCTest
@testable import Loonext

final class DebouncedTextSaveTests: XCTestCase {
    @MainActor
    func testFlushSavesTheLatestDraftOnce() async {
        let autosave = DebouncedTextSave("old")
        let didWrite = XCTestExpectation(description: "saved the latest edit")
        didWrite.assertForOverFulfill = true
        var writes: [String] = []

        autosave.schedule("first edit") { value, _ in
            writes.append(value)
            return true
        }
        autosave.schedule(" latest edit ") { value, _ in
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
        autosave.schedule("gate code 0110") { value, _ in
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
    func testEachSaveSaysWhatItWasWrittenOverAndALostOneDoesNotCount() async {
        let autosave = DebouncedTextSave("old")
        var over: [String] = []
        for text in ["one", "two", "three"] {
            autosave.schedule(text) { _, was in
                over.append(was)
                return text != "two"
            }
            _ = await autosave.finish()
        }
        XCTAssertEqual(over, ["old", "one", "one"])
    }

    @MainActor
    func testLeavingAFieldSaysSoOnlyWhenItsTextWasLost() async {
        let autosave = DebouncedTextSave("old")
        var writes: [String] = []
        var hasSignal = false
        autosave.schedule("Back at nine.") { value, _ in
            writes.append(value)
            return hasSignal
        }
        let lost = XCTestExpectation(description: "said what was lost")
        autosave.leave { lost.fulfill() }
        let result = await XCTWaiter.fulfillment(of: [lost], timeout: 60)
        XCTAssertEqual(result, .completed)
        XCTAssertEqual(writes, ["Back at nine."])

        hasSignal = true
        autosave.leave { XCTFail("Nothing was lost") }
        let isSaved = await autosave.finish()
        XCTAssertTrue(isSaved)
        XCTAssertEqual(writes, ["Back at nine.", "Back at nine."])
    }

    /// A screen can't be left from a unit test, so this reads each one that has such a field.
    func testEveryFieldThatSavesByItselfSaysWhatWasLost() throws {
        let root = try UiPatternScan.sourceRoot()
        var screens = 0
        let files = try XCTUnwrap(FileManager.default.enumerator(at: root, includingPropertiesForKeys: nil))
        for case let file as URL in files where file.pathExtension == "swift" {
            let source = UiPatternScan.stripComments(try String(contentsOf: file, encoding: .utf8))
            guard source.contains("@State private var autosave: DebouncedTextSave") else { continue }
            screens += 1
            XCTAssertTrue(
                source.contains("autosave.leave {") || source.contains("saves.join(name, autosave)"),
                "\(file.lastPathComponent) lets go of words it couldn't save without saying so"
            )
        }
        XCTAssertGreaterThan(screens, 0)
    }

    @MainActor
    func testFinishingWaitsForTheSaveOnItsWay() async {
        let autosave = DebouncedTextSave("old")
        var writes = 0
        autosave.schedule("new") { _, _ in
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
        name.schedule("Dana") { _, _ in false }
        notes.schedule("Side door") { value, _ in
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
