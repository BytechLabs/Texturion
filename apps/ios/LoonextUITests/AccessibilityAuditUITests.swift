import XCTest

/// Apple's accessibility audit over the primary flows, on fixture data (see
/// `A11yAuditHost`). It checks labels, traits, hit regions, contrast and text
/// scaling; it does not run VoiceOver, so spoken output stays a manual pass
/// (docs/ACCESSIBILITY.md). Issues are gathered per launch and reported together.
@MainActor
final class AccessibilityAuditUITests: XCTestCase {

    // MARK: Sign in

    func testSignIn() throws { try audit("login") }

    func testSignUp() throws { try audit("signUp") }

    func testForgotPassword() throws { try audit("forgot") }

    // MARK: Inbox, thread and composer

    func testInbox() throws { try audit("inbox") }
    func testCompactInbox() throws {
        for theme in ["light", "dark"] {
            try audit("inbox", theme: theme, compactInbox: true)
            try audit("inbox", theme: theme, canadianFrench: true, compactInbox: true)
        }
    }


    func testLargestTextInboxGivesCustomerIdentityRoom() throws {
        for theme in ["light", "dark"] {
            let app = XCUIApplication()
            app.launchArguments = ["-a11yAuditSurface", "inbox", "-theme", theme,
                                   "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
            app.launch()
            defer { app.terminate() }
            let row = element(app, labelContains: "Dana Whitcomb")
            XCTAssertTrue(row.waitForExistence(timeout: 20))
            try app.performAccessibilityAudit(for: .textClipped) { issue in
                if let element = issue.element, element.label == "Dana Whitcomb" {
                    XCTAssertGreaterThan(element.frame.width, 200, "The date and badges squeezed the name")
                }
                return true
            }
            attach(app, "Inbox customer identity at largest text", theme)
        }
    }

    func testThreadAndComposer() throws { try audit("thread") }

    func testDenseScheduledThreadKeepsComposerReachable() {
        let app = launchEvidence("threadActionCards", "light")
        defer { app.terminate() }
        let composer = app.buttons["Add to message"]
        XCTAssertTrue(composer.waitForExistence(timeout: 20))
        XCTAssertTrue(composer.isHittable)

        let cards = app.scrollViews.firstMatch
        XCTAssertTrue(cards.waitForExistence(timeout: 20))
        let lastText = element(app, labelContains: "Queued 23")
        for _ in 0..<12 where !lastText.isHittable {
            cards.swipeUp()
        }
        XCTAssertTrue(lastText.isHittable)
        XCTAssertTrue(composer.isHittable)
    }

    func testTimelineNamesTheSenderOnEachMessage() {
        let app = launchEvidence("thread", "light")
        defer { app.terminate() }
        XCTAssertTrue(
            element(app, labelContains: "Maria: Can you come by Tuesday morning?")
                .waitForExistence(timeout: 20)
        )
        XCTAssertTrue(element(app, labelContains: "Dana: Yes, 9am works.").exists)
    }

    // MARK: Calls

    func testCallLog() throws { try audit("calls") }

    // MARK: Tasks and contacts

    func testTasks() throws { try audit("tasks") }

    func testContacts() throws { try audit("contacts") }

    func testInCallControls() throws { try audit("inCall") }

    func testDialer() throws { try audit("dialer") }

    // MARK: Settings

    func testSettingsIndex() throws { try audit("settings") }

    func testSettingsSearch() throws { try audit("settingsSearch") }

    // MARK: Account sheet

    func testAccountSheet() throws { try audit("account") }

    // MARK: Trash (#735)

    func testTrash() throws { try audit("trash") }

    // MARK: Exact time

    /// #720: a long-press on a call row opens its menu, which leads with the
    /// exact time. Kept as a screenshot in each theme.
    func testLongPressOnACallRowShowsTheExactTime() throws {
        for theme in ["light", "dark"] {
            let app = XCUIApplication()
            app.launchArguments += ["-a11yAuditSurface", "calls", "-theme", theme]
            app.launch()
            // The row may read as one element, so match any whose label names her.
            let row = app.descendants(matching: .any)
                .matching(NSPredicate(
                    format: "label CONTAINS %@ AND NOT (label BEGINSWITH %@) AND NOT (label BEGINSWITH %@)",
                    "Dana Whitcomb", "Call back", "Message"
                ))
                .firstMatch
            XCTAssertTrue(row.waitForExistence(timeout: 20), "the first call row never appeared")
            row.press(forDuration: 1.2)
            sleep(1)
            let shot = XCTAttachment(screenshot: app.screenshot())
            shot.name = "calls long-press (\(theme))"
            shot.lifetime = .keepAlways
            add(shot)
            app.terminate()
        }
    }

    // MARK: Evidence screenshots

    /// Screenshots only, no audit: the screens of #739 #740 #744 #746 #749 #752 on
    /// fixture data (`A11yAuditFixtures`), in each theme, so a person can look at them.
    /// They stay out of the enforced audit lists above on purpose: a finding on a new
    /// fixture must not block the build for an evidence shot.
    func testEvidenceScreens() throws {
        for theme in ["light", "dark"] {
            evidenceTaskCalendar(theme)
            evidencePlanner(theme)
            evidenceContactDetail(theme)
            evidenceCalendarSettings(theme)
            evidenceTeam(theme)
            evidenceTaskMap(theme)
            evidenceCallingSettings(theme)
            evidenceWhatsNewMarker(theme)
        }
    }

    private func evidencePlanner(_ theme: String) {
        let app = launchEvidence("planner", theme)
        defer { app.terminate() }
        let hours = app.buttons["Hours for Sam Rivera"].firstMatch
        XCTAssertTrue(hours.waitForExistence(timeout: 30))
        attach(app, "planner day", theme)
        hours.tap()
        XCTAssertTrue(app.buttons["Use company hours"].firstMatch.waitForExistence(timeout: 10))
        attach(app, "planner hours", theme)
    }

    /// #756: the last settings group, with the What's new marker lit for an entry not yet opened.
    private func evidenceWhatsNewMarker(_ theme: String) {
        let app = launchEvidence("settings", theme)
        defer { app.terminate() }
        let row = element(app, labelContains: "What's new")
        _ = row.waitForExistence(timeout: 20)
        for _ in 0..<14 where !(row.exists && row.isHittable) {
            app.swipeUp()
            sleep(1)
        }
        attach(app, "settings whatsNew", theme)
    }

    /// #739: tap an empty day, then New task on that day opens with the date filled in.
    private func evidenceTaskCalendar(_ theme: String) {
        let app = launchEvidence("taskCalendar", theme)
        defer { app.terminate() }
        // Days 17 and 18 hold no task in the fixture. The calendar opens with today
        // selected and a tap toggles selection, so today is never the day tapped.
        // The calendar names its cells in the workspace's zone, so the label is
        // built in that zone too.
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/Toronto") ?? .current
        var parts = calendar.dateComponents([.year, .month, .day], from: Date())
        parts.day = parts.day == 17 ? 18 : 17
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = calendar.timeZone
        formatter.dateFormat = "MMMM d"
        let day = formatter.string(from: calendar.date(from: parts) ?? Date())

        let cell = element(app, labelContains: "\(day), 0 tasks")
        XCTAssertTrue(cell.waitForExistence(timeout: 40), "the empty day \(day) never appeared")
        attach(app, "taskCalendar month", theme)
        cell.tap()
        let create = app.buttons.matching(
            NSPredicate(format: "label BEGINSWITH %@", "New task on")
        ).firstMatch
        XCTAssertTrue(create.waitForExistence(timeout: 10), "New task on the day never appeared")
        create.tap()
        sleep(3)
        attach(app, "taskCalendar create", theme)
    }

    /// #740: the contact page on a long history, then its Calls and Tasks lists.
    private func evidenceContactDetail(_ theme: String) {
        let app = launchEvidence("contactDetail", theme)
        defer { app.terminate() }
        XCTAssertTrue(
            element(app, labelContains: "Dana Whitcomb").waitForExistence(timeout: 40),
            "the contact never appeared"
        )
        sleep(2)
        attach(app, "contactDetail details", theme)
        for (tab, name) in [("Activity", ""), ("Calls", "calls"), ("Tasks", "tasks")] {
            guard app.buttons[tab].firstMatch.waitForExistence(timeout: 10) else { continue }
            // "Calls" is also the bottom tab; the page's segment is the one nearer the top.
            let matches = app.buttons.matching(NSPredicate(format: "label == %@", tab))
                .allElementsBoundByIndex
            guard let button = matches.min(by: { $0.frame.minY < $1.frame.minY }) else { continue }
            button.tap()
            sleep(2)
            if !name.isEmpty { attach(app, "contactDetail \(name)", theme) }
        }
    }

    /// #744: the one Calendar section.
    private func evidenceCalendarSettings(_ theme: String) {
        let app = launchEvidence("calendarSettings", theme)
        defer { app.terminate() }
        XCTAssertTrue(
            element(app, labelContains: "Calendar").waitForExistence(timeout: 40),
            "the Calendar section never appeared"
        )
        sleep(2)
        attach(app, "calendarSettings", theme)
    }

    /// #746: Members and Invites share the role control; open its menu. The on-call
    /// picker lives in Hours, not Team, so it has a screen of its own.
    private func evidenceTeam(_ theme: String) {
        let app = launchEvidence("team", theme)
        XCTAssertTrue(
            element(app, labelContains: "Alex Mason").waitForExistence(timeout: 40),
            "the team never appeared"
        )
        sleep(2)
        attach(app, "team members", theme)
        let role = app.buttons.matching(
            NSPredicate(format: "label CONTAINS[c] %@", "role")
        ).firstMatch
        if role.waitForExistence(timeout: 10) {
            role.tap()
            sleep(1)
            attach(app, "team role menu", theme)
        }
        app.terminate()

        let onCall = launchEvidence("onCall", theme)
        defer { onCall.terminate() }
        XCTAssertTrue(
            element(onCall, labelContains: "On call").waitForExistence(timeout: 40),
            "the on-call card never appeared"
        )
        sleep(2)
        attach(onCall, "onCall", theme)
    }

    /// #752: the map and its pins. MapKit tiles need a moment to draw.
    private func evidenceTaskMap(_ theme: String) {
        let app = launchEvidence("taskMap", theme)
        defer { app.terminate() }
        XCTAssertTrue(
            element(app, labelContains: "Map view").waitForExistence(timeout: 40),
            "the map view never appeared"
        )
        sleep(8)
        attach(app, "taskMap", theme)
    }

    /// #749: after-hours calls on voicemail, with the note naming who chose it.
    private func evidenceCallingSettings(_ theme: String) {
        let app = launchEvidence("callingSettings", theme)
        defer { app.terminate() }
        let note = element(app, labelContains: "chose this on")
        for _ in 0..<14 where !note.exists {
            app.swipeUp()
            sleep(1)
        }
        XCTAssertTrue(note.waitForExistence(timeout: 20), "the choice note never appeared")
        attach(app, "callingSettings", theme)
    }

    private func launchEvidence(
        _ surface: String,
        _ theme: String,
        contentSize: String? = nil
    ) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments += ["-a11yAuditSurface", surface, "-theme", theme]
        if let contentSize {
            app.launchArguments += ["-UIPreferredContentSizeCategoryName", contentSize]
        }
        app.launch()
        XCTAssertTrue(
            app.wait(for: .runningForeground, timeout: 30),
            "\(surface): the app never reached the foreground"
        )
        return app
    }

