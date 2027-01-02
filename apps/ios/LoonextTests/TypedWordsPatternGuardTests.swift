import XCTest

/// D356: a swipe leaves a form open once something is typed in it.
///
/// Fails on a file with a text field and a sheet of its own that never says when a swipe
/// may close it. `ConfirmSheet` does it by itself.
///
/// P-0  the scan read source files and the guard is in use.
/// P-1  no form is lost to a swipe, unless named below.
/// P-2  the exceptions are closed: an entry that no longer matches fails.
/// P-3  every exception gives a reason.
final class TypedWordsPatternGuardTests: XCTestCase {
    private static let form = "form a swipe can close"

    private static let spec = PatternGuardSpec(
        pattern: "form in a sheet",
        component: ".interactiveDismissDisabled",
        sharedFiles: [],
        rules: [
            PatternRule(
                name: form,
                pattern: #"\A(?![\s\S]*interactiveDismissDisabled)(?=[\s\S]*\b(?:TextField|TextEditor)\()[\s\S]*\b(?:presentationDetents\(|SheetDismissAction\b|SettingSheet\()"#
            ),
        ],
        exceptions: [
            PatternException(file: "Support/ListFilterHeader.swift", rule: form, reason: "The name of a saved view, in an alert, which no swipe closes."),
            PatternException(file: "Features/Compose/Composer.swift", rule: form, reason: "The text is on the page and kept as a draft. Its sheets are lists to pick from."),
            PatternException(file: "Features/Inbox/InboxTab.swift", rule: form, reason: "The name of a saved view, suggested already."),
            PatternException(file: "Features/Settings/ApiKeysSection.swift", rule: form, reason: "The name is on the page. The sheet shows a key."),
            PatternException(file: "Features/Settings/DeleteAccountRow.swift", rule: form, reason: "The field is in a ConfirmSheet. The other sheet explains."),
            PatternException(file: "Features/Settings/GreetingRecorderControls.swift", rule: form, reason: "One phone number, or the name of a greeting."),
            PatternException(file: "Features/Settings/TextEnableCards.swift", rule: form, reason: "A code from a phone call, or a number in a ConfirmSheet."),
            PatternException(file: "Features/Settings/TwoFactorRow.swift", rule: form, reason: "A code of six digits."),
            PatternException(file: "Features/Settings/WorkspaceSection.swift", rule: form, reason: "The name is on the page. The sheet shows what is registered."),
            PatternException(file: "Features/Thread/ContactPanelSheet.swift", rule: form, reason: "Each field saves itself when it is left."),
            PatternException(file: "Features/Thread/TagSheet.swift", rule: form, reason: "A search for tags that can also make one."),
        ],
        usePattern: #"\.interactiveDismissDisabled\("#,
        minUsers: 15
    )

    func testP0TheScanReadSourcesAndTheGuardIsInUse() throws {
        try UiPatternScan.assertScanIsAlive(Self.spec)
    }

    func testP1NoFormIsLostToASwipe() throws {
        try UiPatternScan.assertNoHandRolledCopies(Self.spec)
    }

    func testP2TheExceptionsExcuseCodeThatStillExists() throws {
        try UiPatternScan.assertExceptionsAreCurrent(Self.spec)
    }

    func testP3EveryExceptionGivesAReason() {
        UiPatternScan.assertEveryExceptionGivesAReason(Self.spec)
    }
}
