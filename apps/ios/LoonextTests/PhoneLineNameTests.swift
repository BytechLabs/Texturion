import XCTest

@testable import Loonext

/// How the workspace's own number is written, in the list of numbers and in the inbox's menu.
final class PhoneLineNameTests: XCTestCase {
    private func line(_ label: String, number: String = #""+14155560100""#, status: String = "active") throws
        -> PhoneNumberSummary
    {
        let json = """
        {"id":"n1","label":\(label),"status":"\(status)","country":"US","number_e164":\(number),
         "created_at":"2026-07-01T00:00:00Z"}
        """
        return try JSONDecoder().decode(PhoneNumberSummary.self, from: Data(json.utf8))
    }

    func testANumberIsNamedOnlyOnceSomebodyNamesIt() throws {
        XCTAssertEqual(phoneLineName(try line(#""Main office""#)), "Main office, (415) 556-0100")
        XCTAssertEqual(phoneLineName(try line("null")), "(415) 556-0100")
        XCTAssertEqual(phoneLineName(try line(#"" ""#)), "(415) 556-0100")
    }

    func testOnlyANumberThatWorksCounts() throws {
        let lines = [
            try line("null"), try line("null", number: "null"), try line("null", status: "provisioning"),
        ]
        XCTAssertEqual(accessiblePhoneLines(lines).count, 1)
    }
}
