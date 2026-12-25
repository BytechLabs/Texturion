import XCTest

/// Text is set in Golos (`.golos`) or, for a screen's title, Bricolage (`.display`).
///
/// One of Apple's text styles puts a second typeface on the same card. Machine text such
/// as a key keeps the system's monospaced face, and an SF Symbol is sized with `.scaled`.
///
/// P-0  the scan read source files and `.golos` is in use.
/// P-1  no file names one of Apple's text styles, unless it is monospaced.
final class SystemFontPatternGuardTests: XCTestCase {
    private static let spec = PatternGuardSpec(
        pattern: "text font",
        component: "Font.golos (Theme/DesignSystem.swift)",
        sharedFiles: ["Theme/DesignSystem.swift"],
        rules: [
            PatternRule(
                name: "system text style",
                pattern: #"(?:\.font\(|\bFont)\.(?:largeTitle|title[23]?|headline|subheadline|body|callout|footnote|caption2?)\b(?!\.monospaced)"#
            ),
        ],
        exceptions: [],
        usePattern: #"\.golos\("#,
        minUsers: 60
    )

    func testP0TheScanReadSourcesAndGolosIsInUse() throws {
        try UiPatternScan.assertScanIsAlive(Self.spec)
    }

    func testP1NoTextNamesASystemStyle() throws {
        try UiPatternScan.assertNoHandRolledCopies(Self.spec)
    }
}
