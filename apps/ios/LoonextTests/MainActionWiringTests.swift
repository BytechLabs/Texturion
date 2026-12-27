import XCTest

@testable import Loonext

/// #732 — every tab's main action is a shared control in its own place.
///
/// Calls "Dial" and Contacts "New contact" go through `.mainAction(`. The inbox's "New
/// message" and Tasks' "New task" are at the end of their header, as `HeaderMainAction(`.
/// None may keep a hand-built circle of its own. A source scan, in the `CancelOneActionTests` idiom,
/// because the property is the SHAPE of four screens and a pure function cannot
/// see it.
final class MainActionWiringTests: XCTestCase {
    /// Tab source file, the catalogue key its action is spoken as, and what draws it.
    private let tabs: [(path: String, key: String, control: String)] = [
        ("Features/Inbox/InboxTab.swift", "inbox.composeAria", "HeaderMainAction("),
        ("Features/Calls/CallsView.swift", "contactsTasks.dialANumber", ".mainAction("),
        ("Features/Tasks/TasksTab.swift", "thread.newTask", "HeaderMainAction("),
        ("Features/Contacts/ContactsTab.swift", "contactsTasks.newContact", ".mainAction("),
    ]

    private func source(_ relative: String) throws -> String {
        var url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent() // LoonextTests
            .deletingLastPathComponent() // ios
            .appendingPathComponent("Loonext")
        for part in relative.split(separator: "/") {
            url = url.appendingPathComponent(String(part))
        }
        guard let text = try? String(contentsOf: url, encoding: .utf8) else {
            throw missingSource(url.path)
        }
        return text.replacingOccurrences(of: "\r\n", with: "\n")
    }

    private func count(of needle: String, in text: String) -> Int {
        text.components(separatedBy: needle).count - 1
    }

    /// The source without its #238 audit fixtures (`…AuditScreen` types and
    /// `…Fixture()` functions), which draw the real header, main action
    /// included, a second time for the accessibility audit.
    private func withoutAuditFixtures(_ text: String) -> String {
        let fixtureStart = #"^(private |fileprivate )?(struct \w+AuditScreen\b|func \w+Fixture\()"#
        var kept: [Substring] = []
        var skipping = false
        for line in text.split(separator: "\n", omittingEmptySubsequences: false) {
            if !skipping, line.range(of: fixtureStart, options: .regularExpression) != nil {
                skipping = true
            }
            if !skipping { kept.append(line) }
            if skipping, line == "}" { skipping = false }
        }
        return kept.joined(separator: "\n")
    }

    /// A `plus` symbol with a 38pt frame within the few lines after it.
    private func drawsPlusIn38ptCircle(_ text: String) -> Bool {
        text.components(separatedBy: "systemName: \"plus\"").dropFirst().contains { after in
            after.prefix(240).contains("frame(width: 38, height: 38)")
        }
    }

    func testEachOfTheFourTabsUsesTheSharedMainActionExactlyOnce() throws {
        for tab in tabs {
            let text = try source(tab.path)
            let drawn = [".mainAction(", "HeaderMainAction("].map { count(of: $0, in: withoutAuditFixtures(text)) }
            XCTAssertEqual(
                drawn, tab.control == ".mainAction(" ? [1, 0] : [0, 1],
                "\(tab.path) must draw its main action with \(tab.control), once"
            )
            XCTAssertTrue(
                text.contains(tab.key),
                "\(tab.path)'s main action must be spoken as \(tab.key)"
            )
        }
    }

    func testNoTabKeepsAHandBuiltCircleForItsMainAction() throws {
        let headerCircle = "frame(width: 44, height: 44)\n"
            + "                    .background(BrandColor.ink, in: Circle())"
        for tab in tabs {
            let text = try source(tab.path)
            XCTAssertFalse(
                text.contains(headerCircle),
                "\(tab.path) still draws its own ink circle in the header"
            )
            // An add circle is a plus in a 38pt frame.
            XCTAssertFalse(
                drawsPlusIn38ptCircle(text),
                "\(tab.path) still draws its own 38pt add circle"
            )
        }
    }

    /// While rows are picked, their bar has the only main action.
    func testPickingRowsPutsTheMainActionAndTheHeadersButtonsAside() throws {
        let lists: [(path: String, mainAction: String, asides: Int)] = [
            // In these two it is one of the header's buttons, which step aside together.
            ("Features/Inbox/InboxTab.swift", "HeaderMainAction(", 1),
            ("Features/Tasks/TasksTab.swift", "HeaderMainAction(", 1),
            // The header's menu, the button that adds a contact from the phone's own,
            // and the "may be here twice" row in the sample the pictures draw.
            ("Features/Contacts/ContactsTab.swift", "isVisible: !isSelecting", 3),
        ]
        for list in lists {
            let text = try source(list.path)
            XCTAssertTrue(text.contains(list.mainAction), "\(list.path) keeps its main action while picking")
            XCTAssertEqual(count(of: ".stepsAside(isPicking:", in: text), list.asides, list.path)
        }
    }

    func testTheSharedButtonIsAnInkCircleOverTheTouchMinimum() throws {
        let text = try source("Theme/MainAction.swift")
        XCTAssertEqual(count(of: "BrandColor.ink, in: Circle()", in: text), 2)
        XCTAssertTrue(text.contains("frame(width: 44, height: 44)"))
        XCTAssertGreaterThanOrEqual(MainAction.size, 44)
        XCTAssertTrue(text.contains("alignment: .bottomTrailing"))
    }

    func testTheShellComposeEntryYieldsToEveryTabThatHasItsOwn() throws {
        let text = try source("Features/Shell/ShellView.swift")
        XCTAssertTrue(
            text.contains("if tab == .forYou {"),
            "the shell's compose button must show on For you only"
        )
    }
}
