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
    let onTick: @MainActor (TaskItem, Bool) -> Void
    let onAssign: @MainActor (DatedTask) -> Void
    let onSelect: @MainActor (String) -> Void
}

/// One heading and its tasks. The first twenty show until someone asks for the rest.
struct TaskGroupSection: View {
    let group: GroupedTasks
    let now: Date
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
            TaskListRow(row: row, now: now, underHeading: group.group.namesDay, context: context)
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
                .font(.golos(14))
                .frame(minHeight: 44)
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
    let now: Date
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
                TaskListRow(row: DatedTask(task, now: now), now: now, underHeading: false, context: context)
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
            .font(.golos(14))
            .frame(minHeight: 44)
            .padding(.horizontal, 18)
    }
}

private struct TaskListRow: View {
    let row: DatedTask
    let now: Date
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
                    onTitleLine(tickButton)
                    Button { context.onOpen(task.id) } label: { details }
                        .buttonStyle(.plain)
                }
                if context.showsPeople {
                    Button { context.onAssign(row) } label: { people }
                        .buttonStyle(.plain)
                        .accessibilityValue(task.title)
                }
            }
            .padding(edges)
            .taskContextMenu(task)
        }
    }

    /// The ring sits inside its 44 points, so this puts it in line with the headings.
    private var edges: EdgeInsets {
        EdgeInsets(top: 0, leading: taskTitleInset - 44, bottom: 0, trailing: 18)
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

    private var tickButton: some View {
        Button { context.onTick(task, !done) } label: {
            ZStack {
                if done {
                    Circle().fill(BrandColor.lime)
                    Image(systemName: "checkmark")
                        .font(.scaled(IconSize.small, weight: .bold))
                        .foregroundStyle(BrandColor.onLime)
                } else {
                    Circle().strokeBorder(BrandColor.muted500, lineWidth: 1.5)
                }
            }
            .frame(width: 22, height: 22)
            .frame(width: 44, height: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!task.doneToggleAllowed)
        .accessibilityLabel(text(done ? "contactsTasks.markNotDone" : "contactsTasks.markDone"))
        .accessibilityValue(task.title)
    }

    private func selectButton(chosen: Bool) -> some View {
        Button { context.onSelect(task.id) } label: {
            layout {
                HStack(alignment: .firstTextBaseline, spacing: 0) {
                    onTitleLine(
                        Image(systemName: chosen ? "checkmark.square.fill" : "square")
                            .font(.scaled(IconSize.large))
                            .foregroundStyle(chosen ? BrandColor.olive : BrandColor.muted500)
                            .frame(width: 44, height: 44)
                    )
                    details
                }
                if context.showsPeople { people }
            }
            .padding(edges)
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
                        Text(when)
                            .foregroundStyle(isLate ? BrandColor.overdueAmber : BrandColor.muted600)
                    }
                    if !place.isEmpty {
                        Text(place).foregroundStyle(BrandColor.muted600)
                    }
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

    private var isLate: Bool { row.overdue && row.when?.booked == false }

    private var when: String? {
        guard !task.done, let when = row.when else { return nil }
        let said = formatWhen(when, now: now, underHeading: underHeading, locale: appLocale)
        if said.isEmpty { return nil }
        return when.booked ? said : text("contactsTasks.dueWhen", ["when": said])
    }

    /// "Maria Alvarez, 14 Birch Lane"
    private var place: String {
        let customer = task.contact?.name ?? task.call.map { taskCallerName($0, locale: appLocale) }
        return [customer, task.addr_street].compactMap { $0 }.filter { !$0.isBlank }.joined(separator: ", ")
    }

    // MARK: - People

    private var people: some View {
        let faces = task.assigneeFaces { id in
            context.people.first { $0.user_id == id }?.display_name
        }
        return Group {
            if faces.isEmpty {
                Text(text("contactsTasks.assign"))
                    .font(.golos(13))
                    .foregroundStyle(BrandColor.muted600)
                    .opacity(context.selection == nil ? 1 : 0)
            } else {
                AssigneeStack(faces: faces, ground: BrandColor.canvas)
            }
        }
        .frame(minWidth: 44, minHeight: 44, alignment: .trailing)
        .padding(.leading, isLargeText ? 44 : 0)
        .contentShape(Rectangle())
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }
}
