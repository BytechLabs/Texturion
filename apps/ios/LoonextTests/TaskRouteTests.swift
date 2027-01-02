import XCTest
@testable import Loonext

final class TaskRouteTests: XCTestCase {
    private func task(_ street: String?, _ city: String? = nil) -> TaskItem {
        TaskItem(
            id: "t1",
            company_id: "c1",
            message_id: nil,
            conversation_id: nil,
            title: "Service the furnace",
            description: "",
            assigned_user_id: nil,
            due_at: nil,
            created_by_user_id: "u1",
            created_at: "2026-12-01T00:00:00Z",
            updated_at: "2026-12-01T00:00:00Z",
            done: false,
            status: "open",
            contact: nil,
            attachment_count: nil,
            addr_street: street,
            addr_city: city
        )
    }

    private func query(_ stops: [String]) throws -> [URLQueryItem] {
        let url = try XCTUnwrap(routeURL(stops))
        XCTAssertEqual(url.host, "maps.apple.com")
        return try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems)
    }

    private func values(_ name: String, in query: [URLQueryItem]) -> [String?] {
        query.filter { $0.name == name }.map(\.value)
    }

    func testItStopsOnceAtEachAddressInTheListsOrder() {
        let stops = routeStops([
            task("9 Mill Rd", "Napa"), task(nil, "Napa"), task(" "), task("88 Alder St"), task("9 Mill Rd", "Napa"),
        ])
        XCTAssertEqual(stops, ["9 Mill Rd, Napa", "88 Alder St"])
    }

    func testItLeavesOutTheDoorAColleagueGoesTo() {
        var colleagues = task("88 Alder St")
        colleagues.teammate_visit = TeammateVisit(name: "Dana", starts_at: "2026-12-28T16:00:00Z")
        XCTAssertEqual(routeStops([task("9 Mill Rd"), colleagues]), ["9 Mill Rd"])
    }

    func testItEndsAtTheLastStopAndPassesThroughTheOthers() throws {
        let one = try query(["9 Mill Rd"])
        XCTAssertEqual(values("destination", in: one), ["9 Mill Rd"])
        XCTAssertEqual(values("waypoint", in: one), [])

        let three = try query(["1 A St", "2 B St", "3 C St"])
        XCTAssertEqual(values("waypoint", in: three), ["1 A St", "2 B St"])
        XCTAssertEqual(values("destination", in: three), ["3 C St"])
    }

    func testItKeepsToTheMostStopsARouteOpensWith() throws {
        let long = try query((1 ... 12).map { "\($0) Main St" })
        XCTAssertEqual(values("destination", in: long), ["\(maxRouteStops) Main St"])
        XCTAssertEqual(values("waypoint", in: long).count, maxRouteStops - 1)
    }

    func testNoAddressesMeansNoRoute() {
        XCTAssertNil(routeURL([]))
    }
}
