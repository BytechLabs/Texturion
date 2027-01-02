import SwiftUI

/// What changes a list of tasks. A row names its customer too.
let taskListEvents: Set<String> = ["task.changed", "message.status", "contact.changed"]

/// The open tasks in one list, soonest first, and the finished ones when asked for.
struct TasksTab: View {
    let graph: AppGraph
    let companyId: String
    let me: Me

    @State private var search = ""
    @State private var searchOpen = false
    @State private var narrowing: TaskNarrowing
    @State private var loaded: OpenTasks?
    @State private var failure: String?
    @State private var refreshKey = 0
    @State private var expanded: Set<TaskDayGroup> = []

    /// How many pages of finished tasks to show. None until someone asks.
    @State private var donePages = 0
    @State private var done: Page<TaskItem>?
    @State private var doneFailure: String?
    @State private var loadingMoreDone = false

    @State private var members: [Member] = []
    @State private var tags: [Tag] = []

    /// What was ticked here and not yet read back from the server.
    @State private var ticks: [String: Bool] = [:]
    @State private var ticking: Set<String> = []

    /// Nil until "Select tasks" is chosen.
    @State private var selection: Set<String>?
    @State private var savingSelection = false
    @State private var assigningSelection = false
    @State private var assigning: DatedTask?

    @State private var exporting = false
    @State private var exportedCsv: ExportedCsv?

    @State private var newTask: NewTaskContext?
    @State private var plannerOpen = false
    @State private var menu: TaskMenuController?

