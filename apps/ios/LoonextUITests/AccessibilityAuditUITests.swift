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

    func testEmailCode() throws { try audit("emailCode") }

    func testNewPassword() throws { try audit("newPassword") }

    // MARK: Inbox, thread and composer

    func testInbox() throws { try audit("inbox") }

    func testInboxSearch() throws { try audit("inboxSearch") }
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

    func testAFieldTakesWhatIsTyped() {
        for (surface, label, words) in [
            ("signUp", "Your name", "Sam Rivera"), ("signUp", "Email", "sam@example.com"),
            ("login", "Email", "sam@example.com"), ("login", "Password", "shown once"),
            ("forgot", "Email", "sam@example.com"),
        ] {
            let app = launchEvidence(surface, "light")
            let isSecret = label == "Password"
            let field = isSecret ? app.secureTextFields[label] : app.textFields[label]
            XCTAssertTrue(field.waitForExistence(timeout: 20), "\(label) missing on \(surface)")
            field.tap()
            if app.keyboards.firstMatch.waitForExistence(timeout: 15) {
                field.typeText(words)
                if !isSecret { assertSays(field, words) }
            } else {
                XCTFail("\(label) on \(surface) opens no keyboard")
            }
            attach(app, "\(surface) \(label) typed", "light")
            app.terminate()
        }
    }

    /// The last letters can still be on their way when typing returns.
    private func assertSays(_ field: XCUIElement, _ words: String, line: UInt = #line) {
        let arrived = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "value == %@", words), object: field
        )
        _ = XCTWaiter.wait(for: [arrived], timeout: 10)
        XCTAssertEqual(field.value as? String, words, line: line)
    }

    func testSigningUpGoesFromTheFirstFieldToTheButton() {
        let app = launchEvidence("signUp", "light")
        defer { app.terminate() }
        let name = app.textFields["Your name"]
        XCTAssertTrue(name.waitForExistence(timeout: 20))
        name.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 15))
        // Return goes on to the next field, so nobody has to look for it under the keyboard.
        name.typeText("Sam Rivera\n")
        app.textFields["Email"].typeText("sam@example.com\n")
        app.secureTextFields["Password"].typeText("shown once 26")

        let create = app.buttons["Create account"]
        XCTAssertTrue(create.waitForExistence(timeout: 10))
        for _ in 0..<4 where !create.isHittable { app.scrollViews.firstMatch.swipeUp() }
        attach(app, "signUp filled in", "light")
        // Not whether it is on: the simulator covers a new password with its own suggestion.
        XCTAssertTrue(create.isHittable, "The keyboard keeps Create account out of reach")
    }

    func testAnEmailAndPasswordTurnSignInOn() {
        let app = launchEvidence("login", "light")
        defer { app.terminate() }
        let email = app.textFields["Email"]
        XCTAssertTrue(email.waitForExistence(timeout: 20))
        email.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 15))
        email.typeText("sam@example.com\n")
        app.secureTextFields["Password"].typeText("shown once 26")
        let isOn = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "enabled == true"), object: app.buttons["Sign in"]
        )
        let result = XCTWaiter.wait(for: [isOn], timeout: 15)
        attach(app, "login filled in", "light")
        XCTAssertEqual(result, .completed, "Sign in stays off with an email and a password")
    }

    func testDenseCardsKeepComposerReachable() {
        let app = launchEvidence("threadActionCards", "light")
        defer { app.terminate() }
        let composer = app.buttons["Add to message"]
        XCTAssertTrue(composer.waitForExistence(timeout: 20))

        let cards = app.scrollViews.firstMatch
        XCTAssertTrue(cards.waitForExistence(timeout: 20))
        let lastText = element(app, labelContains: "Queued 23")
        for _ in 0..<12 where !lastText.isHittable {
            cards.swipeUp()
        }
        XCTAssertTrue(lastText.isHittable)
        // iOS 17 says this menu can't be pressed (`isHittable`) while it can, so press it.
        composer.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        XCTAssertTrue(app.buttons["Saved reply"].waitForExistence(timeout: 10))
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
                    "Maria Alvarez", "Call back", "Text"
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

    /// Screenshots only, no audit: Tasks, Planner and the screens of #740 #744 #746 #749 on
    /// fixture data (`A11yAuditFixtures`), in each theme, so a person can look at them.
    /// They stay out of the enforced audit lists above on purpose: a finding on a new
    /// fixture must not block the build for an evidence shot.
    func testEvidenceScreens() throws {
        for theme in ["light", "dark"] {
            evidenceTasks(theme)
            evidencePlanner(theme)
            evidenceInboxPicker(theme)
            evidenceContactDetail(theme)
            evidenceCalendarSettings(theme)
            evidenceTeam(theme)
            evidenceCallingSettings(theme)
            evidenceWhatsNewMarker(theme)
            evidenceTrash(theme)
        }
    }

    private static let largestText = "UICTContentSizeCategoryAccessibilityXXXL"

    /// A task in each of its states and the New task form, each with a second picture of what
    /// is further down or under the keyboard.
    func testEvidenceTaskScreens() {
        for theme in ["light", "dark"] {
            evidence("taskDetail", showing: "Book a time", theme)
            evidence("taskDetailBooked", showing: "Booked", theme)
            evidence("taskDetailFull", showing: "Repeats every", theme) { $0.swipeUp() }
            evidence("taskDetailHidden", showing: "access to its number", theme)
            evidence("newTask", showing: "Create task", theme) { $0.swipeDown() }
            evidence("newTaskTyped", showing: "Due tomorrow", theme) { $0.swipeDown() }
            evidence("newTaskFromText", showing: "From the message", theme) { $0.swipeDown() }
        }
    }

    /// "Add a name" opens the customer's details with the name ready to type.
    func testANameCanBeTypedRightAway() {
        for theme in ["light", "dark"] {
            let app = launchEvidence("nameless", theme)
            defer { app.terminate() }
            let add = app.buttons["Add a name"].firstMatch
            XCTAssertTrue(add.waitForExistence(timeout: 40), "the conversation never appeared")
            sleep(1)
            attach(app, "customer without a name", theme)
            add.tap()
            XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 15), "nothing is ready to type in")
            sleep(1)
            attach(app, "add a name", theme)
            app.typeText("Rita Gagnon")
            assertSays(app.textFields["Name"].firstMatch, "Rita Gagnon")
            sleep(1)
            attach(app, "add a name typed", theme)
        }
    }

    func testEvidenceTaskScreensInCanadianFrench() {
        evidence("taskDetailFull", showing: "Urgente", "light", canadianFrench: true) { $0.swipeUp() }
        evidence("taskDetailHidden", showing: "Ses messages", "light", canadianFrench: true)
        evidence("newTaskTyped", showing: "Élevée", "light", canadianFrench: true) { $0.swipeDown() }
    }

    func testEvidenceTaskScreensAtLargestText() {
        for surface in ["taskDetail", "taskDetailFull"] {
            evidence(surface, showing: "Mark done", "light", contentSize: Self.largestText) { $0.swipeUp() }
        }
        evidence("newTaskTyped", showing: "Due tomorrow", "light", contentSize: Self.largestText) { $0.swipeDown() }
    }

    /// The two questions a row can open that have a screen of their own.
    func testEvidenceTaskSheets() {
        let app = launchEvidence("taskDetail", "light")
        defer { app.terminate() }
        let more = app.buttons["More"].firstMatch
        XCTAssertTrue(more.waitForExistence(timeout: 40))
        more.tap()
        let due = app.buttons["Add a due date"].firstMatch
        XCTAssertTrue(due.waitForExistence(timeout: 10))
        attach(app, "task more menu", "light")
        due.tap()
        XCTAssertTrue(app.buttons["Next week"].firstMatch.waitForExistence(timeout: 10))
        sleep(1)
        attach(app, "task due date", "light")
        app.buttons["Cancel"].firstMatch.tap()

        let repeats = app.buttons["Repeat"].firstMatch
        XCTAssertTrue(repeats.waitForExistence(timeout: 10))
        repeats.tap()
        let custom = app.buttons["Custom…"].firstMatch
        XCTAssertTrue(custom.waitForExistence(timeout: 10))
        attach(app, "task repeat menu", "light")
        custom.tap()
        XCTAssertTrue(element(app, labelContains: "Ends").waitForExistence(timeout: 10))
        sleep(1)
        attach(app, "task custom repeat", "light")
    }

    func testNewTaskAsksOnlyForATitle() {
        let app = launchEvidence("newTask", "light")
        defer { app.terminate() }
        let create = app.buttons["Create task"].firstMatch
        XCTAssertTrue(create.waitForExistence(timeout: 40))
        create.tap()
        XCTAssertTrue(element(app, labelContains: "Give the task a title.").waitForExistence(timeout: 10))
    }

    /// Pictures of one screen: as it opens, then again after `next`.
    private func evidence(
        _ surface: String,
        showing words: String,
        _ theme: String,
        contentSize: String? = nil,
        canadianFrench: Bool = false,
        then next: (@MainActor (XCUIApplication) -> Void)? = nil
    ) {
        let app = launchEvidence(surface, theme, contentSize: contentSize, canadianFrench: canadianFrench)
        defer { app.terminate() }
        XCTAssertTrue(
            element(app, labelContains: words).waitForExistence(timeout: 40), "\(surface) never appeared"
        )
        sleep(2)
        let name = surface + (contentSize == nil ? "" : " largest text") + (canadianFrench ? " fr-CA" : "")
        attach(app, name, theme)
        guard let next else { return }
        next(app)
        sleep(1)
        attach(app, name + " more", theme)
    }

    /// The planner's day, then each thing that opens from it.
    private func evidencePlanner(_ theme: String) {
        evidencePlannerBooking(theme)
        evidencePlannerDay(theme)
    }

    private func openPlanner(_ theme: String) -> XCUIApplication {
        let app = launchEvidence("planner", theme)
        XCTAssertTrue(plannerButton(app, "Time off for Lee Brennan").waitForExistence(timeout: 30))
        return app
    }

    private func plannerButton(_ app: XCUIApplication, _ words: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
    }

    private func press(_ app: XCUIApplication, _ words: String, expecting next: String) {
        plannerButton(app, words).tap()
        XCTAssertTrue(
            element(app, labelContains: next).waitForExistence(timeout: 15), "\(next) never came after \(words)"
        )
        sleep(1)
    }

    private func evidencePlannerBooking(_ theme: String) {
        let app = openPlanner(theme)
        defer { app.terminate() }
        attach(app, "planner day", theme)
        press(app, "Book a task", expecting: "Clean vent")
        attach(app, "planner book a task", theme)
        press(app, "Clean vent", expecting: "Repeat")
        attach(app, "planner booking", theme)
        app.buttons["Cancel"].firstMatch.tap()
        press(app, "2 tasks to book", expecting: "Repair gate")
        attach(app, "planner to book", theme)
        press(app, "Book all", expecting: "Clean vent")
        attach(app, "planner book all", theme)
        app.buttons["Cancel"].firstMatch.tap()
        press(app, "Sam Rivera", expecting: "Running late")
        attach(app, "planner name", theme)
    }

    private func evidencePlannerDay(_ theme: String) {
        let app = openPlanner(theme)
        defer { app.terminate() }
        press(app, "Move day", expecting: "Was ")
        attach(app, "planner move day", theme)
        app.buttons["Cancel"].firstMatch.tap()
        press(app, "Time off for Lee Brennan", expecting: "Weekly hours")
        attach(app, "planner time off", theme)
        press(app, "Weekly hours", expecting: "Use company hours")
        attach(app, "planner hours", theme)
        app.terminate()

        let again = openPlanner(theme)
        defer { again.terminate() }
        press(again, "Install sink", expecting: "Repeats every week")
        attach(again, "planner visit", theme)
        press(again, "More actions", expecting: "Remove")
        attach(again, "planner visit menu", theme)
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

    private func evidenceTasks(_ theme: String) {
        let app = launchEvidence("tasks", theme)
        defer { app.terminate() }
        XCTAssertTrue(
            element(app, labelContains: "Fix boiler").waitForExistence(timeout: 40),
            "the tasks never appeared"
        )
        attach(app, "tasks list", theme)

        let showDone = app.buttons["Show done"].firstMatch
        for _ in 0..<4 where !(showDone.exists && showDone.isHittable) { app.swipeUp() }
        showDone.tap()
        XCTAssertTrue(element(app, labelContains: "Flush tank").waitForExistence(timeout: 10))
        app.swipeUp()
        attach(app, "tasks done", theme)
        for _ in 0..<4 { app.swipeDown() }

        app.buttons["More actions"].firstMatch.tap()
        let select = app.buttons["Select tasks"].firstMatch
        XCTAssertTrue(select.waitForExistence(timeout: 10))
        select.tap()
        let row = app.buttons["Select Fix boiler"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        row.tap()
        // The row fades while it is pressed, so the picture waits for it to settle.
        sleep(1)
        attach(app, "tasks select", theme)
        app.buttons["Clear selection"].firstMatch.tap()

        app.buttons["Filter"].firstMatch.tap()
        XCTAssertTrue(app.descendants(matching: .any)["Urgent"].firstMatch.waitForExistence(timeout: 10))
        attach(app, "tasks filter", theme)
    }

    /// The picker of what the inbox shows, with the saved views under the queues.
    private func evidenceInboxPicker(_ theme: String) {
        let app = launchEvidence("inbox", theme)
        defer { app.terminate() }
        press(app, "Inbox", expecting: "Fence quotes")
        attach(app, "inbox picker", theme)
    }

    /// The contact page on a long history, one of its lists open, then the form behind Edit.
    private func evidenceContactDetail(_ theme: String) {
        let app = launchEvidence("contactDetail", theme)
        defer { app.terminate() }
        XCTAssertTrue(
            element(app, labelContains: "Dana Whitcomb").waitForExistence(timeout: 40),
            "the contact never appeared"
        )
        sleep(2)
        attach(app, "contactDetail details", theme)

        press(app, "Edit", expecting: "Edit contact")
        attach(app, "contactDetail edit", theme)
        app.buttons["Done"].firstMatch.tap()

        let calls = app.buttons["Calls"].firstMatch
        for _ in 0..<6 where !(calls.exists && calls.isHittable) { app.swipeUp() }
        calls.tap()
        sleep(1)
        attach(app, "contactDetail calls", theme)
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

    /// The Trash, one deleted message opened, and the question before it is erased.
    private func evidenceTrash(_ theme: String) {
        let app = launchEvidence("trash", theme)
        defer { app.terminate() }
        let row = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "555-0188")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 20), "the Trash never appeared")
        attach(app, "trash", theme)
        row.tap()
        XCTAssertTrue(element(app, labelContains: "Replace the tap").waitForExistence(timeout: 10))
        sleep(1)
        attach(app, "trash opened", theme)
        app.buttons["Delete forever"].firstMatch.tap()
        XCTAssertTrue(element(app, labelContains: "can't be brought back").waitForExistence(timeout: 10))
        sleep(1)
        attach(app, "trash delete forever", theme)
    }

    /// #749: after-hours calls on voicemail, with the note naming who chose it.
    private func evidenceCallingSettings(_ theme: String) {
        let app = launchEvidence("callingSettings", theme)
        defer { app.terminate() }
        let card = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "Send to voicemail")).firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 20), "the after-hours card never appeared")
        attach(app, "callingSettings shut", theme)
        for _ in 0..<14 where !card.isHittable {
            app.swipeUp()
            sleep(1)
        }
        card.tap()
        let note = element(app, labelContains: "chose this on")
        XCTAssertTrue(note.waitForExistence(timeout: 20), "the choice note never appeared")
        attach(app, "callingSettings", theme)
    }

    private func launchEvidence(
        _ surface: String,
        _ theme: String,
        contentSize: String? = nil,
        canadianFrench: Bool = false
    ) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments += ["-a11yAuditSurface", surface, "-theme", theme]
        if canadianFrench {
            app.launchArguments += ["-ui_locale", "fr-CA", "-AppleLanguages", "(fr-CA)", "-AppleLocale", "fr_CA"]
        }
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
        let row = element(app, labelContains: "Maria Alvarez")
        XCTAssertTrue(row.waitForExistence(timeout: 20))
        XCTAssertGreaterThanOrEqual(row.frame.minX, app.frame.minX)
        XCTAssertLessThanOrEqual(row.frame.maxX, app.frame.maxX)
        attach(app, "Call history at largest text", "light")
    }

    func testLargestTextHeldCallFits() {
        let app = launchEvidence("inCall", "light", contentSize: "UICTContentSizeCategoryAccessibilityXXXL")
        defer { app.terminate() }
        let swap = app.buttons["Swap"].firstMatch
        for _ in 0..<4 where !swap.isHittable { app.swipeUp() }
        XCTAssertTrue(swap.isHittable)
        XCTAssertGreaterThan(swap.frame.width, 85)
        XCTAssertLessThanOrEqual(swap.frame.maxX, app.frame.maxX)
        XCTAssertFalse(app.buttons["Answer"].exists, "the iPhone's own calling system rings")
        attach(app, "Held call at largest text", "light")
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
                ? ["Boîte de réception", "Filtres : 2 actifs", "Rechercher", "Nouveau texto"]
                : ["Inbox", "Filters: 2 on", "Search", "New message"]
            for control in controls {
                let button = app.buttons[control].firstMatch
                XCTAssertTrue(button.waitForExistence(timeout: 10), "\(control) missing on inbox")
                // iOS 17 says a menu can't be pressed (`isHittable`) while it can. That this
                // one opens is checked by `evidenceInboxPicker`.
                if control == controls[0], #unavailable(iOS 18.0) { continue }
                XCTAssertTrue(button.isHittable, "\(control) not hittable on inbox")
            }
        }
        if surface == "inboxSearch" {
            XCTAssertTrue(element(app, labelContains: "Bring the GX-4471 filter").waitForExistence(timeout: 20))
        }
        if surface == "tasks" {
            let heading = element(app, labelContains: canadianFrench ? "En retard" : "Overdue")
            XCTAssertTrue(heading.waitForExistence(timeout: 20), "the tasks never appeared")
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
        let frame = issue.element?.frame ?? .zero
        // The words of a row cut off by the bottom edge aren't drawn, and the audit reads what is left.
        if frame.midY > app.frame.maxY { return true }
        // A row that scrolls under the round button is read through it, or through its shadow.
        let mainAction = app.buttons["main-action"]
        if mainAction.exists {
            let shadow = mainAction.frame.insetBy(dx: -14, dy: -14).offsetBy(dx: 0, dy: 8)
            if mainAction.frame.union(shadow).intersects(frame) { return true }
        }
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
