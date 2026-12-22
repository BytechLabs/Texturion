import XCTest

@testable import Loonext

/// One word per thing. A task's labels and a conversation's tags are the same
/// list (`task_tags` takes its values from the workspace's tag vocabulary), so
/// English says "tag" everywhere. This reads every English value and fails when
/// "label" or "labels" appears, unless the key is named below with the reason
/// its word means something else.
///
/// The roster is closed: an entry whose value no longer says "label" FAILS, so
/// it cannot outlive the copy it excuses. The web and Android twins
/// (`retired-words.test.ts`, `RetiredWordsTest.kt`) are kept in step by hand.
final class RetiredWordsTests: XCTestCase {
    /// Key to why "label" is the right word there.
    private let otherMeanings: [String: String] = [
        "contactsTasks.labelField": "the name of a custom field's label",
        "settings.screeningFlag": "call screening flags a call with a caller-ID label",
    ]

    /// The words a reader sees: `{name}` placeholders removed, then split on
    /// anything that is not a letter. Written by hand rather than with a regular
    /// expression, like the token reader in `AppStringsTests`.
    private func words(in value: String) -> [String] {
        var readable = ""
        var inToken = false
        for character in value.lowercased() {
            if character == "{" { inToken = true; readable.append(" "); continue }
            if character == "}" { inToken = false; continue }
            if inToken { continue }
            readable.append(character.isLetter ? character : " ")
        }
        return readable.split(separator: " ").map(String.init)
    }

    private func saysLabel(_ value: String) -> Bool {
        words(in: value).contains { $0 == "label" || $0 == "labels" }
    }

    /// "Thread" is retired for "conversation", the record the menus already
    /// name. Key to why "thread" is the right word there.
    private let threadOtherMeanings: [String: String] = [:]

    /// "Line" meaning a phone line is retired for "number". "Line" keeps its
    /// other meanings (a line of text, "Line of work", `{line}`), so the bare
    /// word is not banned: this matches the phrases a phone line turns up in.
    private let lineExceptions: [String: String] = [
        "settings.aiCatchUpHelp": "every line of a catch-up is a line of text quoting a message",
        "shell.phoneLine": "#877 groups Messages and Calls by phone line",
        "shell.allPhoneLines": "#877 filters Lou activity locally",
    ]

    private func saysThread(_ value: String) -> Bool {
        words(in: value).contains { $0 == "thread" || $0 == "threads" }
    }

    private func saysPhoneLine(_ value: String) -> Bool {
        let all = words(in: value)
        for index in all.indices where all[index] == "line" || all[index] == "lines" {
            let before = index > 0 ? all[index - 1] : ""
            let beforeThat = index > 1 ? all[index - 2] : ""
            let after = index + 1 < all.count ? all[index + 1] : ""
            if ["business", "phone", "shop", "office", "field", "shared"].contains(before) { return true }
            if all[index] == "lines" { continue }
            if ["this", "that", "each", "every"].contains(before) { return true }
            if ["a", "the", "this", "that"].contains(before) && after == "s" { return true }
            if before == "the" && (after == "you" || after == "they") { return true }
            if after == "busy" || after == "paused" || after == "ready" { return true }
            if before == "the" && beforeThat == "on" { return true }
        }
        return false
    }

    func testNoEnglishValueCallsAConversationAThread() {
        let offenders = AppStrings.en
            .filter { saysThread($0.value) && threadOtherMeanings[$0.key] == nil }
            .map { "\($0.key): \($0.value)" }
            .sorted()
        XCTAssertEqual(offenders, [], "a conversation is called a thread")
    }

    func testEveryNamedThreadExceptionStillSaysThread() {
        let stale = threadOtherMeanings.keys.filter { key in
            guard let value = AppStrings.en[key] else { return true }
            return !saysThread(value)
        }
        XCTAssertEqual(stale.sorted(), [], "exceptions that no longer match")
    }

    func testNoEnglishValueCallsAPhoneNumberALine() {
        let offenders = AppStrings.en
            .filter { saysPhoneLine($0.value) && lineExceptions[$0.key] == nil }
            .map { "\($0.key): \($0.value)" }
            .sorted()
        XCTAssertEqual(offenders, [], "a phone number is called a line")
    }

    func testEveryNamedLineExceptionStillMatches() {
        let stale = lineExceptions.keys.filter { key in
            guard let value = AppStrings.en[key] else { return true }
            return !saysPhoneLine(value)
        }
        XCTAssertEqual(stale.sorted(), [], "exceptions that no longer match")
    }

    func testNoEnglishValueCallsATagALabel() {
        let all = AppStrings.en
        XCTAssertGreaterThan(all.count, 1000, "read only \(all.count) English values")

        let offenders = all
            .filter { saysLabel($0.value) && otherMeanings[$0.key] == nil }
            .map { "\($0.key): \($0.value)" }
            .sorted()
        XCTAssertEqual(offenders, [], "a tag is called a label")
    }

