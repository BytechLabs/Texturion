import SwiftUI

/// Where a row's title starts. The skeleton lines up with it.
let taskTitleInset: CGFloat = 51

/// What every row in the list needs.
struct TaskListContext {
    /// Off in a one-person workspace, where every task is theirs.
    let showsPeople: Bool
    let people: [Member]
    /// Nil outside of selecting.
    let selection: Set<String>?
    /// Ticks the server hasn't answered yet, by task id.
    let ticks: [String: Bool]
    let onOpen: @MainActor (String) -> Void
    /// Nil for somebody who can only look.
    let onTick: (@MainActor (TaskItem, Bool) -> Void)?
    let onAssign: @MainActor (DatedTask) -> Void
    let onSelect: @MainActor (String) -> Void
}

/// One heading and its tasks. The first twenty show until someone asks for the rest.
struct TaskGroupSection: View {
    let group: GroupedTasks
    let clock: TaskClock
    /// Directions only make sense for one person's day.
    let isOnePerson: Bool
    let showsAll: Bool
    let context: TaskListContext
    let onShowAll: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private static let preview = 20

    var body: some View {
        let shown = showsAll ? group.rows : Array(group.rows.prefix(Self.preview))
        TaskListHeading(title: text(group.group.titleKey)) {
            if isOnePerson, group.group.namesDay { directions }
        }
        ForEach(shown) { row in
            TaskListRow(row: row, clock: clock, underHeading: group.group.namesDay || group.group == .overdue, context: context)
        }
        if shown.count < group.rows.count {
            TaskListButton(title: text("contactsTasks.showCount", ["count": String(group.rows.count - shown.count)])) {
                onShowAll()
            }
        }
    }

    @ViewBuilder
    private var directions: some View {
        let stops = routeStops(group.rows.map(\.task))
        if let url = routeURL(stops) {
            let title = stops.count > maxRouteStops
                ? text("contactsTasks.directionsFirst", ["count": String(maxRouteStops)])
                : text("contactsTasks.directions")
            Link(title, destination: url)
                .buttonStyle(.secondary)
                .controlSize(.small)
        }
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}

/// The finished tasks, newest first.
struct DoneTasksSection: View {
    let done: Page<TaskItem>?
    let failure: String?
    let loadingMore: Bool
    let clock: TaskClock
    let context: TaskListContext
    let onRetry: @MainActor () -> Void
    let onLoadMore: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        TaskListHeading(title: text("contactsTasks.columnDone")) { EmptyView() }
        if let done {
            if done.data.isEmpty {
                Text(text("contactsTasks.nothingDone"))
                    .font(.golos(14))
                    .foregroundStyle(BrandColor.muted600)
                    .padding(.horizontal, 18)
                    .padding(.vertical, 8)
            }
            ForEach(done.data, id: \.id) { task in
                TaskListRow(row: DatedTask(task, clock: clock), clock: clock, underHeading: true, context: context)
            }
            if done.next_cursor != nil {
                TaskListButton(title: text(loadingMore ? "contactsTasks.loading" : "contactsTasks.loadMore")) {
                    onLoadMore()
                }
                .disabled(loadingMore)
            }
        } else if let failure {
            LoadError(message: failure, variant: .card, onRetry: onRetry)
                .padding(.horizontal, 18)
        } else {
            ListSkeleton(rows: 3, lines: 2, inset: taskTitleInset)
        }
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}

private struct TaskListHeading<Trailing: View>: View {
    let title: String
    @ViewBuilder let trailing: () -> Trailing

