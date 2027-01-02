import SwiftUI

/// The texts that say who else got them (D339): the last of a run that went to
/// the same people, so it is said once, nearest to where the answer is typed.
/// `messages` are newest first.
func lastToSameOthers(_ messages: [Message]) -> Set<String> {
    var last: Set<String> = []
    var after: Set<String> = []
    for message in messages where message.direction == MessageDirection.inbound {
        let others = Set((message.also_to ?? []).map(\.phone_e164))
        if !others.isEmpty, others != after { last.insert(message.id) }
        after = others
    }
    return last
}

/// A number never breaks across two lines.
private func nameOf(_ person: AlsoTo) -> String {
    person.name ?? formatPhone(person.phone_e164).replacingOccurrences(of: " ", with: "\u{00A0}")
}

/// More than this many are folded behind "6 others".
private let named = 2

/// Each of them by name, or the first and how many more.
private func namesOf(_ others: [AlsoTo], all: Bool, locale: String?) -> [String] {
    guard !all, others.count > named, let first = others.first else { return others.map(nameOf) }
    return [nameOf(first), AppStrings.translate(locale, "thread.othersFolded", ["count": String(others.count - 1)])]
}

/// "Also sent to Dana Sample and (415) 555-0103".
func alsoSentTo(_ others: [AlsoTo], all: Bool = false, locale: String?) -> String {
    let names = listed(namesOf(others, all: all, locale: locale), locale: locale)
    return AppStrings.translate(locale, "thread.alsoSentTo", ["names": names])
}

/// Who else the customer sent it to. Without it a text to two people reads like one to us.
struct OthersLine: View {
    let others: [AlsoTo]
    /// Nil for somebody who can't reply.
    let replyGoesTo: String?
    let onSelectPhone: (@MainActor (String) -> Void)?

    @State private var all = false
    @Environment(\.appLocale) private var appLocale

    private static let restLink = "loonext-others://all"

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Image(systemName: "person.2")
                .font(.scaled(IconSize.small))
                .foregroundStyle(BrandColor.muted500)
                .accessibilityHidden(true)
            Text(said)
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted500)
                .tint(BrandColor.muted500)
                .fixedSize(horizontal: false, vertical: true)
                .opensPressed(phone: onSelectPhone, others: { all = true })
        }
        .padding(.horizontal, 4)
    }

    private func link(_ person: AlsoTo) -> String? {
        if let id = person.contact_id { return "loonext-contact://open/\(id)" }
        guard onSelectPhone != nil, Nanp.normalize(person.phone_e164) != nil else { return nil }
        return messagePhoneLink(person.phone_e164)
    }

    private var said: AttributedString {
        let names = namesOf(others, all: all, locale: appLocale)
        let sentence = alsoSentTo(others, all: all, locale: appLocale)
        let start = sentence.range(of: listed(names, locale: appLocale))?.lowerBound ?? sentence.startIndex
        var rendered = AttributedString(String(sentence[..<start]))
        var rest = sentence[start...]
        for (at, name) in names.enumerated() {
            let isRest = names.count < others.count && at == names.count - 1
            guard let opens = isRest ? Self.restLink : link(others[at]), let range = rest.range(of: name) else { continue }
            rendered += AttributedString(String(rest[..<range.lowerBound]))
            rendered += pressable(name, opens: opens)
            rest = rest[range.upperBound...]
        }
        rendered += AttributedString(String(rest))
        // "Acme Inc." brings its own.
        if !sentence.hasSuffix(".") { rendered += AttributedString(".") }
        if let replyGoesTo {
            let only = AppStrings.translate(appLocale, "thread.onlyCustomerGetsReply", ["name": replyGoesTo])
            rendered += AttributedString(" " + only)
        }
        return rendered
    }
}
