import XCTest

/// A `Group` that draws nothing never runs its `.task` or `.onAppear`, so a card that
/// starts empty and loads itself never loads. A `VStack` is on the screen even when empty.
///
/// P-0  the scan read source files.
/// P-1  no `Group` that may draw nothing loads its own content, unless named below.
/// P-2  the exceptions are closed: an entry that no longer matches fails.
/// P-3  every exception gives a reason.
final class EmptyGroupPatternGuardTests: XCTestCase {
    private static let spec = PatternGuardSpec(
        pattern: "a card that starts empty and loads itself",
        component: "VStack(alignment: .leading, spacing: 0)",
        sharedFiles: [],
        rules: [
            PatternRule(
                name: "Group with only an if",
                pattern: #"(?m)^( *)Group \{\n\1 {4}if (?:(?!\n\1 {4}\} else \{|\n\1\})[\s\S])*\n\1\}\n(?:\1[ .})\]][^\n]*\n)*?\1\.(?:task|onAppear)\b"#
            ),
            PatternRule(
                name: "Group that loads with EmptyView",
                pattern: #"\bGroup \{\s*switch [^\n]*\{\s*case \.loading[^\n]*\s*EmptyView\(\)"#
            ),
        ],
        exceptions: [
            PatternException(
                file: "Features/Thread/ContactPanelSheet.swift",
                rule: "Group with only an if",
                reason: "The panel opens from a conversation that has already loaded."
            ),
        ],
        usePattern: #"\bVStack\(alignment: \.leading, spacing: 0\)"#,
        minUsers: 8
    )

    func testP0TheScanReadSources() throws {
        try UiPatternScan.assertScanIsAlive(Self.spec)
    }

    func testP1NoEmptyGroupLoadsItself() throws {
        try UiPatternScan.assertNoHandRolledCopies(Self.spec)
    }

    func testP2TheExceptionsExcuseCodeThatStillExists() throws {
        try UiPatternScan.assertExceptionsAreCurrent(Self.spec)
    }

    func testP3EveryExceptionGivesAReason() {
        UiPatternScan.assertEveryExceptionGivesAReason(Self.spec)
    }
}