    var body: some View {
        HStack(spacing: 12) {
            Text(title)
                .font(.golos(17, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
            trailing()
        }
        .frame(minHeight: 44)
        .padding(.horizontal, 18)
        .padding(.top, 8)
    }
}

/// A quiet button at the end of a list.
struct TaskListButton: View {
    let title: String
    let action: @MainActor () -> Void

    var body: some View {
        Button(title, action: action)
            .buttonStyle(.secondary)
            .controlSize(.small)
            .frame(minHeight: 44)
            .padding(.horizontal, 18)
    }
}

private struct TaskListRow: View {
    let row: DatedTask
    let clock: TaskClock
    let underHeading: Bool
    let context: TaskListContext

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    private var task: TaskItem { row.task }
    private var done: Bool { context.ticks[task.id] ?? task.done }
    private var isLargeText: Bool { dynamicTypeSize.isAccessibilitySize }

    var body: some View {
        if let selection = context.selection {
            selectButton(chosen: selection.contains(task.id))
        } else {
            layout {
                HStack(alignment: .firstTextBaseline, spacing: 0) {
                    onTitleLine(tick)
                    Button { context.onOpen(task.id) } label: { details }
                        .buttonStyle(.plain)
                }
                if context.showsPeople {
                    assignButton
                }
            }
            .padding(edges)
            .taskContextMenu(task)
        }
    }

    /// The ring sits inside its 44 points, so this puts it in line with the headings. Without one the title is.
    private var edges: EdgeInsets {
        let hasMark = context.selection != nil || context.onTick != nil || done
        return EdgeInsets(top: 0, leading: hasMark ? taskTitleInset - 44 : 18, bottom: 0, trailing: 18)
    }

    /// At the largest text sizes the people go under the task.
    private var layout: AnyLayout {
        if isLargeText {
            return AnyLayout(VStackLayout(alignment: .leading, spacing: 0))
        }
        return AnyLayout(HStackLayout(spacing: 12))
    }

    /// Centres a mark on the first line of the title.
    private func onTitleLine(_ mark: some View) -> some View {
        let halfCapital = TypeScale.scaledValue(for: 15) * 0.35
        return mark
            .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + halfCapital }
    }

    // MARK: - Tick and select

    @ViewBuilder
    private var tick: some View {
        if let onTick = context.onTick {
            Button { onTick(task, !done) } label: {
                TaskDoneRing(isDone: done)
            }
            .buttonStyle(.plain)
            .disabled(!task.doneToggleAllowed)
            .accessibilityLabel(text(done ? "contactsTasks.markNotDone" : "contactsTasks.markDone"))
            .accessibilityValue(task.title)
        } else if done {
            TaskDoneRing(isDone: true).accessibilityHidden(true)
        }
    }

    private func selectButton(chosen: Bool) -> some View {
        Button { context.onSelect(task.id) } label: {
            layout {
                HStack(alignment: .firstTextBaseline, spacing: 0) {
                    onTitleLine(
                        PickedMark(isPicked: chosen)
                    )
                    details
                }
                if context.showsPeople, !faces.isEmpty { people }
            }
            .padding(edges)
            .background(chosen ? PickedMark.rowTint : Color.clear)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(text("contactsTasks.selectRow", ["title": task.title]))
        .accessibilityAddTraits(chosen ? [.isSelected] : [])
    }

    // MARK: - What it is

    private var details: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(task.title)
                .font(.golos(15, weight: .medium))
                .foregroundStyle(done ? BrandColor.muted600 : BrandColor.ink)
                .strikethrough(done)
                .lineLimit(isLargeText ? nil : 2)
                .multilineTextAlignment(.leading)
            WrappingRows(spacing: 10, lineSpacing: 0) {
                Group {
                    if let when {
                        HStack(spacing: 4) {
                            if let due = row.dueBeforeVisit {
                                Image(systemName: "exclamationmark.triangle")
                                    .foregroundStyle(BrandColor.overdueAmber)
                                    .accessibilityLabel(PlannerWarning(reason: "due", due: due).text(locale: appLocale) ?? "")
                            }
                            Text(when)
                                .foregroundStyle(row.isLate ? BrandColor.overdueAmber : BrandColor.muted600)
                        }
                    }
                    if !place.isEmpty {
                        Text(place).foregroundStyle(BrandColor.muted600)
                    }
                    if !task.done, !task.checklistLines.isEmpty { ChecklistProgress(lines: task.checklistLines) }
                    TaskRowBadges(task: task)
                }
                .padding(.top, 3)
            }
            .font(.golos(13))
            .lineLimit(isLargeText ? nil : 1)
        }
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .contentShape(Rectangle())
    }

    private var when: String? { row.whenWords(clock: clock, underHeading: underHeading, locale: appLocale) }

    /// "Maria Alvarez, 14 Birch Lane"
    private var place: String {
        let customer = task.contact?.name ?? task.call.map { taskCallerName($0, locale: appLocale) }
        return [customer, task.addr_street].compactMap { $0 }.filter { !$0.isBlank }.joined(separator: ", ")
    }

    // MARK: - People

    /// Beside the day it was finished stands who did, and no longer who it was given to.
    private var faces: [AssigneeFace] {
        func name(_ id: String) -> String? { context.people.first { $0.user_id == id }?.display_name }
        guard task.done else { return task.assigneeFaces(roster: name) }
        return task.done_by_user_id.map { taskAssigneeFaces(ids: [$0], profiles: task.assignees, roster: name) } ?? []
    }

    private var finisher: String? {
        guard task.done, let face = faces.first else { return nil }
        return text("contactsTasks.doneBy", ["name": face.name ?? text("contactsTasks.teammate")])
    }

    /// Nobody leaves the space empty: assigning is in the row's menu.
    @ViewBuilder
    private var assignButton: some View {
        if task.done {
            people
        } else if !faces.isEmpty {
            Button { context.onAssign(row) } label: { people }
                .buttonStyle(.plain)
                .accessibilityValue(task.title)
        }
    }

    private var people: some View {
        AssigneeStack(faces: faces, ground: BrandColor.canvas, label: finisher)
            .frame(minWidth: 44, minHeight: 44, alignment: .trailing)
            .padding(.leading, isLargeText ? 44 : 0)
            .contentShape(Rectangle())
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}
