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
    func testCalendarChangesAreAnsweredOneAtATime() async throws {
        try await picture("calendar changes", "\(moved),\(change)")
        // One that stands alone is already open.
        try await picture("calendar change, two times", moved)
        try await picture("calendar change, removed", change)
    }

    private func picture(_ name: String, _ attention: String) async throws {
        let route = "GET /v1/calendar/attention"
        try await keepPictures(name, height: 640, answers: [route: "{\"attention\":[\(attention)]}"], until: route) { server in
            Changes(decisions: decisions(server))
                .padding(18)
                .frame(maxHeight: .infinity, alignment: .top)
                .background(BrandColor.canvas)
        }
    }

    private let moved = """
    {"id":"d2","state":"conflict","provider_condition":"conflict",
    "allowed_actions":["resolve_conflict"],
    "task":{"id":"t2","title":"Furnace tune-up, Alvarez","due_at":null},
    "connection":{"provider":"google","time_zone":"America/Toronto"},
    "ours":{"title":"Furnace tune-up, Alvarez","start":"2026-10-30T14:00:00Z","end":"2026-10-30T15:30:00Z","time_zone":"America/Toronto"},
    "theirs":{"title":"Furnace tune-up, Alvarez","start":"2026-10-31T16:00:00Z","end":"2026-10-31T17:00:00Z","time_zone":"America/Toronto"},
    "differences":{"start":true,"end":true,"time_zone":false,"title":false,"description":false},"refusal":null}
    """

    private let change = """
    {"id":"d1","state":"event_removed","provider_condition":"event_removed",
    "allowed_actions":["resolve_event_removed"],
    "task":{"id":"t1","title":"Paint the Harris house, exterior","due_at":null},
    "connection":{"provider":"google","time_zone":"America/Toronto"},
    "ours":null,"theirs":null,"refusal":null}
    """

    private func decisions(
        _ server: AnsweringServer, onAnswered: @escaping @MainActor (ScheduleDecision, String) -> Void = { _, _ in }
    ) -> ScheduleDecisions {
        ScheduleDecisions(
            api: AppGraph(sessionStore: signedInStore(), transport: server).forYouApi, companyId: "c1", onAnswered: onAnswered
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

    func testAnAnswerTakesTheRowAwayAndIsPassedOn() async throws {
        let server = AnsweringServer([
            "GET /v1/calendar/attention": "{\"attention\":[\(change)]}",
            "POST /v1/calendar/attention/d1/resolve": #"{"outcome":"cancelled"}"#,
        ])
        var passedOn: [String] = []
        let decisions = decisions(server) { decision, action in passedOn = [decision.task.id, action] }
        await decisions.load()
        let row = try XCTUnwrap(decisions.open.first)
        decisions.resolve(row, action: "cancelled")
        try await waitUntilAnswered(decisions)
        XCTAssertTrue(decisions.open.isEmpty)
        XCTAssertEqual(passedOn, ["t1", "cancelled"])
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