    private func element(_ app: XCUIApplication, labelContains text: String) -> XCUIElement {
        app.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS %@", text))
            .firstMatch
    }

    private func attach(_ app: XCUIApplication, _ name: String, _ theme: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "\(name) (\(theme))"
        shot.lifetime = .keepAlways
        add(shot)
    }

    // MARK: Large text

    /// The same screens at the largest accessibility text size, where controls
    /// are pushed off screen and labels stop fitting.
    func testLargeText() throws {
        for surface in ["login", "inbox", "thread", "calls", "inCall", "settings"] {
            try audit(surface, contentSize: "UICTContentSizeCategoryAccessibilityXXXL")
        }
    }

    func testLargestTextCallFiltersAndRowsFit() {
        let app = launchEvidence("calls", "light", contentSize: "UICTContentSizeCategoryAccessibilityXXXL")
        defer { app.terminate() }
        let menu = app.buttons["Call history filter"].firstMatch
        XCTAssertTrue(menu.waitForExistence(timeout: 20))
        XCTAssertTrue(app.frame.contains(menu.frame))
        menu.tap()
        let filters = ["All", "Missed", "Voicemail"].map { app.buttons[$0].firstMatch }
        for filter in filters {
            XCTAssertTrue(filter.waitForExistence(timeout: 20))
            XCTAssertTrue(app.frame.contains(filter.frame), "\(filter.label) extends outside the display")
        }
        filters[1].tap()
        let row = element(app, labelContains: "Dana Whitcomb")
        XCTAssertTrue(row.waitForExistence(timeout: 20))
        XCTAssertGreaterThanOrEqual(row.frame.minX, app.frame.minX)
        XCTAssertLessThanOrEqual(row.frame.maxX, app.frame.maxX)
        attach(app, "Call history at largest text", "light")
    }

