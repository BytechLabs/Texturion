import SwiftUI

/// What can be done to the picked contacts. Shown only while some are.
@MainActor
struct ContactSelectionBar: View {
    let mutations: ContactMutations
    let deletion: RecordDeletionRepository
    let companyId: String
    let picked: [Contact]
    let shownCount: Int
    let tags: [Tag]
    let role: String?
    let isExporting: Bool
    /// The menu of the one contact picked, the same one its own page has.
    let actionsForOne: @MainActor (Contact) -> [RecordAction]
    let onActionForOne: @MainActor (_ actionId: String, _ contact: Contact) -> Void
    let onSelectAll: @MainActor () -> Void
    let onClear: @MainActor () -> Void
    let onExport: @MainActor () -> Void
    let onMerge: @MainActor (DuplicatePair) -> Void
    /// The contacts changed: read the list again.
    let onChanged: @MainActor () -> Void
    let onNotice: @MainActor (_ text: String, _ undo: (@MainActor () async throws -> Void)?) -> Void

    @State private var isWorking = false
    @State private var isConfirmingDelete = false

    @Environment(\.appLocale) private var appLocale

    private var isBusy: Bool { isWorking || isExporting }
    private var single: Contact? { picked.count == 1 ? picked.first : nil }
    private var canTag: Bool { MemberRole.has(role, Capability.conversationsNote) }
    private var canExport: Bool { MemberRole.has(role, Capability.contactsBulk) }
    private var canDelete: Bool { RecordDeletion.canDelete(role: role) }
    private var canMerge: Bool {
        picked.count == 2 && MemberRole.atLeast(role, required: MemberRole.admin)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            topRow
            HStack(spacing: 8) {
                if canTag, !tags.isEmpty { tagsMenu }
                if canExport {
                    BulkActionButton(
                        title: t("contactsTasks.exportCsv"), disabled: isBusy, action: onExport
                    )
                }
                if picked.count < shownCount {
                    BulkActionButton(
                        title: t("contactsTasks.selectAllContacts", ["count": String(shownCount)]),
                        disabled: isBusy,
                        action: onSelectAll
                    )
                }
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(BrandColor.cream)
        .confirmDialog(
            t("contactsTasks.deleteContactsTitle", ["count": String(picked.count)]),
            isPresented: $isConfirmingDelete,
            message: t("contactsTasks.deleteContactsBody"),
            confirmLabel: t("common.delete"),
            onConfirm: deletePicked
        )
    }

    private var topRow: some View {
        HStack(spacing: 10) {
            Button(action: onClear) {
                Image(systemName: "xmark")
                    .font(.scaled(IconSize.small, weight: .semibold))
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(isBusy)
            .accessibilityLabel(t("inbox.bulkClearSelectionAria"))

            Text(t("contactsTasks.contactsSelected", ["count": String(picked.count)]))
                .font(.golos(13, weight: .semibold))
                .foregroundStyle(BrandColor.ink)

            Spacer()

            if isBusy { ProgressView() }
            if single != nil || canMerge || canDelete { moreMenu }
        }
    }

    private var moreMenu: some View {
        Menu {
            if let single {
                RecordMenuContent(
                    actions: actionsForOne(single),
                    onSelect: { actionId, _ in onActionForOne(actionId, single) }
                )
            } else {
                if canMerge {
                    Button(t("contactsTasks.merge"), action: mergePicked)
                }
                if canDelete {
                    Button(t("common.delete"), role: .destructive) { isConfirmingDelete = true }
                }
            }
        } label: {
            Image(systemName: "ellipsis")
                .font(.scaled(IconSize.small, weight: .semibold))
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .disabled(isBusy)
        .accessibilityLabel(moreActionsLabel)
    }

    private var tagsMenu: some View {
        TagsMenu(tags: tags, selectedTagIds: picked.map { ($0.tags ?? []).map(\.id) }, onToggle: changeTag)
            .menuStyle(.button)
            .buttonStyle(.plain)
            .bulkActionPill()
            .disabled(isBusy)
    }

    private var moreActionsLabel: String {
        guard let single else { return t("inbox.bulkMoreAria") }
        let name = single.name ?? ""
        return t("recordMenu.moreActionsFor", ["name": name.isBlank ? formatPhone(single.phone_e164) : name])
    }

    private func mergePicked() {
        guard picked.count == 2 else { return }
        onMerge(DuplicatePair(
            contact_a: picked[0].id,
            name_a: picked[0].name,
            phone_a: picked[0].phone_e164,
            contact_b: picked[1].id,
            name_b: picked[1].name,
            phone_b: picked[1].phone_e164,
            reason: ""
        ))
    }

    private func changeTag(_ tag: Tag, isAdding: Bool) {
        let one = isAdding ? "contactsTasks.contactsTaggedOne" : "contactsTasks.contactsUntaggedOne"
        let many = isAdding ? "contactsTasks.contactsTaggedMany" : "contactsTasks.contactsUntaggedMany"
        change(
            { ids in
                try await mutations.changeTag(
                    companyId: companyId, ids: ids, tagId: tag.id, isAdding: isAdding
                )
            },
            undo: { changed in
                _ = try await mutations.changeTag(
                    companyId: companyId, ids: changed, tagId: tag.id, isAdding: !isAdding
                )
            },
            summary: { count in t(count == 1 ? one : many, ["tag": tag.name, "count": String(count)]) }
        )
    }

    private func deletePicked() {
        Haptics.reject()
        change(
            { ids in try await mutations.deleteAll(companyId: companyId, ids: ids) },
            undo: { deleted in
                for id in deleted {
                    try await deletion.restore(companyId: companyId, kind: .contact, id: id)
                }
            },
            summary: { count in
                t(
                    count == 1 ? "trash.contactDeleted" : "contactsTasks.contactsDeletedMany",
                    ["count": String(count)]
                )
            }
        )
    }

    /// `apply` answers with the ids it really changed, and only those go to `undo`.
    private func change(
        _ apply: @escaping @MainActor ([String]) async throws -> [String],
        undo: @escaping @MainActor ([String]) async throws -> Void,
        summary: @escaping @MainActor (Int) -> String
    ) {
        let ids = picked.map(\.id)
        isWorking = true
        Task {
            do {
                let changed = try await apply(ids)
                onClear()
                onChanged()
                if changed.isEmpty {
                    onNotice(t("contactsTasks.bulkFailed"), nil)
                } else {
                    onNotice(summary(changed.count)) { try await undo(changed) }
                }
            } catch {
                onNotice(error.userMessage, nil)
            }
            isWorking = false
        }
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}
