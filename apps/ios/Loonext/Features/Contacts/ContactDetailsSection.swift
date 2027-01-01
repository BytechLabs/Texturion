import SwiftUI

/// One thing written down about a customer.
struct ContactDetailRow: Identifiable, Equatable {
    enum Kind: Equatable {
        case words, address, email
        case phone(String, isOptedOut: Bool)
        case tags([ContactTag])

        static func == (one: Kind, other: Kind) -> Bool {
            switch (one, other) {
            case (.words, .words), (.address, .address), (.email, .email): return true
            case (.phone(let a, let b), .phone(let c, let d)): return a == c && b == d
            case (.tags(let a), .tags(let b)): return a.map(\.id) == b.map(\.id)
            default: return false
            }
        }
    }

    let id: String
    let label: String
    var value = ""
    var kind = Kind.words
}

/// The addresses that aren't the one the customer is already listed with.
func otherAddresses(_ contact: Contact) -> [ContactAddress] {
    func same(_ one: String, _ other: String) -> Bool {
        one.trimmingCharacters(in: .whitespacesAndNewlines)
            .caseInsensitiveCompare(other.trimmingCharacters(in: .whitespacesAndNewlines)) == .orderedSame
    }
    return (contact.addresses ?? []).filter { !$0.address.isBlank && !same($0.address, contact.address ?? "") }
}

/// What there is to read, in order. Nothing that isn't filled in has a row.
func contactDetailRows(
    _ contact: Contact,
    fields: [ContactFieldDef],
    locale: String?
) -> [ContactDetailRow] {
    func t(_ key: String) -> String { AppStrings.translate(locale, key) }
    var rows: [ContactDetailRow] = []
    func add(_ id: String, _ label: String, _ value: String?, _ kind: ContactDetailRow.Kind = .words) {
        guard let value, !value.isBlank else { return }
        rows.append(ContactDetailRow(id: id, label: label, value: value, kind: kind))
    }

    add("business", t("contactsTasks.businessField"), contact.business_name)
    for phone in contact.phones ?? [] {
        add(
            phone.id,
            contactEntryLabel(phone.label, or: "contactsTasks.phoneField", locale: locale),
            formatPhone(phone.phone_e164),
            .phone(phone.phone_e164, isOptedOut: phone.opted_out == true)
        )
    }
    add("address", t("contactsTasks.address"), contact.address, .address)
    for place in otherAddresses(contact) {
        add(
            place.id,
            contactEntryLabel(place.label, or: "contactsTasks.address", locale: locale),
            place.address, .address
        )
    }
    add("email", t("contactsTasks.emailField"), contact.email, .email)
    add("notes", t("contactsTasks.notesField"), contact.notes)
    for field in fields {
        let answer = contact.custom_fields?[field.key].map { customFieldAnswer(field, $0, locale: locale) }
        add("field-\(field.key)", field.label, answer)
    }
    if let tags = contact.tags, !tags.isEmpty {
        rows.append(ContactDetailRow(id: "tags", label: t("contactsTasks.tagsHeading"), kind: .tags(tags)))
    }
    return rows
}

/// "2:12 PM there", for somebody whose clock doesn't say what this phone's does.
func theirClock(
    _ contact: Contact, locale: String, now: Date = Date(), timeZone: TimeZone = .current
) -> String? {
    guard let zone = contact.timezone_resolved.flatMap(TimeZone.init(identifier:)) else { return nil }
    let theirs = TimestampFormat.clock(now, locale: locale, timeZone: zone)
    let ours = TimestampFormat.clock(now, locale: locale, timeZone: timeZone)
    guard !TwoClocks.sameClock(theirs, ours) else { return nil }
    return AppStrings.translate(locale, "contactsTasks.clockThere", ["time": theirs])
}

func mapURL(_ address: String) -> URL? {
    var url = URLComponents(string: "https://maps.apple.com/")
    url?.queryItems = [URLQueryItem(name: "q", value: address)]
    return url?.url
}