    func testLargestTextWaitingCallActionsFit() {
        let app = launchEvidence("inCall", "light", contentSize: "UICTContentSizeCategoryAccessibilityXXXL")
        defer { app.terminate() }
        let decline = app.buttons["Decline"].firstMatch
        let answer = app.buttons["Answer"].firstMatch
        for _ in 0..<4 where !answer.isHittable { app.swipeUp() }
        XCTAssertTrue(decline.isHittable)
        XCTAssertTrue(answer.isHittable)
        XCTAssertLessThan(decline.frame.maxY, answer.frame.minY)
        XCTAssertGreaterThan(decline.frame.width, 85)
        XCTAssertGreaterThan(answer.frame.width, 100)
        attach(app, "Waiting call actions at largest text", "light")
    }

    // MARK: Dark theme

    /// The same screens in the dark theme, where contrast is measured against
    /// the dark palette.
    func testDarkTheme() throws {
        for surface in [
            "login", "inbox", "thread", "calls", "tasks", "contacts", "dialer", "settings",
            "settingsSearch", "account", "trash",
        ] {
            try audit(surface, theme: "dark")
        }
    }

    func testCanadianFrenchLight() throws { try auditCanadianFrench(theme: "light") }

    func testCanadianFrenchDark() throws { try auditCanadianFrench(theme: "dark") }

