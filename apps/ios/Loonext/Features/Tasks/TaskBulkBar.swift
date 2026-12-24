import SwiftUI

/// One change to every selected task.
enum TaskBulkChange: Equatable, Sendable {
    case markDone, markNotDone, unassign, delete
    /// Adds these people. Nobody comes off a task.
    case assign([String])
    case setPriority(TaskPriority)
    case addTag(String)
    case removeTag(String)

    /// The POST /v1/tasks/bulk body.
    func body(ids: [String]) -> JSONValue {
        var body: [String: JSONValue] = ["ids": .array(ids.map { .string($0) })]
        switch self {
        case .markDone:
            body["action"] = .string("mark_done")
        case .markNotDone:
            body["action"] = .string("mark_undone")
        case .assign(let people):
            body["action"] = .string("assign")
            body["assignee_ids"] = .array(people.map { .string($0) })
        case .unassign:
            // The route reads the null as nobody.
            body["action"] = .string("assign")
            body["target_user_id"] = .null
        case .setPriority(let priority):
            body["action"] = .string("set_priority")
            body["priority"] = .string(priority.rawValue)
        case .addTag(let tagId):
            body["action"] = .string("add_label")
            body["tag_id"] = .string(tagId)
        case .removeTag(let tagId):
            body["action"] = .string("remove_label")
            body["tag_id"] = .string(tagId)
        case .delete:
            body["action"] = .string("delete")
        }
        return .object(body)
    }

    /// The verb in the result, for one task and for several.
    private var verbKeys: (one: String, many: String) {
        switch self {
        case .markDone: return ("contactsTasks.bulkMarkedDoneOne", "contactsTasks.bulkMarkedDoneMany")
        case .markNotDone: return ("contactsTasks.bulkMarkedNotDoneOne", "contactsTasks.bulkMarkedNotDoneMany")
        case .assign: return ("contactsTasks.bulkAssignedOne", "contactsTasks.bulkAssignedMany")
        case .unassign: return ("contactsTasks.bulkUnassignedOne", "contactsTasks.bulkUnassignedMany")
        case .setPriority: return ("contactsTasks.bulkPrioritySetOne", "contactsTasks.bulkPrioritySetMany")
        case .addTag: return ("contactsTasks.bulkLabelAddedOne", "contactsTasks.bulkLabelAddedMany")
        case .removeTag: return ("contactsTasks.bulkLabelRemovedOne", "contactsTasks.bulkLabelRemovedMany")
        case .delete: return ("contactsTasks.bulkDeletedOne", "contactsTasks.bulkDeletedMany")
        }
    }

    func message(for result: BulkTasksResult, locale: String?) -> String {
        let message = bulkResultMessage(
            verb: AppStrings.translate(locale, verbKeys.one),
            verbMany: AppStrings.translate(locale, verbKeys.many),
            applied: result.applied.count,
            failed: result.failed.count,
            matched: result.matched,
            capped: result.capped,
            nounOne: AppStrings.translate(locale, "contactsTasks.bulkTaskOne"),
            nounMany: AppStrings.translate(locale, "contactsTasks.bulkTaskMany"),
            locale: locale
        )
        guard result.failed.contains(where: { $0.reason == "too_many_assignees" }) else { return message }
        return message + AppStrings.translate(
            locale, "contactsTasks.bulkTooManyAssignees", ["max": String(taskAssigneeMax)]
        )
    }
}

/// Shown while selecting tasks. An action ends the selection, and so does Cancel.
struct TaskBulkBar: View {
    /// The open tasks on the page, which "Select all" takes.
    let tasks: [TaskItem]
    @Binding var selection: Set<String>?
    let tags: [Tag]
    let showsPeople: Bool
    let canDelete: Bool
    let saving: Bool
    let onAssign: @MainActor () -> Void
    let onChange: @MainActor (TaskBulkChange) -> Void

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    private var selected: Set<String> { selection ?? [] }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            countRow
            WrappingRows(spacing: 16, lineSpacing: 4) {
                Button(text("contactsTasks.markDone")) { onChange(.markDone) }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                if showsPeople {
                    Button(text("contactsTasks.assign"), action: onAssign)
                        .frame(minHeight: 44)
                }
                Menu(text("contactsTasks.bulkMore")) { moreActions }
                    .frame(minHeight: 44)
            }
            .disabled(selected.isEmpty || saving)
        }
        .font(.golos(14, weight: .medium))
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(BrandColor.insetDeep, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }

    private var countRow: some View {
        let large = dynamicTypeSize.isAccessibilitySize
        let layout = large
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0))
            : AnyLayout(HStackLayout(spacing: 16))
        return layout {
            Text(text("contactsTasks.selectedCount", ["count": String(selected.count)]))
                .foregroundStyle(BrandColor.ink)
                .monospacedDigit()
            if !tasks.allSatisfy({ selected.contains($0.id) }) {
                Button(text("contactsTasks.selectAll", ["count": String(tasks.count)])) {
                    selection = Set(tasks.map(\.id))
                }
                .frame(minHeight: 44)
            }
            if !large { Spacer(minLength: 0) }
            Button(text("common.cancel")) { selection = nil }
                .frame(minHeight: 44)
        }
        .disabled(saving)
    }

    @ViewBuilder
    private var moreActions: some View {
        Button(text("contactsTasks.markNotDone")) { onChange(.markNotDone) }
        if showsPeople {
            Button(text("contactsTasks.unassign")) { onChange(.unassign) }
        }
        Menu(text("contactsTasks.bulkSetPriority")) {
            ForEach(TaskPriority.rankedForMenus) { priority in
                Button(text(priority.labelKey)) { onChange(.setPriority(priority)) }
            }
        }
        if !tags.isEmpty {
            Menu(text("contactsTasks.labels")) {
                ForEach(tags, id: \.id) { tag in tagButton(tag) }
            }
        }
        if canDelete {
            Button(text("common.delete"), role: .destructive) { onChange(.delete) }
        }
    }

    private func tagButton(_ tag: Tag) -> some View {
        let state = tagSelectionState(
            itemTagIds: tasks.filter { selected.contains($0.id) }.map { $0.labelList.map(\.id) },
            tagId: tag.id
        )
        let icon: String
        switch state {
        case .all: icon = "checkmark"
        case .absent: icon = "circle"
        default: icon = "minus"
        }
        return Button {
            onChange(tagToggleAction(state) == "remove" ? .removeTag(tag.id) : .addTag(tag.id))
        } label: {
            Label(tag.name, systemImage: icon)
        }
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}