    func testEveryNamedExceptionStillSaysLabel() {
        let stale = otherMeanings.keys.filter { key in
            guard let value = AppStrings.en[key] else { return true }
            return !saysLabel(value)
        }
        XCTAssertEqual(stale.sorted(), [], "exceptions that no longer match")
    }

    /// Key to why "job" is the right word there: the work itself, not the record.
    private let jobOtherMeanings: [String: String] = [
        "domain.rejectRegAddressFix": "a job-site address",
        "settings.aiSuggestAddressHelp": "the place the work happens",
        "settingsMore.pushContentSupporting": "out on the job",
        "settingsMore.tagLockSupporting": "mid-job",
    ]

    private func saysJob(_ value: String) -> Bool {
        words(in: value).contains { $0 == "job" || $0 == "jobs" }
    }

    func testNoEnglishValueCallsATaskAJob() {
        let offenders = AppStrings.en
            .filter { saysJob($0.value) && jobOtherMeanings[$0.key] == nil }
            .map { "\($0.key): \($0.value)" }
            .sorted()
        XCTAssertEqual(offenders, [], "a task is called a job")
    }

    func testEveryNamedJobExceptionStillSaysJob() {
        let stale = jobOtherMeanings.keys.filter { key in
            guard let value = AppStrings.en[key] else { return true }
            return !saysJob(value)
        }
        XCTAssertEqual(stale.sorted(), [], "exceptions that no longer match")
    }

    func testNoMenuRowCallsTheInboxMessagesOrConversations() {
        let rows = (Array(AppStrings.en) + Array(AppStrings.frCA)).filter { $0.key.hasPrefix("shell.nav") }
        XCTAssertFalse(rows.isEmpty, "no menu rows were found")
        let offenders = rows.filter { $0.value == "Messages" || $0.value == "Conversations" }.map(\.key)
        XCTAssertEqual(offenders, [], "the inbox is called something else")
    }

    /// #755: the audit log was "History" in the nav and "Activity log" in search.
    func testNoEnglishValueNamesTheAuditLogHistoryOrActivityLog() {
        let offenders = AppStrings.en
            .filter { entry in
                let all = words(in: entry.value)
                let saysActivityLog = zip(all, all.dropFirst()).contains { $0 == "activity" && $1 == "log" }
                return all == ["history"] || saysActivityLog
            }
            .map { "\($0.key): \($0.value)" }
            .sorted()
        XCTAssertEqual(offenders, [], "the audit log is called something else")
    }

    /// French names it "Journal d'audit"; "Historique" alone was the nav name.
    func testNoFrenchValueNamesTheAuditLogHistoriqueOrJournalDActivite() {
        XCTAssertFalse(AppStrings.frCA.isEmpty, "the French catalogue is empty")
        let offenders = AppStrings.frCA
            .filter { entry in
                let all = words(in: entry.value)
                return all == ["historique"] || all.joined(separator: " ").contains("journal d activité")
            }
            .map { "\($0.key): \($0.value)" }
            .sorted()
        XCTAssertEqual(offenders, [], "the audit log is called something else")
    }

    /// A settings heading names its sections, and the one that read "Help and
    /// history" held the audit log, so no heading or nav label says history.
    func testNoSettingsHeadingSaysHistoryInEnglishOrFrench() {
        let headings = (Array(AppStrings.en) + Array(AppStrings.frCA))
            .filter { $0.key.hasPrefix("settingsMore.group") || $0.key.hasPrefix("settingsMore.nav") }
        XCTAssertFalse(headings.isEmpty, "no settings headings were found")
        let offenders = headings
            .filter { entry in words(in: entry.value).contains { $0 == "history" || $0 == "historique" } }
            .map { "\($0.key): \($0.value)" }
            .sorted()
        XCTAssertEqual(offenders, [], "a settings heading says history")
    }

    /// {ago} is filled with a timestamp label ("5m", "Yesterday", "Jul 14"), so a
    /// sentence that adds "ago" reads "Joined Jul 14 ago".
    func testNoValueWithAnAgoSlotAlsoSaysAgo() {
        let slots = (Array(AppStrings.en) + Array(AppStrings.frCA)).filter { $0.value.contains("{ago}") }
        XCTAssertFalse(slots.isEmpty, "no value carries an {ago} slot")
        let offenders = slots
            .filter { entry in
                let all = words(in: entry.value)
                return all.contains("ago") || all.joined(separator: " ").contains("il y a")
            }
            .map { "\($0.key): \($0.value)" }
            .sorted()
        XCTAssertEqual(offenders, [], "a timestamp label is read as a duration")
    }
}