    @State private var notice: ThreadNotice?
    @State private var noticeSeq: Int64 = 0
    @State private var noticeDismissTask: Task<Void, Never>?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.workspaceZone) private var workspaceZone

    /// The most pages of open tasks the list loads.
    private static let openPages = 10

    init(graph: AppGraph, companyId: String, me: Me) {
        self.graph = graph
        self.companyId = companyId
        self.me = me
        _narrowing = State(initialValue: TaskNarrowing(who: KeptTaskWho(companyId: companyId, userId: me.user_id).who))
    }

    private var people: [Member] { members.filter { $0.deactivated_at == nil } }
    private var showsPeople: Bool { people.count > 1 }
    private var role: String? { me.memberships.first { $0.company_id == companyId }?.role }
    private var canWrite: Bool { MemberRole.has(role, Capability.conversationsNote) }
    /// Nil for somebody who can only look.
    private func forWriters(_ action: @escaping @MainActor () -> Void) -> (@MainActor () -> Void)? {
        canWrite ? action : nil
    }

    private var canDelete: Bool { RecordDeletion.canDelete(role: role) }

    var body: some View {
        page
            .modifier(TaskMenuInstaller(controller: menu))
            .onAppear(perform: installMenu)
            .onChange(of: showsPeople, initial: true, offerAssign)
            .onReceive(AppRouter.shared.$openTasksFor) { who in
                guard let who else { return }
                search = ""
                searchOpen = false
                narrowing = TaskNarrowing(who: who)
                // It is still being set while this runs.
                Task { @MainActor in AppRouter.shared.openTasksFor = nil }
            }
            .fullScreenCover(isPresented: $plannerOpen) {
                Planner(graph: graph, companyId: companyId, me: me) { AppRouter.shared.openTaskId = $0 }
            }
            .sheet(item: $assigning) { row in
                TaskAssigneesSheet(
                    members: people,
                    meUserId: me.user_id,
                    initial: row.task.assigneeIds,
                    titleKey: "contactsTasks.assigneesTitle",
                    allowEmpty: true
                ) { userIds in
                    assign(row.task, to: userIds)
                }
            }
            .sheet(isPresented: $assigningSelection) {
                TaskAssigneesSheet(
                    members: people,
                    meUserId: me.user_id,
                    initial: [],
                    titleKey: "contactsTasks.assigneesBulkTitle",
                    noteKey: "contactsTasks.assigneesBulkNote",
                    allowEmpty: false
                ) { userIds in
                    change(.assign(userIds))
                }
            }
            .sheet(item: $exportedCsv) { export in
                ShareSheet(item: export.url) { completed in
                    if completed { say(text("contactsTasks.tasksExported")) }
                    exportedCsv = nil
                }
                .presentationDetents([.medium, .large])
                .ignoresSafeArea()
            }
            .newTaskSheet($newTask, graph: graph, companyId: companyId) { _ in refreshKey += 1 }
    }

    private var page: some View {
        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 10) {
                TasksHeader(
                    isPicking: selection != nil,
                    onPlanner: { plannerOpen = true },
                    onSelect: forWriters { selection = selection ?? [] },
                    onExport: MemberRole.has(role, Capability.contactsBulk) ? exportCsv : nil,
                    isExporting: exporting,
                    onNew: forWriters { newTask = NewTaskContext() }
                )
                TasksFilterRow(
                    narrowing: Binding(get: { narrowing }, set: { narrow($0) }),
                    teammates: people.filter { $0.user_id != me.user_id },
                    tags: tags,
                    searchOpen: showsSearch,
                    onSearch: toggleSearch
                )
                if showsSearch {
                    SearchField(
                        query: $search,
                        placeholder: text("contactsTasks.searchTasks"),
                        maxLength: taskSearchMax,
                        clearLabel: text("contactsTasks.clearSearch")
                    )
                }
            }
            .padding(.horizontal, 18)
            .padding(.top, 8)
            .padding(.bottom, 4)
            content
        }
        .background(BrandColor.canvas.ignoresSafeArea())
        .tint(BrandColor.olive)
        .overlay(alignment: .bottom) { noticeToast }
        .selectionBar(isShown: selection != nil) { bulkBar }
        .onChange(of: narrowing) { done = nil }
        // One has gone, so it is in the list now.
        .onChange(of: waiting.count) { before, now in if now < before { refreshKey += 1 } }
        .task(id: search) { await applySearch() }
        .task(id: TaskListRequest(narrowing: narrowing, refreshKey: refreshKey)) { await load() }
        .task(id: TaskListRequest(narrowing: narrowing, refreshKey: refreshKey, donePages: donePages)) {
            await loadDone()
        }
        .task(id: companyId) { await loadPeopleAndTags() }
        .task(id: companyId) {
            for await event in await graph.realtime.events()
                where taskListEvents.contains(event.event) {
                refreshKey += 1
            }
        }
        .task(id: companyId) {
            for await _ in await graph.realtime.reconnected() {
                refreshKey += 1
            }
        }
        .resyncOnForeground { refreshKey += 1 }
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var showsSearch: Bool { searchOpen || !search.isEmpty }

    private func toggleSearch() {
        searchOpen = !showsSearch
        search = ""
    }

    // MARK: - List

    @ViewBuilder
    private var content: some View {
        if let failure {
            VStack(alignment: .leading, spacing: 0) {
                waitingStarts
                LoadError(message: failure) { refreshKey += 1 }
            }
        } else if let loaded {
            list(loaded)
        } else {
            ListSkeleton(rows: 6, lines: 2, inset: taskTitleInset)
        }
    }

    /// D351: new tasks that wait for a signal.
    private var waiting: [QueuedSend] {
        graph.outbox.store.waitingStarts(.task, companyId: companyId, userId: me.user_id)
    }

    private var waitingStarts: some View {
        WaitingStarts(outbox: graph.outbox, rows: waiting, kind: .task)
    }

    private func list(_ loaded: OpenTasks) -> some View {
        let context = TaskListContext(
            showsPeople: showsPeople,
            people: people,
            selection: selection,
            ticks: ticks,
            onOpen: { AppRouter.shared.openTaskId = $0 },
            onTick: canWrite ? tick : nil,
            onAssign: { assigning = $0 },
            onSelect: toggleSelected
        )
        let isStale = loaded.narrowing != narrowing
        return ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                waitingStarts
                if loaded.groups.isEmpty, waiting.isEmpty { emptyState }
                ForEach(loaded.groups) { group in
                    TaskGroupSection(
                        group: group,
                        clock: loaded.clock,
                        isOnePerson: narrowing.isOnePerson || people.count == 1,
                        showsAll: expanded.contains(group.id),
                        context: context,
                        onShowAll: { expanded.insert(group.id) }
                    )
                }
                if donePages > 0 {
                    DoneTasksSection(
                        done: done,
                        failure: doneFailure,
                        loadingMore: loadingMoreDone,
                        clock: loaded.clock,
                        context: context,
                        onRetry: { refreshKey += 1 },
                        onLoadMore: {
                            loadingMoreDone = true
                            donePages += 1
                        }
                    )
                }
                TaskListButton(
                    title: text(donePages > 0 ? "contactsTasks.hideDone" : "contactsTasks.showDone"),
                    action: toggleDone
                )
                .padding(.top, 8)
            }
            .padding(.bottom, 12)
            .opacity(isStale ? 0.6 : 1)
        }
        .refreshable {
            await load()
            await loadDone()
        }
        .scrollDismissesKeyboard(.immediately)
    }

    @ViewBuilder
    private var emptyState: some View {
        if narrowing.isNarrowed {
            EmptyState(
                title: text(narrowing.isOnlyWhose ? "contactsTasks.emptyTitle" : "contactsTasks.emptyFiltered"),
                actionTitle: text("contactsTasks.showAllTasks")
            ) {
                search = ""
                narrow(TaskNarrowing())
            }
        } else {
            EmptyState(title: text("contactsTasks.emptyTitle"), description: text("contactsTasks.emptyBody"))
        }
    }

    private func narrow(_ next: TaskNarrowing) {
        if next.who != narrowing.who { KeptTaskWho(companyId: companyId, userId: me.user_id).keep(next.who) }
        narrowing = next
    }

    private func toggleDone() {
        donePages = donePages > 0 ? 0 : 1
        done = nil
        doneFailure = nil
        loadingMoreDone = false
    }

    // MARK: - Loading

    private func applySearch() async {
        let typed = search.trimmingCharacters(in: .whitespacesAndNewlines)
        if !typed.isEmpty {
            try? await Task.sleep(for: .milliseconds(250))
            if Task.isCancelled { return }
        }
        narrowing.q = typed
    }

    private func load() async {
        let asked = narrowing
        let filters = asked.filters(status: TaskStatusFilter.open)
        failure = nil
        if loaded == nil, let kept: Page<TaskItem> = await graph.tasksApi.api.cachedGet(
            "/v1/tasks", query: taskQueryParams(filters, limit: taskPageLimit), companyId: companyId
        ), !Task.isCancelled {
            loaded = OpenTasks(kept.data, narrowing: asked, clock: TaskClock(in: workspaceZone))
        }
        do {
            let page = try await graph.tasksApi.pages(
                companyId: companyId, filters: filters, count: Self.openPages
            )
            guard !Task.isCancelled else { return }
            loaded = OpenTasks(page.data, narrowing: asked, clock: TaskClock(in: workspaceZone))
            // Read back, unless the tick is still on its way.
            ticks = ticks.filter { ticking.contains($0.key) || !$0.value }
        } catch {
            guard !Task.isCancelled else { return }
            if loaded?.narrowing != asked || (error as? ApiError)?.invalidatesOfflineReads == true {
                loaded = nil
                failure = error.userMessage
            }
        }
    }

    private func loadDone() async {
        guard donePages > 0 else { return }
        doneFailure = nil
        do {
            let page = try await graph.tasksApi.pages(
                companyId: companyId,
                filters: narrowing.filters(status: TaskStatusFilter.done),
                count: donePages
            )
            guard !Task.isCancelled else { return }
            done = page
            ticks = ticks.filter { ticking.contains($0.key) || $0.value }
        } catch {
            guard !Task.isCancelled else { return }
            if done == nil {
                doneFailure = error.userMessage
            } else if loadingMoreDone {
                say(error.userMessage)
            }
        }
        loadingMoreDone = false
    }

    private func loadPeopleAndTags() async {
        let api = graph.tasksApi
        let company = companyId
        if let kept: Page<Member> = await api.api.cachedGet("/v1/members", companyId: company) {
            members = kept.data
        }
        async let tagPage = try? await api.tags(companyId: company)
        if let page = try? await api.members(companyId: company) { members = page.data }
        // Nobody can pick whose tasks when working alone, so nothing may stay hidden behind it.
        if people.count == 1 { narrowing.who = .everyone }
        tags = await tagPage?.data ?? []
    }

    // MARK: - Changing tasks

    private func tick(_ task: TaskItem, _ done: Bool) {
        guard !ticking.contains(task.id) else { return }
        if done { Haptics.confirm() } else { Haptics.tap() }
        ticks[task.id] = done
        ticking.insert(task.id)
        Task {
            do {
                try await graph.outbox.setTaskDone(
                    companyId: companyId, taskId: task.id, messageId: task.message_id, done: done
                )
                ticking.remove(task.id)
                if done {
                    present(Toast.undoable(
                        id: nextNotice(), text: text("contactsTasks.markedDone"), locale: appLocale
                    ) {
                        tick(task, false)
                    })
                }
            } catch {
                ticking.remove(task.id)
                ticks[task.id] = nil
                say(error.userMessage)
            }
            refreshKey += 1
        }
    }

    private func assign(_ task: TaskItem, to userIds: [String]) {
        Task {
            do {
                let saved = try await TaskMutations(api: graph.api).update(
                    companyId: companyId,
                    taskId: task.id,
                    body: taskAssigneesBody(userIds),
                    scope: taskNeedsScope(task.repeatRule) ? "this" : nil
                )
                AskToText.shared.changed(
                    tasks: [task.id], offers: saved.offers, api: graph.api, companyId: companyId
                )
            } catch {
                say(error.userMessage)
            }
            refreshKey += 1
        }
    }

    private func installMenu() {
        guard menu == nil else { return }
        menu = TaskMenuController(
            api: TaskMutations(api: graph.api),
            companyId: companyId,
            canWrite: canWrite,
            canDelete: canDelete,
            onOpen: { AppRouter.shared.openTaskId = $0 },
            onToggleDone: tick,
            onChanged: { refreshKey += 1 },
            onError: say
        )
        offerAssign()
    }

    private func offerAssign() {
        guard showsPeople, canWrite else {
            menu?.onAssign = nil
            return
        }
        menu?.onAssign = { task in assigning = DatedTask(task, clock: TaskClock(in: workspaceZone)) }
    }

    // MARK: - Selecting

    /// Only what is on screen: a task that a new search or filter hid is not changed.
    private var picked: Set<String>? {
        let shown = (loaded?.tasks ?? []) + (donePages > 0 ? done?.data ?? [] : [])
        return selection?.intersection(shown.map(\.id))
    }

    private var bulkBar: some View {
        TaskBulkBar(
            tasks: loaded?.tasks ?? [],
            selection: Binding(get: { picked }, set: { selection = $0 }),
            tags: tags,
            showsPeople: showsPeople,
            canDelete: canDelete,
            saving: savingSelection,
            onAssign: { assigningSelection = true },
            onChange: change
        )
    }

    private func toggleSelected(_ taskId: String) {
        guard var picked = selection else { return }
        if picked.remove(taskId) == nil { picked.insert(taskId) }
        selection = picked
    }

    private func change(_ change: TaskBulkChange) {
        guard let picked, !savingSelection else { return }
        savingSelection = true
        Task {
            do {
                let result = try await graph.tasksApi.bulk(
                    companyId: companyId, change: change, ids: Array(picked)
                )
                selection = nil
                refreshKey += 1
                let message = change.message(for: result, locale: appLocale)
                let deleted = change == .delete ? result.applied.map(\.id) : []
                if deleted.isEmpty {
                    say(message)
                } else {
                    sayTasksDeleted(
                        message, ids: deleted, offers: result.offers, api: graph.api, companyId: companyId, locale: appLocale,
                        onRestored: { refreshKey += 1 }
                    )
                }
            } catch {
                say(text("contactsTasks.bulkFailed"))
            }
            savingSelection = false
        }
    }

    // MARK: - Exporting

    private func exportCsv() {
        exporting = true
        Task {
            do {
                let filters = narrowing.filters(status: donePages > 0 ? nil : TaskStatusFilter.open)
                let csv = try await graph.tasksApi.exportCsv(
                    companyId: companyId, filters: filters, locale: appLocale
                )
                exportedCsv = try ExportedCsv(csv, name: "tasks.csv")
            } catch {
                say((error as? ApiError)?.message ?? text("contactsTasks.exportFailed"))
            }
            exporting = false
        }
    }

    // MARK: - Notice

    private func say(_ message: String) {
        present(ThreadNotice(id: nextNotice(), text: message))
    }

    private func nextNotice() -> Int64 {
        noticeSeq += 1
        return noticeSeq
    }

    private func present(_ shown: ThreadNotice) {
        notice = shown
        noticeDismissTask?.cancel()
        noticeDismissTask = Task {
            try? await Task.sleep(for: .seconds(shown.seconds))
            if !Task.isCancelled, notice?.id == shown.id { notice = nil }
        }
    }

    @ViewBuilder
    private var noticeToast: some View {
        if let notice {
            ToastView(notice: notice) { self.notice = nil }
                .padding(.bottom, 12)
        }
    }
}