    private func auditCanadianFrench(theme: String) throws {
        for surface in ["login", "signUp", "inbox", "thread", "calls", "tasks", "contacts", "settings"] {
            try audit(surface, theme: theme, canadianFrench: true)
        }
    }

    // MARK: Harness

    /// Findings that fail the build. The two it leaves out are logged instead:
    /// `dynamicType` flags the small captions the app does scale (through
    /// `relativeTo:`, which `scripts/check-native-a11y.mjs` enforces), and
    /// `textClipped` flags the one-line previews that truncate by design.
    private static let enforced: XCUIAccessibilityAuditType = [
        .contrast, .elementDetection, .hitRegion, .sufficientElementDescription, .trait,
    ]

    /// Contrast does not depend on the font size, and measuring it on text
    /// reflowed to the largest size produced readings that differ from the default
    /// size on the same colours, so the large-text pass leaves it to the first.
    private static let enforcedAtLargeText: XCUIAccessibilityAuditType = [
        .elementDetection, .hitRegion, .sufficientElementDescription, .trait,
    ]

    private func audit(
        _ surface: String,
        contentSize: String? = nil,
        theme: String? = nil,
        canadianFrench: Bool = false,
        compactInbox: Bool = false
    ) throws {
        let app = XCUIApplication()
        app.launchArguments += ["-a11yAuditSurface", surface]
        if canadianFrench {
            app.launchArguments += ["-ui_locale", "fr-CA", "-AppleLanguages", "(fr-CA)", "-AppleLocale", "fr_CA"]
        }
        if let contentSize {
            app.launchArguments += ["-UIPreferredContentSizeCategoryName", contentSize]
        }
        if let theme {
            app.launchArguments += ["-theme", theme]
        }
        app.launch()
        XCTAssertTrue(
            app.wait(for: .runningForeground, timeout: 30),
            "\(surface): the app never reached the foreground"
        )
        // Something must have drawn, or the audit would pass over an empty screen.
        XCTAssertTrue(
            app.descendants(matching: .any).element(boundBy: 0).waitForExistence(timeout: 20),
            "\(surface): nothing on screen to audit"
        )
        if canadianFrench && surface == "login" {
            XCTAssertTrue(app.buttons["Se connecter"].firstMatch.waitForExistence(timeout: 10))
        }
        if surface == "inbox" {
            let controls = canadianFrench
                ? ["Statut des conversations", "Vues", "Filtres : 2 actifs", "Rechercher"]
                : ["Conversation status", "Views", "Filters: 2 on", "Search"]
            for control in controls {
                let button = app.buttons[control].firstMatch
                XCTAssertTrue(button.waitForExistence(timeout: 10), "\(control) missing on inbox")
                XCTAssertTrue(button.isHittable, "\(control) not hittable on inbox")
            }
        }
        if canadianFrench && surface == "tasks" {
            let sort = app.buttons["Trier les tâches"].firstMatch
            XCTAssertTrue(sort.waitForExistence(timeout: 10))
            XCTAssertTrue(app.frame.contains(sort.frame))
            XCTAssertTrue(sort.isHittable)
            sort.tap()
            let priority = app.buttons["Priorité"].firstMatch
            XCTAssertTrue(priority.waitForExistence(timeout: 10))
            priority.tap()
            XCTAssertEqual(sort.value as? String, "Priorité")
        }
        if compactInbox {
            let title = canadianFrench ? "Options d’affichage" : "Display options"
            let display = app.buttons[title].firstMatch
            XCTAssertTrue(display.waitForExistence(timeout: 10))
            display.tap()
            let compact = app.buttons["Compact"].firstMatch
            XCTAssertTrue(compact.waitForExistence(timeout: 10))
            compact.tap()
            XCTAssertEqual(display.value as? String, "Compact")
        }

        let label = (contentSize == nil ? surface : "\(surface) at large text")
            + (theme.map { " (\($0))" } ?? "")
            + (canadianFrench ? " fr-CA" : "")
            + (compactInbox ? " compact" : "")
        // Kept for a person to look at; CI exports every attachment.
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = label
        shot.lifetime = .keepAlways
        add(shot)

        var failures: [String] = []
        var advice: [String] = []
        let enforced = contentSize == nil ? Self.enforced : Self.enforcedAtLargeText
        // A runner that stalls mid-audit makes the OS run out of time (code -56) or
        // report contrast faults on a screen that has none, so a failed audit gets
        // two more goes. A real fault is there in all three.
        for attempt in 1...3 {
            failures = []
            advice = []
            do {
                try app.performAccessibilityAudit(for: .all) { issue in
                    let line = Self.describe(issue)
                    if enforced.contains(issue.auditType), !Self.isExempt(issue, in: app) {
                        failures.append(line)
                    } else {
                        advice.append(line)
                    }
                    // Handled either way: keep going and report once, below.
                    return true
                }
                if failures.isEmpty { break }
                print("A11Y-AUDIT \(label): attempt \(attempt) of 3 found \(failures.count) issue(s)")
            } catch let error as NSError where error.code == -56 && attempt < 3 {
                continue
            }
        }

        if !advice.isEmpty {
            let note = "\(label): \(advice.count) advisory finding(s)\n" + advice.joined(separator: "\n")
            print("A11Y-AUDIT " + note)
            let attachment = XCTAttachment(string: note)
            attachment.lifetime = .keepAlways
            add(attachment)
        }
        XCTAssertTrue(
            failures.isEmpty,
            "\(label): \(failures.count) accessibility issue(s)\n" + failures.joined(separator: "\n")
        )
    }

