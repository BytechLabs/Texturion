import Foundation

/// Merge-field substitution — an exact Swift port of
/// packages/shared/src/merge-fields.ts (via the Android MergeFields.kt twin),
/// used for the composer's live preview. The server applies the same function
/// authoritatively at send time, so what the user previews is exactly what
/// ships.
///
/// Supported tokens (curly-brace delimited, case-insensitive name):
///   {first_name}     — the first whitespace-delimited token of the contact name.
///   {business_name}  — the company name.
///   {address}        — the contact's service address (#274).
///   {my_name}        — the crew member sending it (#274).
///   {our_number}     — the workspace number to reply to, formatted (#274).
///   {job_day}        — the day of the next scheduled visit, e.g. "Tuesday".
///   {job_time}       — the time of it, e.g. "2:00 PM".
///
/// An unknown token, or a supported token whose value is nil/empty, is dropped
/// CLEANLY — the literal never reaches the preview and no stray double-spaces
/// or dangling punctuation are left behind.
enum MergeFields {
    /// The literal tokens this substituter understands.
    static let tokens = [
        "first_name",
        "business_name",
        "address",
        "my_name",
        "our_number",
        "job_day",
        "job_time",
    ]

    /// The values a caller supplies. All optional — absent means "drop it".
    struct Values {
        var contactName: String?
        var businessName: String?
        var contactAddress: String?
        var senderName: String?
        var ourNumber: String?
        var jobDay: String?
        var jobTime: String?
    }

    /// #274 — one variable the template editor offers. `nameKey` is the catalogue key of its
    /// name. The token itself is never translated: the server matches on it.
    struct Variable: Identifiable {
        let token: String
        let nameKey: String

        var id: String { token }
    }

    /// #274 — the tokens the editor offers, in order. MIRROR of
    /// MERGE_FIELD_VARIABLES in packages/shared.
    ///
    /// The list was duplicated in three editors before, and duplicated lists
    /// drift: a token offered on the phone and not the laptop means a template
    /// somebody writes here and then cannot maintain there.
    static let variables: [Variable] = [
        Variable(token: "first_name", nameKey: "thread.mergeFirstName"),
        Variable(token: "address", nameKey: "thread.mergeAddress"),
        Variable(token: "job_day", nameKey: "thread.mergeJobDay"),
        Variable(token: "job_time", nameKey: "thread.mergeJobTime"),
        Variable(token: "my_name", nameKey: "thread.mergeMyName"),
        Variable(token: "business_name", nameKey: "thread.mergeBusinessName"),
        Variable(token: "our_number", nameKey: "thread.mergeOurNumber"),
    ]

