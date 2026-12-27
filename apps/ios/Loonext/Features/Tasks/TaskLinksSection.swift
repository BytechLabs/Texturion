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

/// The tasks this one waits on. One that is done holds nothing up, and is back if somebody opens it again.
func blockersOf(_ links: [TaskLink]) -> [TaskLink] {
    links.filter { $0.relation == TaskRelation.blockedBy && !$0.done }
}

/// Pressing one opens the task. Holding it takes the link off.
private struct LinkPress<Label: View>: View {
    let link: TaskLink
    let spoken: String
    let onRemove: @MainActor (TaskLink) -> Void
    @ViewBuilder let label: () -> Label

    @Environment(\.appLocale) private var appLocale

    private static var remove: [RecordAction] {
        [RecordAction(id: "remove", labelKey: "taskRefs.removeLink", group: .danger, destructive: true)]
    }

    var body: some View {
        Button {
            AppRouter.shared.openTaskId = link.task_id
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
        // The line through it can't be heard.
        .accessibilityValue(link.done ? AppStrings.translate(appLocale, "taskRefs.stateDone") : "")
        .recordContextMenu(Self.remove) { _, _ in onRemove(link) }
    }
}

/// What can't start until another task is done, said right under its name.
struct TaskBlockers: View {
    let links: [TaskLink]
    let onRemove: @MainActor (TaskLink) -> Void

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
    /// #740: show this many rows, then "Show all". Nil shows every row.
    var limit: Int? = nil

    @State private var showAll = false
    @State private var tasks: [LinkedTask] = []
    @State private var loaded = false
    @State private var failed = false

    @Environment(\.appLocale) private var appLocale
    @Environment(\.workspaceZone) private var workspaceZone

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if failed && tasks.isEmpty {
                Text(AppStrings.translate(appLocale, "taskRefs.linkedLoadFailed"))
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted500)
            } else if loaded && tasks.isEmpty {
                Text(AppStrings.translate(appLocale, "taskRefs.linkedEmpty"))
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted500)
            }
            ForEach(limit == nil || showAll ? tasks : Array(tasks.prefix(limit ?? 0))) { task in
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
            if let limit, !showAll, tasks.count > limit {
                Button(
                    AppStrings.translate(
                        appLocale,
                        "contactsTasks.showAll",
                        ["count": String(tasks.count)]
                    )
                ) { showAll = true }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .frame(minHeight: 44)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .task(id: target.key) { await load() }
    }

    private func subtitle(_ task: LinkedTask) -> TimedText? {
        var hasParts = false
        let line = timedDue(locale: appLocale, calendar: TaskClock(in: workspaceZone).calendar) { due in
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
