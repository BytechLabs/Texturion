import SwiftUI

/// Two contacts that look like one person, as one row above the list. There is nothing at all
/// when nobody is here twice.
@MainActor
struct DuplicateContactsRow: View {
    let mutations: ContactMutations
    let companyId: String
    /// What the list has read, for what tells the two apart.
    let contacts: [Contact]
    /// Stays where it is while rows are picked, so the list doesn't move.
    let isPicking: Bool
    /// #695: with the id of the record that was folded in, which is what Undo acts on.
    let onMerged: @MainActor (ContactMergeResult, String) -> Void

    @State private var pairs: [DuplicatePair] = []
    @State private var refreshKey = 0
    @State private var merging: DuplicatePair?

    var body: some View {
        // Not a Group: the read below hangs off this view, which has to exist with nothing in it.
        VStack(spacing: 0) {
            if !pairs.isEmpty {
                DuplicatePairRows(pairs: pairs) { merging = $0 }
                    .disabled(isPicking)
            }
        }
        .task(id: "\(companyId)|\(refreshKey)") {
            // Nobody asked for this, so it says nothing when it can't be read.
            pairs = (try? await mutations.duplicates(companyId: companyId))?.data ?? []
        }
        .sheet(item: $merging) { pair in
            MergeContactsSheet(
                mutations: mutations, companyId: companyId, pair: pair, contacts: contacts
            ) { result, foldedId in
                Haptics.confirm()
                merging = nil
                refreshKey += 1
                onMerged(result, foldedId)
            }
        }
    }
}

/// The first pair, and the others behind a button.
struct DuplicatePairRows: View {
    let pairs: [DuplicatePair]
    let onOpen: @MainActor (DuplicatePair) -> Void

    @State private var isShowingAll = false

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        let shown = isShowingAll ? pairs : Array(pairs.prefix(1))
        VStack(spacing: 8) {
            PaperCard {
                VStack(spacing: 0) {
                    ForEach(shown) { pair in
                        if pair.id != shown.first?.id { RowDivider() }
                        row(pair)
                    }
                }
                .padding(.horizontal, 15)
            }
            if pairs.count > shown.count {
                Button(
                    AppStrings.translate(
                        appLocale, "contactsTasks.showMorePairs",
                        ["count": groupDigits(pairs.count - shown.count, locale: appLocale)]
                    )
                ) { isShowingAll = true }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
            }
        }
        .padding(.horizontal, 18)
        .padding(.top, 6)
        .padding(.bottom, 4)
    }

    private func row(_ pair: DuplicatePair) -> some View {
        let numbers = AppStrings.translate(
            appLocale, "contactsTasks.twoNumbers",
            ["first": formatPhone(pair.phone_a), "second": formatPhone(pair.phone_b)]
        )
        return ItemRow(
            title: duplicateTitle(pair, locale: appLocale),
            detail: TimedText(visible: numbers, spoken: numbers)
        ) { onOpen(pair) }
    }
}

/// "Dana Reyes is here twice" when both have that name.
func duplicateTitle(_ pair: DuplicatePair, locale: String) -> String {
    let first = pair.name_a?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    let second = pair.name_b?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    guard !first.isEmpty, first.localizedCaseInsensitiveCompare(second) == .orderedSame else {
        return AppStrings.translate(locale, "contactsTasks.twoLookLikeOne")
    }
    return AppStrings.translate(locale, "contactsTasks.isHereTwice", ["name": first])
}

/// A contact as somebody recognises it: the name if there is one, else the number.
func describeContact(_ name: String?, _ phone: String) -> String {
    let trimmed = name?.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let trimmed, !trimmed.isEmpty else { return formatPhone(phone) }
    return "\(trimmed) (\(formatPhone(phone)))"
}

/// One of the two in a merge: the name, the number under it, and when they last wrote or called.
/// A contact without a name goes by its number, which is then not said twice.
func mergeChoice(
    id: String, name: String?, phone: String, lastActivityAt: String?, locale: String
) -> ChoiceOption<String> {
    let number = formatPhone(phone)
    let name = name?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    let lastActive = lastActivityAt.map { at in
        AppStrings.translate(locale, "contactsTasks.lastActiveWhen", ["when": momentInWords(at, locale: locale)])
    }
    let detail = [name.isEmpty ? nil : number, lastActive].compactMap { $0 }.joined(separator: "\n")
    return ChoiceOption(
        id,
        title: name.isEmpty ? number : name,
        detail: detail.isEmpty ? nil : detail,
        phoneNumber: name.isEmpty ? phone : nil
    )
}

/// Which of the two stays. The first one starts chosen, and an Undo follows.
@MainActor
struct MergeContactsSheet: View {
    let mutations: ContactMutations
    let companyId: String
    let pair: DuplicatePair
    /// What the list has read, for what tells the two apart.
    let contacts: [Contact]
    let onMerged: @MainActor (ContactMergeResult, String) -> Void

    @State private var survivorId: String
    @State private var isSaving = false
    @State private var error: String?

    @Environment(\.dismiss) private var dismiss
    @Environment(\.appLocale) private var appLocale

    init(
        mutations: ContactMutations,
        companyId: String,
        pair: DuplicatePair,
        contacts: [Contact],
        onMerged: @escaping @MainActor (ContactMergeResult, String) -> Void
    ) {
        self.mutations = mutations
        self.companyId = companyId
        self.pair = pair
        self.contacts = contacts
        self.onMerged = onMerged
        _survivorId = State(initialValue: pair.contact_a)
    }

    private var foldedId: String {
        survivorId == pair.contact_a ? pair.contact_b : pair.contact_a
    }

    private var options: [ChoiceOption<String>] {
        [
            (pair.contact_a, pair.name_a, pair.phone_a),
            (pair.contact_b, pair.name_b, pair.phone_b),
        ].map { id, name, phone in
            mergeChoice(
                id: id, name: name, phone: phone,
                lastActivityAt: contacts.first { $0.id == id }?.last_activity_at, locale: appLocale
            )
        }
    }

    var body: some View {
        ConfirmSheet(
            title: AppStrings.translate(appLocale, "contactsTasks.mergeKeepWhich"),
            message: nil,
            confirmLabel: AppStrings.translate(appLocale, "contactsTasks.merge"),
            pending: isSaving,
            error: error,
            onConfirm: merge,
            onDismiss: { dismiss() }
        ) {
            ChoiceCards(options: options, selected: survivorId, enabled: !isSaving) { survivorId = $0 }
                .padding(.top, 10)
            Text(AppStrings.translate(appLocale, "contactsTasks.mergeEverythingMoves"))
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted600)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 10)
        }
    }

    private func merge() {
        isSaving = true
        error = nil
        let foldedId = self.foldedId
        Task {
            do {
                let result = try await mutations.merge(
                    companyId: companyId, fromContactId: foldedId, intoContactId: survivorId
                )
                onMerged(result, foldedId)
            } catch {
                self.error = error.userMessage
            }
            isSaving = false
        }
    }
}
