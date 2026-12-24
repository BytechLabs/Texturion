import XCTest
@testable import Loonext

/// The cases of the web's `task-address.test.ts`.
final class TaskAddressTests: XCTestCase {
    func testAnAddressTypedOnOneLineIsReadIntoItsParts() {
        let cases: [(String, AddressFieldValues)] = [
            ("14 Birch Lane", AddressFieldValues(street: "14 Birch Lane")),
            ("14 Birch Lane, Napa", AddressFieldValues(street: "14 Birch Lane", city: "Napa")),
            (
                "14 Birch Lane, Napa, CA 94559",
                AddressFieldValues(street: "14 Birch Lane", city: "Napa", state: "CA", postalCode: "94559")
            ),
            (
                "14 Birch Lane, Napa CA 94559",
                AddressFieldValues(street: "14 Birch Lane", city: "Napa", state: "CA", postalCode: "94559")
            ),
            (
                "88 Alder St, Apt 4B, Toronto, ON M5V 2T6, Canada",
                AddressFieldValues(
                    street: "88 Alder St", unit: "Apt 4B", city: "Toronto", state: "ON",
                    postalCode: "M5V 2T6", country: "Canada"
                )
            ),
            (
                "12 rue Principale, bureau 3, Montréal, Québec H2X 1Y4",
                AddressFieldValues(
                    street: "12 rue Principale", unit: "bureau 3", city: "Montréal", state: "Québec",
                    postalCode: "H2X 1Y4"
                )
            ),
            (
                "1 Main St, Washington, DC 20001",
                AddressFieldValues(street: "1 Main St", city: "Washington", state: "DC", postalCode: "20001")
            ),
            ("5 Fifth Ave, New York", AddressFieldValues(street: "5 Fifth Ave", city: "New York")),
            ("Gate 3, 88 Alder St, Napa", AddressFieldValues(street: "Gate 3, 88 Alder St", city: "Napa")),
            ("14 Birch Lane\nNapa, CA", AddressFieldValues(street: "14 Birch Lane", city: "Napa", state: "CA")),
        ]
        for (line, parts) in cases {
            XCTAssertEqual(readAddress(line), parts, line)
        }
    }

    func testABlankLineIsNoAddress() {
        XCTAssertNil(readAddress(" , "))
        XCTAssertNil(readAddress(""))
        XCTAssertEqual(addressLine(AddressFieldValues()), "")
    }

    func testAnAddressReadsBackAsItIsShown() throws {
        for line in ["14 Birch Lane, Napa, CA 94559", "88 Alder St, Apt 4B, Toronto, ON M5V 2T6, Canada"] {
            XCTAssertEqual(addressLine(try XCTUnwrap(readAddress(line))), line)
        }
    }
}
