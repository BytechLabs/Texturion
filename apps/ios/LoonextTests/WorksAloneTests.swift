import SwiftUI
import XCTest

@testable import Loonext

/// Somebody who works alone never reads about a crew, and is never offered to give work
/// away (D336). A second person brings all of it back. Mirrors Android's `WorksAloneTest.kt`.
@MainActor
final class WorksAloneTests: XCTestCase {
    private func person(_ id: String, left: Bool = false) -> Member {
        Member(
            id: "mem-\(id)", user_id: id, role: "owner",
            deactivated_at: left ? "2026-07-02T12:00:00Z" : nil, created_at: "2026-06-02T12:00:00Z", display_name: id
        )
    }

    func testNobodyCountsAsACrewUntilTheNamesAreHereAndSomebodyWhoLeftDoesNot() {
        XCTAssertTrue([Member]().hasTeammates)
        XCTAssertFalse([person("dana")].hasTeammates)
        XCTAssertFalse([person("dana"), person("sam", left: true)].hasTeammates)
        XCTAssertTrue([person("dana"), person("sam")].hasTeammates)
    }

    func testAConversationIsOnlyAssignedWhereThereIsSomebodyToAssign() {
        var input = ConversationActionsInput(
            unread: false, closed: false, waiting: false, urgent: false, pinned: false, hasReminder: false, muted: false,
            followed: false, hears: true, spam: false, blocked: nil, optOut: nil, viewer: RecordViewer(role: MemberRole.owner),
            surface: ConversationSurface(canOpen: false, hasCatchUp: false)
        )
        XCTAssertTrue(conversationActions(input).visibleIds.contains("assign"))
        input.hasTeammates = false
        XCTAssertFalse(conversationActions(input).visibleIds.contains("assign"))
    }

    func testArrangingForYouHasNoListOfTasksNobodyHas() {
        let stored = DashboardLayout(panels: ["unassigned", "tasks"].map {
            DashboardLayoutEntry(id: $0, size: DashboardLayouts.line)
        })
        func page(hasTeammates: Bool) -> PageArrangement {
            PageArrangement(
                stored: stored, hidden: [], locale: "en", hasTeammates: hasTeammates,
                saveLayout: { _, _ in }, saveHidden: { _ in }
            )
        }
        XCTAssertEqual(page(hasTeammates: false).shown.map(\.id), ["tasks"])
        XCTAssertFalse(page(hasTeammates: false).notShown.contains("unassigned"))
        XCTAssertEqual(page(hasTeammates: true).shown.map(\.id), ["unassigned", "tasks"])
    }

    /// The inbox's filter asks for nobody, and the settings have no part for the crew.
    func testTheFilterAndTheSettingsLeaveTheCrewOut() async throws {
        let answers = [
            "GET /v1/members": """
            {"data":[{"id":"m1","user_id":"u1","role":"owner","deactivated_at":null,"created_at":"2026-01-01T00:00:00Z",
            "display_name":"Jo"}],"next_cursor":null}
            """,
            "GET /v1/tags": ##"{"data":[{"id":"g1","name":"Scheduled","color":"#15803D"}],"next_cursor":null}"##,
            "GET /v1/notification-prefs": #"{"email_enabled":true,"push_enabled":true}"#,
            "GET /v1/on-call": #"{"data":[]}"#,
        ]
        try await keepPictures(
            "filter alone", height: 560, answers: answers, until: "GET /v1/tags", settle: .seconds(1)
        ) { server in
            let inbox = InboxController(
                api: AppGraph(sessionStore: signedInStore(), transport: server).api, companyId: "c1", meUserId: "u1"
            )
            InboxFilterSheet(controller: inbox, meUserId: "u1", lines: []).onAppear { inbox.start() }
        }
        let company = try XCTUnwrap(A11yFixtureData.me().company)
        try await keepPictures(
            "notification settings alone", height: 844, answers: answers, until: "GET /v1/members", settle: .seconds(1)
        ) { server in
            let store = signedInStore()
            let graph = AppGraph(sessionStore: store, transport: server)
            let scope = SettingsScope(
                graph: graph,
                repo: SettingsRepository(api: graph.api, sessionStore: store),
                companyId: "c1",
                me: Me(user_id: "u1", display_name: "Jo Painter", memberships: [], email_state: nil, company: nil),
                role: MemberRole.owner,
                showMessage: { _ in }
            )
            ScrollView {
                NotificationsSectionView(scope: scope, company: company, onCompanyUpdated: { _ in })
            }
            .background(BrandColor.canvas)
        }
    }

    func testANoteHasNoNameAndItsBoxSaysWhoDoesNotSeeIt() async throws {
        let note = try JSONDecoder().decode(Message.self, from: Data("""
        {"id":"m1","conversation_id":"c1","direction":"note","body":"Filter is behind the grey door.",
        "created_at":"2026-12-21T10:00:00Z","sent_by_user_id":"u1"}
        """.utf8))
        for (name, locale) in [("note alone", MessageLocale.en), ("note french", MessageLocale.frCA)] {
            let writing = ComposerState(draftKey: "alone", drafts: ComposerDrafts())
            writing.mode = .note
            try await keepPictures(name, height: 260, locale: locale) { _ in
                VStack(spacing: 0) {
                    MessageBubble(
                        message: note,
                        authorName: "Jo Painter",
                        ownNote: true,
                        onOpenFile: { _ in },
                        mintAttachmentUrl: { _, _ in "" },
                        actions: MessageBubbleActions(
                            onToggleDone: {}, onTogglePin: {}, onRetry: {}, onMakeTask: {}, onCopied: {},
                            onOpenTask: { _ in }, onAddFiles: { _ in }, onDeleteFile: { _ in }
                        )
                    )
                    Spacer()
                    ThreadComposerView(
                        state: writing,
                        noteOnly: false,
                        hasTeammates: false,
                        banner: nil,
                        contactName: "Maria Lopez",
                        businessName: "Harbour Painting",
                        loadTemplates: { [] },
                        onSendText: { _, _, _, _ in true },
                        onSaveNote: { _, _, _, _ in },
                        onNotice: { _ in }
                    )
                }
                .padding(.top, 16)
                .background(BrandColor.talk)
            }
        }
    }
}
