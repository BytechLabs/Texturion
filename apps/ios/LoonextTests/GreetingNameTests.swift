import XCTest
@testable import Loonext

/// #309: the server refuses a repeated name, so the suggested one must be free.
final class GreetingNameTests: XCTestCase {
    func testSuggestedNameSkipsTheOnesAlreadyTaken() {
        let taken = ["Greeting", "Greeting 2"].map { VoicemailGreeting(id: $0, name: $0) }
        XCTAssertEqual(freeGreetingName("Greeting", recordings: []), "Greeting")
        XCTAssertEqual(freeGreetingName("Greeting", recordings: taken), "Greeting 3")
    }

    func testPurposeIsSpelledTheWayTheServerReadsIt() {
        XCTAssertEqual(GreetingUse.voicemail.rawValue, "voicemail")
        XCTAssertEqual(GreetingUse.afterHours.rawValue, "after_hours")
    }
}
