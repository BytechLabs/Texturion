import Foundation

/// Who each row or card of an imported file is. The server reports a problem by number only, and
/// "Row 41" says little to somebody who knows these people by name.
enum ImportNames {
    /// The names of the rows `result` mentions, by the server's number. Nameless ones are missing.
    static func of(_ candidate: ContactImportCandidate, _ result: ImportResult) -> [Int: String] {
        let wanted = Set((result.errors + result.consent_refusals + result.detail_warnings).map(\.row))
        if wanted.isEmpty { return [:] }
        let text = String(decoding: candidate.bytes, as: UTF8.self)
        let names = candidate.kind == .csv ? rowNames(text, candidate.declaredColumns) : cardNames(text)
        return names.filter { wanted.contains($0.key) }
    }

    /// The server's reason for leaving a row out, in the reader's words where this app knows it.
    static func reasonLine(_ reason: String, locale: String?) -> String {
        if reason == "no phone number" || reason == "invalid phone: (empty)" {
            return AppStrings.translate(locale, "contactsTasks.reasonNoNumber")
        }
        if reason.hasPrefix(badNumber) {
            return AppStrings.translate(
                locale, "contactsTasks.reasonBadNumber", ["number": String(reason.dropFirst(badNumber.count))]
            )
        }
        if reason.hasPrefix("duplicate phone in file") {
            return AppStrings.translate(locale, "contactsTasks.reasonRepeated")
        }
        return reason
    }

    /// The number at the end of a reason, for a row without a name.
    static func number(in reason: String) -> String? {
        reason.range(of: #"\+\d+$"#, options: .regularExpression).map { String(reason[$0]) }
    }

    private static let badNumber = "invalid phone: "

    /// From the columns somebody said hold the name, or else the number as the file has it.
    private static func rowNames(
        _ text: String, _ columns: [ContactImportColumnDeclaration]
    ) -> [Int: String] {
        var place: [ContactImportField: Int] = [:]
        for column in columns {
            if case .field(let field) = column.action { place[field] = column.index }
        }
        var names: [Int: String] = [:]
        // The server counts every line, the header and the blank ones too.
        for (index, cells) in ContactColumns.parseLines(text).enumerated() {
            func cell(_ field: ContactImportField) -> String {
                guard let at = place[field], cells.indices.contains(at) else { return "" }
                return cells[at].trimmingCharacters(in: .whitespacesAndNewlines)
            }
            let parts = [cell(.firstName), cell(.lastName)].filter { !$0.isEmpty }.joined(separator: " ")
            let name = [parts, cell(.name), cell(.phone)].first { !$0.isEmpty }
            if let name { names[index + 1] = name }
        }
        return names
    }

    private static func cardNames(_ text: String) -> [Int: String] {
        var names: [Int: String] = [:]
        var card = 0
        for line in VCardProperties.unfold(text) {
            if VCardProperties.isBoundary(line.trimmingCharacters(in: .whitespacesAndNewlines), "BEGIN") {
                card += 1
            }
            guard names[card] == nil, let parsed = VCardProperties.contentLine(line), parsed.name == "FN",
                  // An encoded name would show as its codes, so that card goes by its number.
                  !parsed.params.contains(where: { $0.name == "ENCODING" })
            else { continue }
            let name = (parsed.value ?? "")
                .replacingOccurrences(of: #"\,"#, with: ",")
                .replacingOccurrences(of: #"\;"#, with: ";")
                .replacingOccurrences(of: #"\\"#, with: #"\"#)
                .trimmingCharacters(in: .whitespacesAndNewlines)
            if !name.isEmpty { names[card] = name }
        }
        return names
    }
}
