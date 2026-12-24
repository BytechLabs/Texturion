import SwiftUI

let leadSourcesAnchor = "lead-sources"

/// The picker's value for a number no source is on: a menu can't hold an empty choice.
private let notTracked = ""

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

/// Where customers come from. A source on a number counts every call and text to it, so the
/// numbers come first; the list itself is only named and tidied.
@MainActor
struct LeadSourceSettingsCard: View {
    let scope: SettingsScope
    let numbers: [PhoneNumberSummary]

    /// Nil until the list has loaded.
    @State private var sources: [LeadSource]?
    @State private var renamingId: String?
    @State private var isTyping = false
    @State private var showsArchived = false

    @Environment(\.appLocale) private var appLocale

    private var repo: MessagingRepository { MessagingRepository(api: scope.graph.api) }
    private var canEdit: Bool { MemberRole.has(scope.role, Capability.settingsManage) }

    var body: some View {
        VStack(spacing: 0) {
            if let sources, !sources.isEmpty || canEdit {
                card(sources)
            }
        }
        .task(id: scope.companyId) {
            do {
                try await load()
            } catch {
                if !Task.isCancelled { scope.showMessage(error.userMessage) }
            }
        }
    }

    private func card(_ sources: [LeadSource]) -> some View {
        let active = sources.filter { $0.archived_at == nil }
        let archived = sources.filter { $0.archived_at != nil }
        let lines = numbers.filter { $0.status == NumberStatus.active }
        // One number carries every customer, so a source on it says nothing about any of them.
        let isTracking = sources.contains { !$0.number_ids.isEmpty }
        let showsNumbers = canEdit && !active.isEmpty && (lines.count > 1 || isTracking)

        return SettingsCard(
            title: t("settings.leadSourcesTitle"),
            anchor: leadSourcesAnchor,
            description: sources.isEmpty
                ? t("settings.leadSourcesEmpty")
                : (showsNumbers ? t("settings.leadSourcesDescription") : nil)
        ) {
            VStack(alignment: .leading, spacing: 16) {
                if showsNumbers {
                    VStack(spacing: 4) {
                        ForEach(lines, id: \.id) { number in numberRow(number, active) }
                    }
                }
                if !active.isEmpty {
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(active) { source in sourceRow(source) }
                    }
                }
                if canEdit {
                    addRow(taken: sources)
                    if !archived.isEmpty { archivedRows(archived) }
                }
            }
        }
    }

    private func numberRow(_ number: PhoneNumberSummary, _ active: [LeadSource]) -> some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 1) {
                if let label = number.label {
                    Text(label)
                        .font(.golos(14))
                        .foregroundStyle(BrandColor.ink)
                }
                Text(formatPhone(number.number_e164))
                    .font(.golos(12.5))
                    .foregroundStyle(BrandColor.muted600)
            }
            .phoneNumberCopyOnHold(number.number_e164)
            Spacer(minLength: 8)
            SelectField(
                options: [SelectOption(notTracked, title: t("settings.leadSourceNotTracked"))]
                    + active.map { SelectOption($0.id, title: $0.name) },
                selected: active.first { $0.number_ids.contains(number.id) }?.id ?? notTracked,
                label: number.label ?? formatPhone(number.number_e164),
                onSelect: { choice in moveNumber(number.id, to: choice == notTracked ? nil : choice) }
            )
        }
    }

    @ViewBuilder
    private func sourceRow(_ source: LeadSource) -> some View {
        if renamingId == source.id {
            LeadSourceNameForm(
                initialName: source.name,
                saveLabel: t("common.save"),
                onSave: { name in
                    try await repo.renameLeadSource(companyId: scope.companyId, id: source.id, name: name)
                    try await load()
                },
                onClose: { renamingId = nil }
            )
        } else {
            HStack(spacing: 8) {
                Text(source.name)
                    .font(.golos(14))
                    .foregroundStyle(BrandColor.ink)
                    .lineLimit(1)
                Spacer(minLength: 8)
                if canEdit { sourceMenu(source) }
            }
            .frame(minHeight: 44)
        }
    }

    private func sourceMenu(_ source: LeadSource) -> some View {
        Menu {
            RecordMenuContent(
                actions: [
                    RecordAction(id: "rename", labelKey: "settings.leadSourceRenameAction", group: .primary),
                    RecordAction(id: "archive", labelKey: "settings.leadSourceArchiveAction", group: .primary),
                ],
                onSelect: { action, _ in
                    if action == "rename" { renamingId = source.id } else { setArchived(source, true) }
                }
            )
        } label: {
            Image(systemName: "ellipsis")
                .font(.scaled(IconSize.small, weight: .semibold))
                .foregroundStyle(BrandColor.muted600)
                .frame(width: 44, height: 44, alignment: .trailing)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(t("recordMenu.moreActionsFor", ["name": source.name]))
    }

    /// The usual places are one press each; anything else is typed.
    @ViewBuilder
    private func addRow(taken: [LeadSource]) -> some View {
        if isTyping {
            LeadSourceNameForm(
                saveLabel: t("settings.addAction"),
                onSave: { name in
                    try await repo.createLeadSource(companyId: scope.companyId, name: name)
                    try await load()
                },
                onClose: { isTyping = false }
            )
        } else {
            let names = Set(taken.map { $0.name.lowercased() })
            let suggestions = suggestionKeys.map { t($0) }.filter { !names.contains($0.lowercased()) }
            WrappingRows(spacing: 8) {
                ForEach(suggestions, id: \.self) { name in
                    ChoiceChip(label: name, chosen: false, systemImage: "plus", minHeight: 36) {
                        save { try await repo.createLeadSource(companyId: scope.companyId, name: name) }
                    }
                }
                ChoiceChip(
                    label: t("settings.leadSourceOther"), chosen: false, systemImage: "plus", minHeight: 36
                ) { isTyping = true }
            }
        }
    }

    private func archivedRows(_ archived: [LeadSource]) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Button { showsArchived.toggle() } label: {
                HStack(spacing: 4) {
                    Text(t("settings.leadSourcesArchived", ["count": String(archived.count)]))
                    Image(systemName: showsArchived ? "chevron.up" : "chevron.down")
                        .font(.scaled(IconSize.small))
                        .accessibilityHidden(true)
                }
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted600)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if showsArchived {
                ForEach(archived) { source in
                    HStack(spacing: 8) {
                        Text(source.name)
                            .font(.golos(14))
                            .foregroundStyle(BrandColor.muted600)
                            .lineLimit(1)
                        Spacer(minLength: 8)
                        Button(t("settings.leadSourceRestoreAction")) { setArchived(source, false) }
                            .buttonStyle(.plain)
                            .font(.golos(14, weight: .medium))
                            .foregroundStyle(BrandColor.olive)
                    }
                    .frame(minHeight: 44)
                }
            }
        }
    }

    private func load() async throws {
        sources = try await repo.leadSources(companyId: scope.companyId)
    }

    private func moveNumber(_ numberId: String, to sourceId: String?) {
        save {
            sources = leadSources(sources ?? [], movingNumber: numberId, to: sourceId)
            _ = try await scope.repo.setNumberIdentity(
                scope.companyId,
                numberId: numberId,
                body: .object(["lead_source_id": sourceId.map { JSONValue.string($0) } ?? .null])
            )
        }
    }

    private func setArchived(_ source: LeadSource, _ archived: Bool) {
        save { try await repo.setLeadSourceArchived(companyId: scope.companyId, id: source.id, archived: archived) }
    }

    /// Runs the change and reads the list again, saying why when it fails.
    private func save(_ change: @escaping @MainActor () async throws -> Void) {
        let before = sources
        Task {
            do {
                try await change()
                try await load()
            } catch {
                sources = before
                scope.showMessage(error.userMessage)
            }
        }
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}