/// A change in any of these loads the list again.
private struct TaskListRequest: Equatable {
    let narrowing: TaskNarrowing
    let refreshKey: Int
    var donePages = 0
}

/// The open tasks, grouped once when they arrive.
private struct OpenTasks {
    /// The search and filters these answer.
    let narrowing: TaskNarrowing
    let clock: TaskClock
    let groups: [GroupedTasks]

    var tasks: [TaskItem] { groups.flatMap { $0.rows.map(\.task) } }

    init(_ tasks: [TaskItem], narrowing: TaskNarrowing, clock: TaskClock) {
        self.narrowing = narrowing
        self.clock = clock
        groups = groupTasks(tasks, clock: clock)
    }
}

/// The title, Planner, the menu and New, in one row in both languages.
private struct TasksHeader: View {
    let isPicking: Bool
    let onPlanner: @MainActor () -> Void
    /// Nil for someone who can only look, like `onNew`.
    let onSelect: (@MainActor () -> Void)?
    /// Nil for someone who may not export.
    let onExport: (@MainActor () -> Void)?
    let isExporting: Bool
    let onNew: (@MainActor () -> Void)?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        let large = dynamicTypeSize.isAccessibilitySize
        let layout = large
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(spacing: 8))
        layout {
            ScreenTitle(text: AppStrings.translate(appLocale, "contactsTasks.tasksTitle"))
                .lineLimit(large ? nil : 1)
                .minimumScaleFactor(0.8)
            if !large { Spacer(minLength: 0) }
            HStack(spacing: 6) {
                Button(action: onPlanner) {
                    Text(AppStrings.translate(appLocale, "contactsTasks.planner"))
                        .font(.golos(14, weight: .medium))
                        .lineLimit(1)
                        .foregroundStyle(BrandColor.ink)
                        .fixedSize()
                        .padding(.horizontal, 16)
                        .frame(minHeight: 44)
                        .background(BrandColor.paper, in: Capsule())
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                if onSelect != nil || onExport != nil { moreMenu }
                if let onNew {
                    HeaderMainAction(
                        systemImage: "plus",
                        label: AppStrings.translate(appLocale, "thread.newTask"),
                        action: onNew
                    )
                }
            }
            .fixedSize()
            .stepsAside(isPicking: isPicking)
        }
    }
}

