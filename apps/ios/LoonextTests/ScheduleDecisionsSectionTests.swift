import SwiftUI
import XCTest

@testable import Loonext

private struct Changes: View {
    let decisions: ScheduleDecisions

    var body: some View {
        VStack {
            if !decisions.open.isEmpty { ScheduleDecisionsPanel(decisions: decisions) }
        }
        .task { await decisions.load() }
    }
}

@MainActor
final class ScheduleDecisionsSectionTests: XCTestCase {
    func testCalendarChangesLoadAndAskWhatHappened() async throws {
        let route = "GET /v1/calendar/attention"
        try await keepPictures(
            "calendar changes",
            height: 640,
            answers: [
                route: """
                {"attention":[\(change)]}
                """
            ],
            until: route
        ) { server in
            Changes(
                decisions: ScheduleDecisions(
                    api: AppGraph(sessionStore: signedInStore(), transport: server).forYouApi,
                    companyId: "c1",
                    onChanged: {}
                )
            )
            .padding(18)
            .frame(maxHeight: .infinity, alignment: .top)
            .background(BrandColor.canvas)
        }
    }

    private let change = """
    {"id":"d1","state":"event_removed","provider_condition":"event_removed",
    "allowed_actions":["resolve_event_removed"],
    "task":{"id":"t1","title":"Paint the Harris house, exterior","due_at":null},
    "connection":{"provider":"google","time_zone":"America/Toronto"},
    "ours":null,"theirs":null,"refusal":null}
    """

    private func decisions(_ server: AnsweringServer) -> ScheduleDecisions {
        ScheduleDecisions(
            api: AppGraph(sessionStore: signedInStore(), transport: server).forYouApi, companyId: "c1", onChanged: {}
        )
    }

    private func waitUntilAnswered(_ decisions: ScheduleDecisions) async throws {
        var waits = 0
        while decisions.pendingId != nil, waits < 100 {
            try await Task.sleep(for: .milliseconds(20))
            waits += 1
        }
        XCTAssertNil(decisions.pendingId)
    }

    func testOneTheyAreNotSureAboutIsOutOfTheWay() async throws {
        let server = AnsweringServer([
            "GET /v1/calendar/attention": "{\"attention\":[\(change)]}",
            "POST /v1/calendar/attention/d1/resolve": #"{"outcome":"dismissed"}"#,
        ])
        let decisions = decisions(server)
        await decisions.load()
        let row = try XCTUnwrap(decisions.open.first)
        decisions.resolve(row, action: "not_sure")
        try await waitUntilAnswered(decisions)
        await decisions.load()
        XCTAssertTrue(decisions.open.isEmpty)
    }

    func testAnAnswerThatDoesNotSaveKeepsTheRowAndSaysSo() async throws {
        let server = AnsweringServer(["GET /v1/calendar/attention": "{\"attention\":[\(change)]}"])
        let decisions = decisions(server)
        await decisions.load()
        let row = try XCTUnwrap(decisions.open.first)
        decisions.resolve(row, action: "still_on")
        try await waitUntilAnswered(decisions)
        XCTAssertEqual(decisions.failedId, "d1")
        XCTAssertEqual(decisions.open.map(\.id), ["d1"])
    }

    func testAFailedLoadIsSaidOnlyWithNothingToShow() async throws {
        let server = AnsweringServer([:])
        let decisions = decisions(server)
        await decisions.load()
        XCTAssertTrue(decisions.loadFailed)
        await server.answer("GET /v1/calendar/attention", with: "{\"attention\":[\(change)]}")
        await decisions.load()
        XCTAssertFalse(decisions.loadFailed)
        XCTAssertEqual(decisions.open.count, 1)
    }
}
