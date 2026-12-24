import SwiftUI

/// #690: the tasks a task is linked to, and the "Linked tasks" list on a
/// conversation and on a contact.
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

/// The catalogue key for one `how` a task is linked to a conversation or contact.
func linkedTaskHowKey(_ how: String) -> String? {
    switch how {
    case "anchored": return "taskRefs.howAnchored"
    case "mentioned": return "taskRefs.howMentioned"
    case "points_at": return "taskRefs.howPointsAt"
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

private struct DoneMark: View {
    let done: Bool

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Image(systemName: done ? "checkmark.circle.fill" : "circle")
            .font(.scaled(IconSize.standard, weight: .medium))
            .foregroundStyle(done ? BrandColor.olive : BrandColor.muted500)
            .accessibilityLabel(
                AppStrings.translate(appLocale, done ? "taskRefs.stateDone" : "taskRefs.stateOpen")
            )
    }
}

/// What this task waits on, what waits on it, and the task it belongs to. Links are added
/// from the task's menu.
struct TaskLinksSection: View {
    let links: [TaskLink]
    let onRemove: @MainActor (TaskLink) -> Void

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
        HStack(spacing: 10) {
            DoneMark(done: row.done)
            Button {
                AppRouter.shared.openTaskId = row.task_id
            } label: {
                Text("\(taskNumberLabel(row.number)) \(row.title)")
                    .font(.golos(15))
                    .foregroundStyle(row.done ? BrandColor.muted600 : BrandColor.ink)
                    .strikethrough(row.done)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            TaskRowIconButton(
                title: AppStrings.translate(
                    appLocale,
                    "taskRefs.removeLink",
                    ["task": "\(taskNumberLabel(row.number)) \(row.title)"]
                ),
                icon: "xmark"
            ) { onRemove(row) }
        }
    }
}

// MARK: - Linked tasks on a conversation or a contact

enum LinkedTasksTarget: Equatable, Sendable {
    case conversation(String)
    case contact(String)

    var key: String {
        switch self {
        case .conversation(let id): return "conversation:" + id
        case .contact(let id): return "contact:" + id
        }
    }
}

@MainActor
struct LinkedTasksSection: View {
    let references: TaskReferencesApi
    let companyId: String
    let target: LinkedTasksTarget
    let onOpenTask: @MainActor (String) -> Void
    /// #717: tasks a list beside this one already shows, so none appears
    /// twice. Passing it also means this list continues that one, so it says
    /// nothing at all rather than "none" when nothing is left.
    var shownElsewhere: Set<String>? = nil
    /// #740: show this many rows, then "Show all". Nil shows every row.
    var limit: Int? = nil

    @State private var showAll = false
    @State private var tasks: [LinkedTask] = []
    @State private var loaded = false
    @State private var failed = false

    @Environment(\.appLocale) private var appLocale

    private var visibleTasks: [LinkedTask] {
        guard let shownElsewhere else { return tasks }
        return tasks.filter { !shownElsewhere.contains($0.id) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if failed && tasks.isEmpty {
                Text(AppStrings.translate(appLocale, "taskRefs.linkedLoadFailed"))
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted500)
            } else if loaded && tasks.isEmpty && shownElsewhere == nil {
                Text(AppStrings.translate(appLocale, "taskRefs.linkedEmpty"))
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted500)
            }
            ForEach(limit == nil || showAll ? visibleTasks : Array(visibleTasks.prefix(limit ?? 0))) { task in
                Button {
                    onOpenTask(task.id)
                } label: {
                    HStack(alignment: .top, spacing: 10) {
                        DoneMark(done: task.done)
                            .padding(.top, 2)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(taskNumberLabel(task.number)) \(task.title)")
                                .font(.golos(13.5, weight: .medium))
                                .foregroundStyle(BrandColor.ink)
                                .strikethrough(task.done)
                                .lineLimit(2)
                                .multilineTextAlignment(.leading)
                            if let detail = subtitle(task) {
                                Text(detail.visible)
                                    .spokenAs(detail)
                                    .font(.golos(11.5))
                                    .foregroundStyle(BrandColor.muted500)
                                    .lineLimit(1)
                            }
                        }
                        Spacer(minLength: 0)
                    }
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            if let limit, !showAll, visibleTasks.count > limit {
                Button(
                    AppStrings.translate(
                        appLocale,
                        "contactsTasks.showAll",
                        ["count": String(visibleTasks.count)]
                    )
                ) { showAll = true }
                    .font(.golos(12, weight: .semibold))
                    .foregroundStyle(BrandColor.olive)
                    .buttonStyle(.plain)
                    .frame(minHeight: 44)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .task(id: target.key) { await load() }
    }

    private func subtitle(_ task: LinkedTask) -> TimedText? {
        var hasParts = false
        let line = timedDue(locale: appLocale) { due in
            var parts: [String] = []
            if let dueAt = task.due_at, !task.done {
                parts.append(
                    AppStrings.translate(appLocale, "contactsTasks.dueWhen", ["when": due(dueAt)])
                )
            }
            for how in task.how ?? [] {
                if let key = linkedTaskHowKey(how) { parts.append(AppStrings.translate(appLocale, key)) }
            }
            hasParts = !parts.isEmpty
            return parts.joined(separator: " \u{00B7} ")
        }
        return hasParts ? line : nil
    }

    private func load() async {
        do {
            switch target {
            case .conversation(let id):
                tasks = try await references.linkedTasks(companyId: companyId, conversationId: id)
            case .contact(let id):
                tasks = try await references.linkedTasks(companyId: companyId, contactId: id)
            }
            failed = false
        } catch {
            if !(error is CancellationError) { failed = true }
        }
        loaded = true
    }
}
