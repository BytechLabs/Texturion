import Observation
import SwiftUI

let leadSourcesAnchor = "lead-sources"

private let suggestionKeys = [
    "settings.leadSourceTruck",
    "settings.leadSourceYardSign",
    "settings.leadSourceGoogle",
    "settings.leadSourceFacebook",
    "settings.leadSourceWordOfMouth",
]

/// The sources with a number moved to `sourceId`, or off every source when that is nil.
func leadSources(_ sources: [LeadSource], movingNumber numberId: String, to sourceId: String?) -> [LeadSource] {
    sources.map { source in
        var moved = source
        moved.number_ids.removeAll { $0 == numberId }
        if source.id == sourceId { moved.number_ids.append(numberId) }
        return moved
    }
}

/// The workspace's sources, which the numbers and the list of sources both show and change.
@MainActor
@Observable
final class LeadSourceList {
    private let scope: SettingsScope
    private let repo: MessagingRepository

    /// Nil until they have loaded.
    private(set) var all: [LeadSource]?

    init(scope: SettingsScope) {
        self.scope = scope
        repo = MessagingRepository(api: scope.graph.api)
    }

    var active: [LeadSource] { (all ?? []).filter { $0.archived_at == nil } }
    var archived: [LeadSource] { (all ?? []).filter { $0.archived_at != nil } }

    func source(ofNumber numberId: String) -> LeadSource? {
        active.first { $0.number_ids.contains(numberId) }
    }

    /// The only number carries every customer, so a source on it says nothing about any of them.
    func asksAboutNumbers(count: Int) -> Bool {
        guard let all else { return false }
        return count > 1 || all.contains { !$0.number_ids.isEmpty }
    }

    func load() async throws {
        all = try await repo.leadSources(companyId: scope.companyId)
    }

    /// Adds a source, and puts a number on it when there is one.
    func add(_ name: String, onNumber numberId: String? = nil) async throws {
        let added = try await repo.createLeadSource(companyId: scope.companyId, name: name)
        if let numberId { try await setSource(ofNumber: numberId, to: added.id) }
        try await load()
    }

    func rename(_ id: String, to name: String) async throws {
        try await repo.renameLeadSource(companyId: scope.companyId, id: id, name: name)
        try await load()
    }

    func setArchived(_ id: String, _ archived: Bool) {
        save { [self] in
            try await repo.setLeadSourceArchived(companyId: scope.companyId, id: id, archived: archived)
            try await load()
        }
    }

    /// Puts a number on a source, or on none.
    func moveNumber(_ numberId: String, to sourceId: String?) {
        save { [self] in
            all = leadSources(all ?? [], movingNumber: numberId, to: sourceId)
            try await setSource(ofNumber: numberId, to: sourceId)
            try await load()
        }
    }

    /// Runs the change, and puts the list back and says why when it fails.
    func save(_ change: @escaping @MainActor () async throws -> Void) {
        let before = all
        Task {
            do {
                try await change()
            } catch {
                all = before
                scope.showMessage(error.userMessage)
            }
        }
    }

    private func setSource(ofNumber numberId: String, to sourceId: String?) async throws {
        _ = try await scope.repo.setNumberIdentity(
            scope.companyId,
            numberId: numberId,
            body: .object(["lead_source_id": sourceId.map { JSONValue.string($0) } ?? .null])
        )
    }
}

/// The list of places customers come from, behind one row. Which number is on which is
/// chosen on the number itself (`NumberSourceSheet`).
struct LeadSourceSettingsCard: View {
    let sources: LeadSourceList

    @State private var isOpen = false

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if sources.all != nil {
            PaperCard {
                SettingsRowAnchor(anchor: leadSourcesAnchor) {
                    ItemRow(
                        title: AppStrings.translate(appLocale, "settings.leadSourcesTitle"),
                        detail: TimedText(visible: detail, spoken: detail),
                        onOpen: { isOpen = true }
                    )
                    .padding(.horizontal, 16)
                    .padding(.vertical, 4)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 6)
            .sheet(isPresented: $isOpen) { SourcesSheet(sources: sources) }
        }
    }

    private var detail: String {
        sources.active.isEmpty
            ? AppStrings.translate(appLocale, "settings.leadSourcesEmpty")
            : sources.active.map(\.name).joined(separator: ", ")
    }
}

/// The list, or what can be done with the source pressed in it.
private struct SourcesSheet: View {
    let sources: LeadSourceList

