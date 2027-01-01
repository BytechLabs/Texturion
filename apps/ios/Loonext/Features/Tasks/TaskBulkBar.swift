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

    /// What was done, to one task and to several.
    private var doneKeys: (one: String, many: String) {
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
        var message = bulkResultMessage(
            one: doneKeys.one,
            many: doneKeys.many,
            applied: result.applied.count,
            failed: result.failed.count,
            matched: result.matched,
            capped: result.capped,
            locale: locale
        )
        if result.customersTold == 1 {
            message += ". " + AppStrings.translate(locale, "contactsTasks.bulkDeletedTellsOne")
        } else if result.customersTold > 1 {
            message += ". " + AppStrings.translate(
                locale, "contactsTasks.bulkDeletedTellsMany", ["count": String(result.customersTold)]
            )
        }
        guard result.failed.contains(where: { $0.reason == "too_many_assignees" }) else { return message }
        return message + AppStrings.translate(
            locale, "contactsTasks.bulkTooManyAssignees", ["max": String(taskAssigneeMax)]
        )
    }
}

/// Shown while selecting tasks. An action ends the selection, and so does the X.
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

    private var selected: Set<String> { selection ?? [] }
    private var hasSelected: Bool { !selected.isEmpty }
    private var hasDone: Bool { !selected.isSubset(of: tasks.map(\.id)) }

    var body: some View {
        SelectionBar(
            count: selected.count,
            onLeave: { selection = nil },
            main: .button(
                title: AppStrings.translate(appLocale, "contactsTasks.bulkMarkDone"),
                systemImage: "checkmark",
                isEnabled: hasSelected
            ) { onChange(.markDone) },
            isBusy: saving
        ) {
            RecordMenuContent(actions: actions, onSelect: run)
            if hasSelected, !tags.isEmpty {
                TagsMenu(
                    tags: tags,
                    selectedTagIds: tasks.filter { selected.contains($0.id) }.map { $0.labelList.map(\.id) }
                ) { tag, isAdding in
                    onChange(isAdding ? .addTag(tag.id) : .removeTag(tag.id))
                }
            }
            RecordMenuContent(
                actions: [
                    RecordAction(
                        id: "delete", labelKey: "common.delete", group: .danger,
                        allowed: hasSelected && canDelete, destructive: true
                    ),
                ],
                onSelect: run
            )
        }
    }

    private var actions: [RecordAction] {
        [
            RecordAction(
                id: "select-all", labelKey: "contactsTasks.selectAll", group: .primary,
                allowed: tasks.contains { !selected.contains($0.id) }, count: tasks.count
            ),
            action("assign", "contactsTasks.assign", allowed: showsPeople),
            action("unassign", "contactsTasks.unassign", allowed: showsPeople),
            action(
                "priority", "contactsTasks.bulkSetPriority",
                choices: TaskPriority.rankedForMenus.map { RecordSubAction(id: $0.rawValue, labelKey: $0.labelKey) }
            ),
            action("not-done", "contactsTasks.markNotDone", allowed: hasDone),
        ]
    }

    private func action(
        _ id: String, _ labelKey: String, allowed: Bool = true, choices: [RecordSubAction] = []
    ) -> RecordAction {
        RecordAction(id: id, labelKey: labelKey, group: .state, allowed: hasSelected && allowed, submenu: choices)
    }

    private func run(_ actionId: String, _ choiceId: String?) {
        switch actionId {
        case "select-all": selection = Set(tasks.map(\.id))
        case "assign": onAssign()
        case "unassign": onChange(.unassign)
        case "priority":
            if let priority = choiceId.flatMap(TaskPriority.init(rawValue:)) { onChange(.setPriority(priority)) }
        case "not-done": onChange(.markNotDone)
        default: onChange(.delete)
        }
    }
}
