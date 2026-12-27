import SwiftUI

/// Rows a list on the contact page shows before "Show all".
let contactListCap = 5

func cappedContactRows<T>(_ rows: [T], showAll: Bool) -> [T] {
    showAll ? rows : Array(rows.prefix(contactListCap))
}

/// Their tasks, in the order and the words of the Tasks list. Nothing at all when there are none.
struct ContactTasksSection: View {
    private struct Loaded {
        let open: [DatedTask]
        let done: [DatedTask]
        let clock: TaskClock
    }

    let graph: AppGraph
    let companyId: String
    let contactId: String
    /// Bumped when a task was made for them on this page.
    let reloadKey: Int
    let onReady: @MainActor () -> Void

    @State private var loaded: Loaded?
    @State private var failure: String?
    @State private var refreshKey = 0
    @State private var showsAll = false
    @State private var showsDone = false

    @Environment(\.appLocale) private var appLocale
    @Environment(\.workspaceZone) private var workspaceZone

    private static let openPages = 10

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let failure {
                title
                LoadError(message: failure, variant: .inline) { refreshKey += 1 }
            } else if let loaded, !loaded.open.isEmpty || !loaded.done.isEmpty {
                title
                list(loaded)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .task(id: "\(contactId)|\(reloadKey)|\(refreshKey)") { await load() }
        .task(id: contactId) {
            for await event in await graph.realtime.events() where event.event == "task.changed" {
                refreshKey += 1
            }
        }
        .task(id: contactId) {
            for await _ in await graph.realtime.reconnected() { refreshKey += 1 }
        }
        .resyncOnForeground { refreshKey += 1 }
    }

    private var title: some View {
        TaskSectionTitle(text: AppStrings.translate(appLocale, "thread.workTasks"))
            .frame(minHeight: 44)
    }

    private func list(_ loaded: Loaded) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(cappedContactRows(loaded.open, showAll: showsAll)) { row in
                ContactTaskRow(row: row, clock: loaded.clock)
            }
            if !showsAll, loaded.open.count > contactListCap {
                ContactShowAll(count: loaded.open.count) { showsAll = true }
            }
            if !loaded.done.isEmpty {
                FoldButton(
                    label: showsDone
                        ? AppStrings.translate(appLocale, "thread.hideDone")
                        : AppStrings.translate(
                            appLocale, "thread.showDone", ["count": String(loaded.done.count)]
                        ),
                    isOpen: $showsDone
                )
                .controlSize(.small)
                .frame(minHeight: 44)
                if showsDone {
                    ForEach(loaded.done) { ContactTaskRow(row: $0, clock: loaded.clock) }
                }
            }
        }
    }

    private func load() async {
        let api = graph.tasksApi
        var filters = TaskListFilters(status: TaskStatusFilter.open, assignedUserId: assigneeAll)
        filters.contactId = contactId
        var finished = filters
        finished.status = TaskStatusFilter.done
        do {
            async let open = api.pages(companyId: companyId, filters: filters, count: Self.openPages)
            async let done = api.pages(companyId: companyId, filters: finished, count: 1)
            let clock = TaskClock(in: workspaceZone)
            let isFirst = loaded == nil
            loaded = Loaded(
                open: groupTasks(try await open.data, clock: clock).flatMap(\.rows),
                done: try await done.data.map { DatedTask($0, clock: clock) },
                clock: clock
            )
            failure = nil
            if isFirst { onReady() }
        } catch {
            guard !Task.isCancelled, loaded == nil else { return }
            failure = error.userMessage
        }
    }
}

private struct ContactTaskRow: View {
    let row: DatedTask
    let clock: TaskClock

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Button { AppRouter.shared.openTaskId = row.id } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(row.task.title)
                        .font(.golos(15, weight: .medium))
                        .foregroundStyle(row.task.done ? BrandColor.muted600 : BrandColor.ink)
                        .strikethrough(row.task.done)
                        .lineLimit(2)
                    if let when = row.whenWords(clock: clock, locale: appLocale) {
                        Text(when)
                            .font(.golos(13))
                            .foregroundStyle(row.isLate ? BrandColor.overdueAmber : BrandColor.muted600)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                RowChevron()
            }
            .multilineTextAlignment(.leading)
            .padding(.vertical, 7)
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint(AppStrings.translate(appLocale, "thread.openTask"))
        .accessibilityValue(row.task.done ? AppStrings.translate(appLocale, "taskRefs.stateDone") : "")
    }
}