    /// A template as a list shows it: "Hi [first name], ..." for "Hi {first_name}, ...".
    /// A token nobody supports stays as it was typed, since it needs fixing. MIRROR of
    /// nameMergeFields in packages/shared.
    static func nameMergeFields(_ text: String, locale: String?) -> String {
        guard text.contains("{"), let pattern = tokenPattern() else { return text }
        let ns = text as NSString
        var result = ""
        var cursor = 0
        for match in pattern.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
            result += ns.substring(with: NSRange(location: cursor, length: match.range.location - cursor))
            let token = ns.substring(with: match.range(at: 1)).lowercased()
            if let variable = variables.first(where: { $0.token == token }) {
                result += inBrackets(variable, locale: locale)
            } else {
                result += ns.substring(with: match.range)
            }
            cursor = match.range.location + match.range.length
        }
        return result + ns.substring(from: cursor)
    }

    private static func inBrackets(_ variable: Variable, locale: String?) -> String {
        let name = AppStrings.translate(locale, variable.nameKey)
        return "[\(name.prefix(1).lowercased())\(name.dropFirst())]"
    }

    /// What a message box shows for each of `tokens`: the business's own name, and "[day]" or
    /// "[jour]" for the parts that differ from one customer to the next. MIRROR of
    /// messageWords in packages/shared, as are `messageInBox` and `messageFromBox`.
    static func messageWords(
        _ tokens: [String], businessName: String, locale: String?
    ) -> [String: String] {
        var words: [String: String] = [:]
        for variable in variables where tokens.contains(variable.token) {
            words[variable.token] = inBrackets(variable, locale: locale)
        }
        let business = businessName.trimmingCharacters(in: .whitespacesAndNewlines)
        if words["business_name"] != nil, !business.isEmpty { words["business_name"] = business }
        return words
    }

    private struct TokenInBox {
        let typed: String
        let start: Int
        let end: Int
    }

    private static func fillBox(
        _ stored: String, _ words: [String: String]
    ) -> (text: [Unicode.Scalar], tokens: [TokenInBox]) {
        guard let pattern = tokenPattern() else { return (Array(stored.unicodeScalars), []) }
        let ns = stored as NSString
        var text: [Unicode.Scalar] = []
        var tokens: [TokenInBox] = []
        var cursor = 0
        for match in pattern.matches(in: stored, range: NSRange(location: 0, length: ns.length)) {
            guard let shown = words[ns.substring(with: match.range(at: 1)).lowercased()] else { continue }
            let between = NSRange(location: cursor, length: match.range.location - cursor)
            text += ns.substring(with: between).unicodeScalars
            let start = text.count
            text += shown.unicodeScalars
            tokens.append(
                TokenInBox(typed: ns.substring(with: match.range), start: start, end: text.count)
            )
            cursor = match.range.location + match.range.length
        }
        text += ns.substring(from: cursor).unicodeScalars
        return (text, tokens)
    }

    private static func string(_ scalars: ArraySlice<Unicode.Scalar>) -> String {
        String(String.UnicodeScalarView(scalars))
    }

    /// A stored message as its box shows it. A token the message can't carry stays as it was
    /// typed.
    static func messageInBox(_ stored: String, words: [String: String]) -> String {
        string(fillBox(stored, words).text[...])
    }

    /// What to store after one edit to the box that showed `before`. A token outside the edit
    /// stays a token, and typing "[day]" makes one. A business name somebody types is kept as
    /// typed: a number can have its own name, and the message says what the box says.
    static func messageFromBox(
        _ shown: String, before: String, words: [String: String]
    ) -> String {
        let (was, tokens) = fillBox(before, words)
        let now = Array(shown.unicodeScalars)
        let head = zip(now, was).prefix { $0 == $1 }.count
        let tail = zip(now[head...].reversed(), was[head...].reversed()).prefix { $0 == $1 }.count
        let editEnd = now.count - tail

        // The text from one place to another, with a bracketed word the edit touched as its token.
        func store(_ from: Int, _ to: Int) -> String {
            var text = ""
            var at = from
            while at < to {
                if now[at] == "[", at < editEnd,
                   let close = now[(at + 1) ..< to].firstIndex(where: { $0 == "[" || $0 == "]" }),
                   now[close] == "]", close + 1 > head {
                    let typed = string(now[at ... close])
                    let named = words.first { _, word in
                        word.hasPrefix("[") && word.caseInsensitiveCompare(typed) == .orderedSame
                    }
                    if let named {
                        text += "{\(named.key)}"
                        at = close + 1
                        continue
                    }
                }
                text.unicodeScalars.append(now[at])
                at += 1
            }
            return text
        }

        var stored = ""
        var from = 0
        for token in tokens {
            let isAfterEdit = token.start >= was.count - tail
            if token.end > head, !isAfterEdit { continue }
            let moved = isAfterEdit ? now.count - was.count : 0
            stored += store(from, token.start + moved) + token.typed
            from = token.end + moved
        }
        return stored + store(from, now.count)
    }

    /// #274 — stand-in values so a preview SHOWS each token working. MIRROR of
    /// MERGE_FIELD_SAMPLES in packages/shared.
    ///
    /// Obvious placeholders, not plausible data: a real-looking address in a
    /// preview gets mistaken for the customer's own and shipped unread.
    static let sampleContact = "Dana"
    static let sampleAddress = "18 Rosewood Ave"
    static let sampleSender = "Sam"
    static let sampleJobDay = "Tuesday"
    static let sampleJobTime = "2:00 PM"

    /// #274 — a NANP number as a person reads it. MIRROR of formatNanpNumber in
    /// packages/shared. The number lands inside a customer's message, so its
    /// formatting is a product fact rather than a display choice, and a preview
    /// formatted differently from the wire defeats the point of previewing.
    static func formatNanpNumber(_ e164: String) -> String {
        let digits = e164.hasPrefix("+1") ? String(e164.dropFirst(2)) : ""
        guard digits.count == 10, digits.allSatisfy(\.isNumber) else { return e164 }
        let area = digits.prefix(3)
        let exchange = digits.dropFirst(3).prefix(3)
        let line = digits.suffix(4)
        return "(\(area)) \(exchange)-\(line)"
    }

    /// {token} where token is one of the supported names OR any [a-z_] word.
    private static let tokenPatternSource = #"\{([a-z_][a-z0-9_]*)\}"#

    private static func tokenPattern() -> NSRegularExpression? {
        try? NSRegularExpression(pattern: tokenPatternSource, options: [.caseInsensitive])
    }

    /// First whitespace-delimited token of a name, or "" when there is none.
    private static func firstName(_ contactName: String?) -> String {
        let trimmed = (contactName ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { return "" }
        return trimmed.split(whereSeparator: { $0.isWhitespace }).first.map(String.init) ?? ""
    }

    private static func resolveToken(_ token: String, _ values: Values) -> String {
        switch token {
        case "first_name":
            return firstName(values.contactName)
        case "business_name":
            return (values.businessName ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        case "address":
            // #274: one line, whatever the contact stored. Newlines are
            // collapsed because this lands mid-sentence ("on my way to
            // {address}") and a multi-line address would break the message in
            // two.
            return (values.contactAddress ?? "")
                .split(whereSeparator: \.isNewline)
                .map { $0.trimmingCharacters(in: .whitespaces) }
                .filter { !$0.isEmpty }
                .joined(separator: ", ")
        case "my_name":
            return firstName(values.senderName)
        case "our_number":
            return (values.ourNumber ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        case "job_day":
            return (values.jobDay ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        case "job_time":
            return (values.jobTime ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        default:
            // Unknown token: drop it (never render the literal braces).
            return ""
        }
    }

    /// Marks where a token was dropped until the line around it is tidied.
    private static let dropped = "\u{E000}"

    /// MIRROR of DROPPED_OPENING in packages/shared/src/merge-fields.ts.
    private static let droppedOpening =
        #"(?m)^[ \t]*\uE000[ \t\uE000,.:;!?–—-]*(?=[^\s\uE000])(\p{Ll}(?=[\p{L}'’-]*(?:[,;!?]|\.?(?:\s|$))))?"#

    /// "{first_name}, we're on our way" with no name becomes "We're on our way":
    /// what followed a token that opened the line goes with it.
    private static func tidyDroppedOpenings(_ text: String) -> String {
        guard let pattern = try? NSRegularExpression(pattern: droppedOpening) else { return text }
        let result = NSMutableString(string: text)
        let source = text as NSString
        let matches = pattern.matches(in: text, range: NSRange(location: 0, length: source.length))
        for match in matches.reversed() {
            let letter = match.range(at: 1)
            result.replaceCharacters(
                in: match.range,
                with: letter.location == NSNotFound ? "" : source.substring(with: letter).uppercased()
            )
        }
        return result as String
    }

    /// Collapse the whitespace/punctuation artifacts left when a token resolves
    /// to "" — "Hi {first_name}, thanks" with no name becomes "Hi, thanks", not
    /// "Hi , thanks". Only runs when at least one token was dropped, so text
    /// with no empty tokens is returned byte-for-byte unchanged.
    private static func tidyDroppedTokens(_ text: String) -> String {
        tidyDroppedOpenings(text)
            .replacingOccurrences(of: dropped, with: "")
            // " ," / " ." etc. left by a dropped token before punctuation.
            .replacingOccurrences(
                of: #"[ \t]+([,.;:!?])"#,
                with: "$1",
                options: .regularExpression
            )
            // Collapse runs of intra-line spaces/tabs to a single space.
            .replacingOccurrences(
                of: #"[ \t]{2,}"#,
                with: " ",
                options: .regularExpression
            )
            // Trim trailing spaces/tabs at end of each line.
            .replacingOccurrences(
                of: #"(?m)[ \t]+$"#,
                with: "",
                options: .regularExpression
            )
            // Trim leading spaces/tabs at start of each line.
            .replacingOccurrences(
                of: #"(?m)^[ \t]+"#,
                with: "",
                options: .regularExpression
            )
    }

    /// Substitute all {tokens} from the given values. Pure and side-effect
    /// free; unknown or empty tokens are dropped and whitespace tidied.
    static func applyMergeFields(
        _ text: String,
        contactName: String? = nil,
        businessName: String? = nil
    ) -> String {
        applyMergeFields(
            text,
            values: Values(contactName: contactName, businessName: businessName)
        )
    }

    /// #274 — the TEMPLATE preview: every token resolved, so each one is seen
    /// working. An unresolved {address} renders as nothing, which is exactly
    /// what a broken token looks like.
    static func previewTemplate(
        _ text: String,
        businessName: String?,
        ourNumberE164: String?
    ) -> String {
        applyMergeFields(
            text,
            values: Values(
                contactName: sampleContact,
                businessName: businessName,
                contactAddress: sampleAddress,
                senderName: sampleSender,
                ourNumber: ourNumberE164.map(formatNanpNumber),
                jobDay: sampleJobDay,
                jobTime: sampleJobTime
            )
        )
    }

    /// Substitute all {tokens} from the given values. Pure and side-effect
    /// free; unknown or empty tokens are dropped and whitespace tidied.
    static func applyMergeFields(_ text: String, values: Values) -> String {
        guard text.contains("{"), let pattern = tokenPattern() else { return text }

        let ns = text as NSString
        let matches = pattern.matches(in: text, range: NSRange(location: 0, length: ns.length))
        if matches.isEmpty { return text }

        var anyDropped = false
        var result = ""
        var cursor = 0
        for match in matches {
            result += ns.substring(with: NSRange(location: cursor, length: match.range.location - cursor))
            let token = ns.substring(with: match.range(at: 1)).lowercased()
            let replacement = resolveToken(token, values)
            if replacement.isEmpty { anyDropped = true }
            result += replacement.isEmpty ? dropped : replacement
            cursor = match.range.location + match.range.length
        }
        result += ns.substring(from: cursor)
        return anyDropped ? tidyDroppedTokens(result) : result
    }

    /// #274 — the tokens a CLIENT cannot resolve honestly. MIRROR of
    /// SERVER_ONLY_TOKENS in packages/shared.
    ///
    /// {job_day}/{job_time} come from the conversation's next open due-dated
    /// task. A composer could look that up in its own cache and usually be
    /// right — and "usually right" is the worst possible property for a
    /// preview, whose whole reason to exist is being exactly what ships.
    static let serverOnlyTokens = ["job_day", "job_time"]

    /// The note a composer preview appends when it cannot show the whole truth
    /// lives in the catalogue as `thread.serverOnlyTokensNote` (#228), and is
    /// read where it is drawn — a constant here would be an English one.

    /// True when `text` uses a token only the send path can resolve.
    static func hasServerOnlyTokens(_ text: String) -> Bool {
        guard text.contains("{"), let pattern = tokenPattern() else { return false }
        let ns = text as NSString
        let matches = pattern.matches(in: text, range: NSRange(location: 0, length: ns.length))
        return matches.contains { match in
            serverOnlyTokens.contains(ns.substring(with: match.range(at: 1)).lowercased())
        }
    }

    /// True when `text` contains at least one {token} this substituter handles.
    static func hasMergeFields(_ text: String) -> Bool {
        guard text.contains("{"), let pattern = tokenPattern() else { return false }
        let ns = text as NSString
        let matches = pattern.matches(in: text, range: NSRange(location: 0, length: ns.length))
        return matches.contains { match in
            tokens.contains(ns.substring(with: match.range(at: 1)).lowercased())
        }
    }
}
