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

/// The task menu's writes and what deleting can ask, owned once so every view that
/// draws a task runs the same ones.
@MainActor
@Observable
final class TaskMenuController {
    /// A task that repeats is waiting to hear which ones to delete.
    var asksWhich = false
    /// The text the customer of a deleted task will get.
    var correction: BookingCorrectionNotice?
    /// Opens the list of people for a task. Nil where nobody else could have it.
    var onAssign: (@MainActor (TaskItem) -> Void)?

    let api: TaskMutations
    let companyId: String
    @ObservationIgnored private var deleting: TaskItem?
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
            deleting = task
            if taskNeedsScope(task.repeatRule) { asksWhich = true } else { delete(scope: nil) }
        default:
            break
        }
    }

    /// Deletes the task whose menu was used last.
    func delete(scope: String?) {
        guard let task = deleting else { return }
        Haptics.reject()
        Task {
            do {
                correction = try await api.delete(companyId: companyId, taskId: task.id, scope: scope)
                onChanged()
                if correction == nil { sayDeleted() }
            } catch {
                onError(error.userMessage)
            }
        }
    }

    func sayDeleted() {
        guard let task = deleting else { return }
        let locale = UiLocaleStore.shared.resolved
        sayTasksDeleted(
            AppStrings.translate(locale, "contactsTasks.deleted"),
            ids: [task.id], api: api.api, companyId: companyId, locale: locale, onRestored: onChanged
        )
    }
}

/// Asks which ones of a repeating task go, and shows the text a customer gets about it. Mounted
/// outside any menu: a dialog inside menu content unmounts the moment the menu closes.
private struct TaskDeleteQuestions: ViewModifier {
    @Bindable var controller: TaskMenuController

    func body(content: Content) -> some View {
        content
            .deleteScopeDialog(isPresented: $controller.asksWhich) { controller.delete(scope: $0) }
            .sheet(item: $controller.correction, onDismiss: { controller.sayDeleted() }) { notice in
                BookingCorrectionSheet(
                    repository: MessagingRepository(api: controller.api.api),
                    companyId: controller.companyId,
                    notice: notice
                )
            }
    }
}

/// Puts the task menu in the environment and mounts what deleting can ask, once the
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
                .modifier(TaskDeleteQuestions(controller: controller))
        } else {
            content
        }
    }
}
