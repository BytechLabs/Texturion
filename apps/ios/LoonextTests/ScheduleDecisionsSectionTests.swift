import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class ScheduleDecisionsSectionTests: XCTestCase {
    func testCalendarChangesLoadAndAskWhatHappened() async throws {
        let route = "GET /v1/calendar/attention"
        try await keepPictures(
            "calendar changes",
            height: 640,
            answers: [
                route: """
                {"attention":[{"id":"d1","state":"event_removed","provider_condition":"event_removed",
                "allowed_actions":["resolve_event_removed"],
                "task":{"id":"t1","title":"Paint the Harris house, exterior","due_at":null},
                "connection":{"provider":"google","time_zone":"America/Toronto"},
                "ours":null,"theirs":null,"refusal":null}]}
                """
            ],
            until: route
        ) { server in
            ScheduleDecisionsSection(
                api: AppGraph(sessionStore: signedInStore(), transport: server).forYouApi,
                companyId: "c1",
                refreshKey: 0,
                onChanged: {},
                onShown: { _ in }
            )
            .padding(18)
            .frame(maxHeight: .infinity, alignment: .top)
            .background(BrandColor.canvas)
        }
    }
}