func mailURL(_ email: String) -> URL? {
    var url = URLComponents()
    url.scheme = "mailto"
    url.path = email.trimmingCharacters(in: .whitespacesAndNewlines)
    return url.url
}

/// What the workspace knows about a customer, to read. Changing any of it is behind Edit.
struct ContactDetailsSection: View {
    let rows: [ContactDetailRow]
    /// Nil for somebody who can only read.
    let onEdit: (@MainActor () -> Void)?
    let onText: (@MainActor (String) -> Void)?
    let onCall: (@MainActor (String) -> Void)?

    @Environment(\.appLocale) private var appLocale

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    var body: some View {
        if onEdit != nil || !rows.isEmpty { section }
    }

    private var section: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 8) {
                TaskSectionTitle(text: t("contactsTasks.tabDetails"))
                if let onEdit {
                    Button(t("contactsTasks.edit"), action: onEdit)
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                }
            }
            .frame(minHeight: 44)
            ForEach(rows) { row in line(row) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private func line(_ row: ContactDetailRow) -> some View {
        switch row.kind {
        case .words:
            ContactDetailText(label: row.label, value: row.value).padding(.vertical, 7)
        case .address:
            link(row, mapURL(row.value))
        case .email:
            link(row, mailURL(row.value))
        case .phone(let number, let isOptedOut):
            Menu { numberActions(number, isOptedOut: isOptedOut) } label: {
                pressable(row, icon: "ellipsis", note: isOptedOut ? t("contactsTasks.phoneOptedOut") : nil)
            }
            .buttonStyle(.plain)
        case .tags(let tags):
            VStack(alignment: .leading, spacing: 5) {
                ContactDetailLabel(text: row.label)
                WrappingRows(spacing: 6, lineSpacing: 6) {
                    ForEach(tags, id: \.id) { ContactTagChip(name: $0.name) }
                }
            }
            .padding(.vertical, 7)
        }
    }

    @ViewBuilder
    private func link(_ row: ContactDetailRow, _ url: URL?) -> some View {
        if let url {
            Link(destination: url) { pressable(row, icon: "arrow.up.right") }
                .buttonStyle(.plain)
        } else {
            ContactDetailText(label: row.label, value: row.value).padding(.vertical, 7)
        }
    }

    private func pressable(_ row: ContactDetailRow, icon: String, note: String? = nil) -> some View {
        HStack(spacing: 12) {
            ContactDetailText(label: row.label, value: row.value, note: note)
            Image(systemName: icon)
                .font(.scaled(IconSize.small, weight: .medium))
                .foregroundStyle(BrandColor.muted500)
                .accessibilityHidden(true)
        }
        .multilineTextAlignment(.leading)
        .padding(.vertical, 7)
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }

    @ViewBuilder
    private func numberActions(_ number: String, isOptedOut: Bool) -> some View {
        if !isOptedOut {
            if let onText { Button(t("contactsTasks.textAction")) { onText(number) } }
            if let onCall { Button(t("contactsTasks.phoneCall")) { onCall(number) } }
        }
        Button(t("contactsTasks.copyNumber")) { copyPhoneNumber(number, locale: appLocale) }
    }
}

private struct ContactDetailLabel: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.golos(13))
            .foregroundStyle(BrandColor.muted500)
    }
}

/// A small grey label over what it names.
struct ContactDetailText: View {
    let label: String
    let value: String
    var note: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            ContactDetailLabel(text: label)
            Text(value)
                .font(.golos(15))
                .foregroundStyle(BrandColor.ink)
            if let note {
                Text(note)
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted500)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

private struct ContactTagChip: View {
    let name: String

    var body: some View {
        Text(name)
            .font(.golos(13))
            .foregroundStyle(BrandColor.ink)
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(BrandColor.insetDeep, in: Capsule())
    }
}
