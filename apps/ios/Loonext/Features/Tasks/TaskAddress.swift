import Foundation

// An address is one line to the person and six parts to the API. The web keeps
// the same rules in `task-address.ts`.

private let unitPattern =
    "^(?:#|(?:unit|unité|apt|apartment|appartement|app|suite|ste|bureau)[\\s.#]+)\\s*[\\w-]+$"
private let countryPattern =
    "^(?:usa?|u\\.s\\.a?\\.?|united states(?: of america)?|états-unis|canada)$"
/// What comes before a US or Canadian postal code, and the code.
private let postalPattern =
    "^(.*?)\\s*\\b(\\d{5}(?:-\\d{4})?|[a-z]\\d[a-z]\\s?\\d[a-z]\\d)$"

private let stateNames: Set<String> = [
    "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut",
    "delaware", "florida", "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa",
    "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts", "michigan",
    "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada", "new hampshire",
    "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio",
    "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota",
    "tennessee", "texas", "utah", "vermont", "virginia", "washington", "west virginia",
    "wisconsin", "wyoming",
    "alberta", "british columbia", "manitoba", "new brunswick", "newfoundland and labrador",
    "nova scotia", "ontario", "prince edward island", "quebec", "québec", "saskatchewan",
    "northwest territories", "nunavut", "yukon",
]

/// "14 Birch Lane, Napa, CA 94559". Empty when there is no address.
func addressLine(_ fields: AddressFieldValues) -> String {
    let parts = fields.trimmed
    let region = [parts.state, parts.postalCode].filter { !$0.isEmpty }.joined(separator: " ")
    return [parts.street, parts.unit, parts.city, region, parts.country]
        .filter { !$0.isEmpty }
        .joined(separator: ", ")
}

/// The parts of an address typed on one line, or nil when nothing was typed.
func readAddress(_ line: String) -> AddressFieldValues? {
    var rest = line
        .components(separatedBy: CharacterSet(charactersIn: ",\n"))
        .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        .filter { !$0.isEmpty }
    guard !rest.isEmpty else { return nil }
    var fields = AddressFieldValues()

    /// The first part is always the street.
    func last() -> String {
        rest.count > 1 ? rest[rest.count - 1] : ""
    }

    if groups(countryPattern, in: last()) != nil { fields.country = rest.removeLast() }

    let postal = groups(postalPattern, in: last())
    if let postal {
        fields.postalCode = postal[2]
        rest.removeLast()
        let region = postal[1].trimmingCharacters(in: .whitespaces)
        if !region.isEmpty { rest.append(region) }
    }

    // A city can share a state's name, so a full name counts only with a city or postal code beside it.
    let namesState = stateNames.contains(last().lowercased()) && (rest.count > 2 || postal != nil)
    if groups("^[a-z]{2}$", in: last()) != nil || namesState {
        fields.state = rest.removeLast()
    } else if let spaced = groups("^(.+)\\s([A-Z]{2})$", in: last(), ignoringCase: false) {
        // "Napa CA" has no comma before the state.
        fields.state = spaced[2]
        rest[rest.count - 1] = spaced[1]
    }

    if !last().isEmpty, groups(unitPattern, in: last()) == nil { fields.city = rest.removeLast() }
    if let unit = rest.indices.dropFirst().first(where: { groups(unitPattern, in: rest[$0]) != nil }) {
        fields.unit = rest.remove(at: unit)
    }
    fields.street = rest.joined(separator: ", ")
    return fields
}

/// The whole match and its groups, or nil when the text doesn't match.
private func groups(_ pattern: String, in text: String, ignoringCase: Bool = true) -> [String]? {
    guard let regex = try? NSRegularExpression(
        pattern: pattern, options: ignoringCase ? [.caseInsensitive] : []
    ) else { return nil }
    let whole = NSRange(text.startIndex..., in: text)
    guard let found = regex.firstMatch(in: text, options: [], range: whole) else { return nil }
    return (0 ..< found.numberOfRanges).map { index in
        Range(found.range(at: index), in: text).map { String(text[$0]) } ?? ""
    }
}
