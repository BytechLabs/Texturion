import SwiftUI
import UIKit

/// The link a task opens at on the web: the list with that task on top.
func taskLink(origin: URL, taskId: String) -> String {
    let encoded = taskId.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? taskId
    return "\(origin.absoluteString)/tasks?task=\(encoded)"
}

/// What a menu choice makes of a due date, as the API takes it.
func dueFields(_ choice: DueChoice, for task: TaskItem, clock: TaskClock) -> [String: JSONValue] {
    let day = quickDueDays(from: clock.today).first { $0.choice == choice }?.day
    let time = TaskDue(dueOn: task.due_on, dueAt: task.due_at, clock: clock)?.at
    return taskDueFields(day.map { TaskDue.on($0, keeping: time, clock: clock) })
}

/// #712: a task row's action menu. The task list provides it in the environment; a row
/// that finds none simply has no long-press menu.
struct TaskMenuHost {
    let actions: (TaskItem) -> [RecordAction]
    let perform: @MainActor (_ task: TaskItem, _ actionId: String, _ subId: String?) -> Void
}

private struct TaskMenuHostKey: EnvironmentKey {
    static var defaultValue: TaskMenuHost? { nil }
}

extension EnvironmentValues {
    var taskMenuHost: TaskMenuHost? {
        get { self[TaskMenuHostKey.self] }
        set { self[TaskMenuHostKey.self] = newValue }
    }
}

private struct TaskContextMenuModifier: ViewModifier {
    let task: TaskItem
    @Environment(\.taskMenuHost) private var host

    func body(content: Content) -> some View {
        if let host {
            content.recordContextMenu(host.actions(task)) { actionId, subId in
                host.perform(task, actionId, subId)
            }
        } else {
            content
        }
    }
}

extension View {
    /// #712: long-press / right-click opens the task's one action menu.
    func taskContextMenu(_ task: TaskItem) -> some View {
        modifier(TaskContextMenuModifier(task: task))
    }
}

/// The task menu's writes and its delete confirmation, owned once so every view that
/// draws a task runs the same ones.
///
/// Delete asks first with a plain confirmation, because a row does not carry the notes
/// and files the detail screen weighs before it asks. A repeating job deletes only the
/// occurrence that was pointed at, the same as the web row menu.
@MainActor
@Observable
final class TaskMenuController {
    /// The task awaiting a delete confirmation.
    var confirmingDelete: TaskItem?
    /// Opens the list of people for a task. Nil where nobody else could have it.
    var onAssign: (@MainActor (TaskItem) -> Void)?

    private let api: TaskMutations
    private let companyId: String
    private let canDelete: Bool
    private let onOpen: @MainActor (String) -> Void
    private let onToggleDone: @MainActor (TaskItem, Bool) -> Void
    private let onChanged: @MainActor () -> Void
    private let onError: @MainActor (String) -> Void

    init(
        api: TaskMutations,
        companyId: String,
        canDelete: Bool,
        onOpen: @escaping @MainActor (String) -> Void,
        onToggleDone: @escaping @MainActor (TaskItem, Bool) -> Void,
        onChanged: @escaping @MainActor () -> Void,
        onError: @escaping @MainActor (String) -> Void
    ) {
        self.api = api
        self.companyId = companyId
        self.canDelete = canDelete
        self.onOpen = onOpen
        self.onToggleDone = onToggleDone
        self.onChanged = onChanged
        self.onError = onError
    }

    /// The task's action list. A list row does not carry the viewer's level, so access to
    /// the source conversation is assumed; the server refuses what is not theirs.
    func actions(for task: TaskItem, clock: TaskClock) -> [RecordAction] {
        taskActions(
            TaskActionsInput(
                done: task.done,
                hasAccess: true,
                canDelete: canDelete,
                canOpen: true,
                canCopyLink: true,
                movesDue: !hasVisitAhead(task, clock: clock),
                hasDue: task.due_on != nil || task.due_at != nil,
                canAssign: onAssign != nil,
                allowedActions: task.allowed_actions
            )
        )
    }

    func perform(_ task: TaskItem, actionId: String, subId: String?, clock: TaskClock) {
        switch actionId {
        case TaskActionId.open:
            onOpen(task.id)
        case TaskActionId.copyLink:
            Haptics.tap()
            UIPasteboard.general.string = taskLink(origin: AppConfig.appOrigin, taskId: task.id)
        case TaskActionId.done:
            onToggleDone(task, !task.done)
        case TaskActionId.assign:
            onAssign?(task)
        case TaskActionId.due:
            guard let choice = subId.flatMap(DueChoice.init(rawValue:)) else { return }
            Haptics.tap()
            let fields = dueFields(choice, for: task, clock: clock)
            let scope = taskNeedsScope(task.repeatRule) ? "this" : nil
            Task {
                do {
                    try await api.update(
                        companyId: companyId,
                        taskId: task.id,
                        body: .object(fields),
                        scope: scope
                    )
                    onChanged()
                } catch {
                    onError(error.userMessage)
                }
            }
        case TaskActionId.delete:
            confirmingDelete = task
        default:
            break
        }
    }

    func confirmDelete(_ task: TaskItem) {
        confirmingDelete = nil
        Haptics.reject()
        let scope = taskNeedsScope(task.repeatRule) ? "this" : nil
        Task {
            do {
                try await api.delete(companyId: companyId, taskId: task.id, scope: scope)
                onChanged()
            } catch {
                onError(error.userMessage)
            }
        }
    }
}

extension View {
    /// The delete confirmation for `TaskMenuController`, mounted once outside any menu: a
    /// dialog mounted inside menu content unmounts the moment the menu closes.
    func taskMenuDeleteDialog(_ controller: TaskMenuController) -> some View {
        modifier(TaskMenuDeleteDialog(controller: controller))
    }
}

private struct TaskMenuDeleteDialog: ViewModifier {
    @Bindable var controller: TaskMenuController
    @Environment(\.appLocale) private var appLocale

    func body(content: Content) -> some View {
        content.confirmDialog(
            AppStrings.translate(appLocale, "contactsTasks.deleteTaskTitle"),
            item: $controller.confirmingDelete,
            message: { _ in AppStrings.translate(appLocale, "recordMenu.taskDeleteBody") },
            confirmLabel: AppStrings.translate(appLocale, "contactsTasks.deleteTask")
        ) { task in
            controller.confirmDelete(task)
        }
    }
}

/// Puts the task menu in the environment and mounts its delete confirmation, once the
/// controller exists.
struct TaskMenuInstaller: ViewModifier {
    let controller: TaskMenuController?
    @Environment(\.workspaceZone) private var workspaceZone

    func body(content: Content) -> some View {
        if let controller {
            content
                .environment(
                    \.taskMenuHost,
                    TaskMenuHost(
                        actions: { controller.actions(for: $0, clock: TaskClock(in: workspaceZone)) },
                        perform: { task, actionId, subId in
                            controller.perform(
                                task, actionId: actionId, subId: subId, clock: TaskClock(in: workspaceZone)
                            )
                        }
                    )
                )
                .taskMenuDeleteDialog(controller)
        } else {
            content
        }
    }
}
