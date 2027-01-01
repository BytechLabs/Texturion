import SwiftUI

/// The tasks a task is linked to.
///
/// Done stays per task. A link shows the other task's own state, and finishing
/// a sub-task never finishes its parent.

/// The sentence for a link the server refused. A second parent is a 409; a
/// loop (or a task already at its limit) is a 422. Both are said plainly
/// rather than as a bare status.
func taskLinkErrorKey(_ error: Error) -> String? {
    guard let api = error as? ApiError else { return nil }
    switch api.code {
    case ApiErrorCode.conflict: return "taskRefs.errHasParent"
    case ApiErrorCode.validationFailed: return "taskRefs.errRejected"
    default: return nil
    }
}

/// "T-142", small and quiet above a task title. Nothing for a row from a server
/// that predates numbers.
struct TaskNumberTag: View {
    let number: Int?

    var body: some View {
        if let number {
            Text(taskNumberLabel(number))
                .font(.golos(11, weight: .semibold))
                .foregroundStyle(BrandColor.muted500)
        }
    }
}

/// The tasks this one waits on. One that is done holds nothing up, and is back if somebody opens it again.
func blockersOf(_ links: [TaskLink]) -> [TaskLink] {
    links.filter { $0.relation == TaskRelation.blockedBy && !$0.done }
}

/// A line that opens a task.
private struct OpensTask<Label: View>: View {
    let taskId: String
    let spoken: String
    @ViewBuilder let label: () -> Label

    var body: some View {
        Button {
            AppRouter.shared.openTaskId = taskId
        } label: {
            HStack(spacing: 10) {
                label()
                Image(systemName: "chevron.right")
                    .font(.scaled(IconSize.small, weight: .medium))
                    .foregroundStyle(BrandColor.muted500)
                    .accessibilityHidden(true)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(spoken)
    }
}

/// The same work at another time, which is a task of its own.
struct OtherTaskRow: View {
    let task: OtherTask
    let icon: String
    let text: String

    var body: some View {
        OpensTask(taskId: task.id, spoken: text) { TaskRow(icon: icon) { Text(text) } }
    }
}

/// Pressing one opens the task. Holding it takes the link off.
private struct LinkPress<Label: View>: View {
    let link: TaskLink
    let spoken: String
    /// Nil for somebody who can only look.
    let onRemove: (@MainActor (TaskLink) -> Void)?
    @ViewBuilder let label: () -> Label

    @Environment(\.appLocale) private var appLocale

    private static var remove: [RecordAction] {
        [RecordAction(id: "remove", labelKey: "taskRefs.removeLink", group: .danger, destructive: true)]
    }

    var body: some View {
        OpensTask(taskId: link.task_id, spoken: spoken, label: label)
            // The line through it can't be heard.
            .accessibilityValue(link.done ? AppStrings.translate(appLocale, "taskRefs.stateDone") : "")
            .recordContextMenu(onRemove == nil ? [] : Self.remove) { _, _ in onRemove?(link) }
    }
}

/// What can't start until another task is done, said right under its name.
struct TaskBlockers: View {
    let links: [TaskLink]
    let onRemove: (@MainActor (TaskLink) -> Void)?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        let blockedBy = AppStrings.translate(appLocale, TaskRelation.labelKey(TaskRelation.blockedBy))
        ForEach(links) { link in
            LinkPress(link: link, spoken: blockedBy + " " + link.title, onRemove: onRemove) {
                TaskRow(icon: "pause.circle", iconColor: BrandColor.ink) {
                    Text(blockedBy).font(.golos(15, weight: .semibold)) + Text(" " + link.title)
                }
            }
        }
    }
}

/// What waits on this task, and the task it belongs to. Links are added from the task's menu.
struct TaskLinksSection: View {
    let links: [TaskLink]
    let onRemove: (@MainActor (TaskLink) -> Void)?

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(TaskRelation.all, id: \.self) { relation in
                group(relation, links.filter { $0.relation == relation })
            }
        }
    }

    @ViewBuilder
    private func group(_ relation: String, _ rows: [TaskLink]) -> some View {
        if !rows.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                TaskSectionTitle(text: AppStrings.translate(appLocale, TaskRelation.labelKey(relation)))
                ForEach(rows) { row in linkRow(row) }
            }
        }
    }

    private func linkRow(_ row: TaskLink) -> some View {
        LinkPress(link: row, spoken: row.title, onRemove: onRemove) {
            Text(row.title)
                .font(.golos(15))
                .foregroundStyle(row.done ? BrandColor.muted600 : BrandColor.ink)
                .strikethrough(row.done)
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        }
    }
}