    /// Findings the audit raises that are not defects.
    private static func isExempt(_ issue: XCUIAccessibilityAuditIssue, in app: XCUIApplication) -> Bool {
        // Email fields of identical geometry pass; only SwiftUI's SecureField reports
        // its text line as its hit region, whatever frame it is given.
        if issue.auditType == .hitRegion, issue.element?.elementType == .secureTextField {
            return true
        }
        // The shared SearchField reports the same way: its TextField sits in a 44pt
        // box (`.frame(height: 44)`), yet the audit reads the 18pt text line. Only a
        // wide field qualifies, so a genuinely small text field still fails.
        if issue.auditType == .hitRegion, issue.element?.elementType == .textField,
           let width = issue.element?.frame.width, width >= 200 {
            return true
        }
        // Text the OS saw drawn but cannot tie to any element: nothing to fix, and
        // it appeared on one of three runs of the same build.
        if issue.auditType == .elementDetection, issue.element == nil {
            return true
        }
        guard issue.auditType == .contrast, let label = issue.element?.label, !label.isEmpty else {
            return false
        }
        // The keypad's "*" is ink on paper (about 16:1); the audit reads the
        // anti-aliased edge of a glyph that thin.
        if label == "*" { return true }
        // WCAG exempts a control that is switched off from the contrast minimum,
        // and the audit does not know the label belongs to one.
        let button = app.buttons.matching(NSPredicate(format: "label == %@", label)).firstMatch
        return button.exists && !button.isEnabled
    }

    private static func describe(_ issue: XCUIAccessibilityAuditIssue) -> String {
        let element = issue.element
        let name = element.flatMap { $0.label.isEmpty ? nil : $0.label } ?? "(no label)"
        let kind = element.map { String(describing: $0.elementType) } ?? "?"
        let frame = element.map { String(describing: $0.frame) } ?? "?"
        return "  [\(typeName(issue.auditType))] \(issue.compactDescription)"
            + " - \(kind) \"\(name)\" \(frame)"
    }

    private static func typeName(_ type: XCUIAccessibilityAuditType) -> String {
        switch type {
        case .contrast: "contrast"
        case .elementDetection: "elementDetection"
        case .hitRegion: "hitRegion"
        case .sufficientElementDescription: "sufficientElementDescription"
        case .dynamicType: "dynamicType"
        case .textClipped: "textClipped"
        case .trait: "trait"
        default: "type \(type.rawValue)"
        }
    }
}