private extension TasksHeader {
    var moreMenu: some View {
        Menu {
            if let onSelect {
                Button(AppStrings.translate(appLocale, "contactsTasks.selectTasks"), action: onSelect)
            }
            if let onExport {
                Button(
                    AppStrings.translate(
                        appLocale, isExporting ? "contactsTasks.exporting" : "contactsTasks.exportCsv"
                    ),
                    action: onExport
                )
                .disabled(isExporting)
            }
        } label: {
            PaperIconButton.icon(systemImage: "ellipsis", foreground: BrandColor.ink)
                .contentShape(Circle())
        }
        .accessibilityLabel(AppStrings.translate(appLocale, "recordMenu.moreActions"))
    }
}

/// Whose tasks, and the search and filter buttons.
private struct TasksFilterRow: View {
    @Binding var narrowing: TaskNarrowing
    /// Everyone but the person looking. None in a one-person workspace.
    let teammates: [Member]
    let tags: [Tag]
    let searchOpen: Bool
    let onSearch: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        let large = dynamicTypeSize.isAccessibilitySize
        let layout = large
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(spacing: 8))
        layout {
            if !teammates.isEmpty {
                SelectField(
                    options: whoOptions,
                    selected: narrowing.who,
                    label: text("contactsTasks.assignee"),
                    showsDetail: false
                ) { who in
                    narrowing.who = who
                }
            }
            if !large { Spacer(minLength: 0) }
            HStack(spacing: 6) {
                PaperIconButton(
                    systemImage: "magnifyingglass",
                    label: text("contactsTasks.searchTasks"),
                    foreground: searchOpen ? BrandColor.ink : BrandColor.muted700,
                    action: onSearch
                )
                .accessibilityAddTraits(searchOpen ? .isSelected : [])
                ListFilterMenu(count: narrowing.filterCount) { filterChoices }
            }
        }
    }

    private var whoOptions: [SelectOption<TaskWho>] {
        var options = [
            SelectOption(TaskWho.everyone, title: text("contactsTasks.everyone")),
            SelectOption(TaskWho.me, title: text("contactsTasks.justMe")),
        ]
        options += teammates.map { member in
            SelectOption(
                TaskWho.person(member.user_id),
                title: member.display_name.isBlank ? text("contactsTasks.teammate") : member.display_name
            )
        }
        options.append(SelectOption(TaskWho.unassigned, title: text("contactsTasks.unassigned")))
        return options
    }

    @ViewBuilder
    private var filterChoices: some View {
        ForEach(TaskNarrowing.priorityChoices) { priority in
            Toggle(text(priority.labelKey), isOn: includes(priority))
        }
        if !tags.isEmpty {
            Section(text("contactsTasks.labels")) {
                ForEach(tags, id: \.id) { tag in
                    Toggle(tag.name, isOn: isOnly(tag))
                }
            }
        }
        if narrowing.filterCount > 0 {
            Section {
                Button(text("contactsTasks.clearFilters"), action: clearFilters)
                    .buttonStyle(.secondary)
            }
        }
    }

    private func includes(_ priority: TaskPriority) -> Binding<Bool> {
        Binding(
            get: { narrowing.priorities.contains(priority) },
            set: { on in
                if on {
                    narrowing.priorities.insert(priority)
                } else {
                    narrowing.priorities.remove(priority)
                }
            }
        )
    }

    private func isOnly(_ tag: Tag) -> Binding<Bool> {
        Binding(
            get: { narrowing.tagId == tag.id },
            set: { on in narrowing.tagId = on ? tag.id : nil }
        )
    }

    private func clearFilters() {
        narrowing.priorities = []
        narrowing.tagId = nil
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}

#if DEBUG
#Preview("Tasks") {
    A11yTasksSurface()
}
#endif
