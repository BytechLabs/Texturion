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