    @State private var opened: LeadSource?
    @State private var isRenaming = false
    @State private var showsArchived = false

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SettingSheet(title: opened?.name ?? t("settings.leadSourcesTitle")) {
            if let opened {
                actions(opened)
            } else {
                list
            }
        }
    }

    @ViewBuilder
    private var list: some View {
        rows(sources.active)
        AddSourceRow(
            taken: sources.all ?? [],
            onAdd: { try await sources.add($0) },
            onAddSuggestion: { name in sources.save { try await sources.add(name) } }
        )
        .padding(.top, 12)
        if !sources.archived.isEmpty {
            Button { showsArchived.toggle() } label: {
                HStack(spacing: 4) {
                    Text(t("settings.leadSourcesArchived", ["count": String(sources.archived.count)]))
                    Image(systemName: showsArchived ? "chevron.up" : "chevron.down")
                        .accessibilityHidden(true)
                }
            }
            .buttonStyle(.secondary)
            .controlSize(.small)
            .padding(.top, 16)
            if showsArchived { rows(sources.archived) }
        }
    }

    private func rows(_ shown: [LeadSource]) -> some View {
        ForEach(shown) { source in
            if source.id != shown.first?.id { RowDivider() }
            ItemRow(title: source.name, onOpen: { opened = source })
        }
    }

    @ViewBuilder
    private func actions(_ source: LeadSource) -> some View {
        let isArchived = source.archived_at != nil
        if isRenaming {
            LeadSourceNameForm(
                initialName: source.name,
                saveLabel: t("common.save"),
                onSave: { try await sources.rename(source.id, to: $0) },
                onClose: {
                    isRenaming = false
                    opened = nil
                }
            )
        } else {
            if !isArchived {
                ItemRow(title: t("settings.leadSourceRenameAction"), onOpen: { isRenaming = true })
                RowDivider()
            }
            ItemRow(
                title: t(isArchived ? "settings.leadSourceRestoreAction" : "settings.leadSourceArchiveAction"),
                onOpen: {
                    sources.setArchived(source.id, !isArchived)
                    opened = nil
                }
            )
        }
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}

/// Where one number's customers come from. A choice is saved as it is made.
struct NumberSourceSheet: View {
    let numberId: String
    let sources: LeadSourceList
    let onChosen: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        SettingSheet(title: t("settings.numberSourceTitle"), message: t("settings.numberSourceNote")) {
            if !sources.active.isEmpty {
                ChoiceCards(
                    options: sources.active.map { ChoiceOption<String?>($0.id, title: $0.name) }
                        + [ChoiceOption<String?>(nil, title: t("settings.leadSourceNotTracked"))],
                    selected: .some(sources.source(ofNumber: numberId)?.id),
                    onSelect: { choice in
                        sources.moveNumber(numberId, to: choice)
                        onChosen()
                    }
                )
            }
            AddSourceRow(
                taken: sources.all ?? [],
                suggests: sources.active.isEmpty,
                onAdd: { name in
                    try await sources.add(name, onNumber: numberId)
                    onChosen()
                },
                onAddSuggestion: { name in
                    sources.save { try await sources.add(name, onNumber: numberId) }
                    onChosen()
                }
            )
            .padding(.top, 12)
        }
    }

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }
}

/// The usual places are one press each; anything else is typed.
private struct AddSourceRow: View {
    /// Whose names aren't suggested again.
    let taken: [LeadSource]
    var suggests = true
    let onAdd: @MainActor (String) async throws -> Void
    let onAddSuggestion: @MainActor (String) -> Void

    @State private var isTyping = false

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        if isTyping {
            LeadSourceNameForm(
                saveLabel: t("settings.addAction"),
                onSave: { try await onAdd($0) },
                onClose: { isTyping = false }
            )
        } else {
            let names = Set(taken.map { $0.name.lowercased() })
            let suggestions = suggests
                ? suggestionKeys.map(t).filter { !names.contains($0.lowercased()) } : []
            WrappingRows(spacing: 8) {
                ForEach(suggestions, id: \.self) { name in
                    ChoiceChip(label: name, chosen: false, systemImage: "plus", minHeight: 36) {
                        onAddSuggestion(name)
                    }
                }
                ChoiceChip(
                    label: t(suggestions.isEmpty ? "thread.addLeadSource" : "settings.leadSourceOther"),
                    chosen: false, systemImage: "plus", minHeight: 36
                ) { isTyping = true }
            }
        }
    }

    private func t(_ key: String) -> String { AppStrings.translate(appLocale, key) }
}
