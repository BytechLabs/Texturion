import SwiftUI

/// A task: a short list of what it says, each changed by pressing it, then where it came
/// from, its photos, its notes, and what has happened behind one row, with the note box always in view.
struct TaskDetailView: View {
    private let graph: AppGraph
    private let companyId: String
    private let me: Me
    private let taskId: String
    private let onOpenConversation: (@MainActor (_ conversationId: String, _ messageId: String?) -> Void)?

    @State private var model: TaskDetailModel
    @State private var openBooking: OpenBooking?
    @State private var isLate = false
    @State private var linkingOpen = false
    @State private var linkRelation = TaskRelation.blockedBy
    /// Set when a note is posted, until the list has it and scrolls to it.
    @State private var isAwaitingPosted = false
    /// The first line of a checklist is being written.
    @State private var startsChecklist = false

    @Environment(\.dismiss) private var dismiss
    @Environment(\.appLocale) private var appLocale
    @Environment(\.workspaceZone) private var workspaceZone

    init(
        graph: AppGraph,
        companyId: String,
        me: Me,
        taskId: String,
        onOpenConversation: (@MainActor (_ conversationId: String, _ messageId: String?) -> Void)?
    ) {
        self.graph = graph
        self.companyId = companyId
        self.me = me
        self.taskId = taskId
        self.onOpenConversation = onOpenConversation
        _model = State(initialValue: TaskDetailModel(graph: graph, companyId: companyId, taskId: taskId))
    }

    var body: some View {
        screen
            .modifier(TaskDetailQuestions(model: model))
            .fileHold(api: graph.api, companyId: companyId, me: me)
            .sheet(item: $openBooking) { open in
                BookTaskSheet(
                    graph: graph, companyId: companyId, me: me, taskId: taskId, visit: open.visit,
                    after: open.after, onSaved: model.refresh, onOffered: offered
                )
            }
            .sheet(isPresented: $isLate) { runningLateSheet }
            .referencePickerSheet(
                isPresented: $linkingOpen,
                search: referenceSearchClosure(graph: graph, companyId: companyId, includeRecords: false),
                excludeId: taskId
            ) { pick in
                if pick.kind == .task { model.link(linkRelation, to: pick.targetId) }
            }
            .onAppear { model.isShown = true }
            .onDisappear { model.isShown = false }
            .onChange(of: model.isDeleted) { _, isDeleted in
                if isDeleted { dismiss() }
            }
            .task(id: model.refreshes) {
                await model.load()
                async let offer: Void = model.loadOffer()
                await model.loadNotes()
                await offer
            }
            .task(id: model.refreshes) { await model.loadLinks() }
            .task(id: model.task?.to_bill?.quote_id ?? model.task?.ask_in) { await model.loadPayoutAccount() }
            .task { await model.loadChoices() }
            .task { await model.followChanges() }
            .task {
                for await _ in await graph.realtime.reconnected() { model.refresh() }
            }
            .resyncOnForeground { model.refresh() }
            .onChange(of: stillWaiting) { before, now in
                if now < before { model.refresh() }
            }
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }

    private var screen: some View {
        content
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .background(BrandColor.canvas.ignoresSafeArea())
            .tint(BrandColor.olive)
            .environment(
                \.referenceResolver,
                ReferenceResolverStore.shared.resolver(api: graph.api, companyId: companyId)
            )
            .navigationTitle(text("contactsTasks.taskHeading"))
            .navigationBarTitleDisplayMode(.inline)
            // The list it was opened from hides the bar.
            .toolbar(.visible, for: .navigationBar)
            .toolbar {
                if let task = model.task, !actions(task).visible.isEmpty {
                    ToolbarItem(placement: .topBarTrailing) { menu(task) }
                }
            }
    }

    @ViewBuilder
    private var content: some View {
        switch model.phase {
        case .loading:
            ListSkeleton()
        case .gone:
            Text(text("contactsTasks.taskGone"))
                .font(.golos(15))
                .foregroundStyle(BrandColor.muted600)
                .padding(24)
        case .failed(let message):
            LoadError(message: message) { model.refresh() }
        case .ready(let task):
            VStack(spacing: 0) {
                details(task)
                if canChange(task) { composer(task) }
            }
        }
    }

    private func details(_ task: TaskDetail) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    VStack(alignment: .leading, spacing: 4) {
                        header(task)
                        if task.isHidden {
                            Text(text("contactsTasks.taskNoAccess"))
                                .font(.golos(14))
                                .foregroundStyle(BrandColor.muted600)
                        }
                        fields(task)
                        if !task.isHidden {
                            ReferenceChipRow(text: task.description).padding(.leading, 34)
                        }
                    }
                    if !task.isHidden { links }
                    checklist(task)
                    if !task.isHidden {
                        story(task)
                        TaskLog(model: model, onOpenConversation: onOpenConversation) { show(Self.log, proxy) }
                            .id(Self.log)
                    }
                }
                .padding(.horizontal, 18)
                .padding(.top, 4)
                .padding(.bottom, 16)
                .id(taskId)
            }
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: model.notes.last?.id) {
                guard isAwaitingPosted else { return }
                isAwaitingPosted = false
                withAnimation { proxy.scrollTo(Self.notes, anchor: .bottom) }
            }
            .onChange(of: waitingNotes.count) { before, now in
                if now > before { withAnimation { proxy.scrollTo(Self.notes, anchor: .bottom) } }
            }
        }
    }

    private static let notes = "notes"
    private static let log = "log"

    /// Once what it opened has been drawn, which it hasn't been yet when it's asked.
    private func show(_ id: String, _ proxy: ScrollViewProxy) {
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(50))
            withAnimation { proxy.scrollTo(id, anchor: .top) }
        }
    }

    // MARK: - Title

    private func header(_ task: TaskDetail) -> some View {
        RecordHeader(showsActions: false) {
            if canWriteNotes || task.done {
                doneButton(task)
                    // The ring sits inside its 44 points, so this puts it in line with the icons.
                    .padding(.horizontal, -11)
            }
        } content: {
            TaskTextField(
                value: task.title,
                name: text("contactsTasks.taskTitlePlaceholder"),
                offer: text("contactsTasks.taskTitlePlaceholder"),
                limit: taskTitleMax,
                allowsEmpty: false,
                isReadOnly: !canWriteNotes,
                onSave: { title, _ in model.rename(title) }
            )
            .id(model.resets)
            .font(.golos(20, weight: .semibold))
            .foregroundStyle(BrandColor.ink)
            HStack(spacing: 8) {
                TaskNumberTag(number: task.number)
                if !task.isHidden { alerts(task) }
            }
            .padding(.top, -8)
        } trailing: {
            EmptyView()
        } actions: {
            EmptyView()
        }
    }

    @ViewBuilder
    private func alerts(_ task: TaskDetail) -> some View {
        switch alertSign(task, meUserId: me.user_id) {
        case .following: RecordSign(symbol: "bell.badge", label: text("contactsTasks.following"))
        case .muted: RecordSign(symbol: "bell.slash", label: text("thread.mutedBadge"))
        case nil: EmptyView()
        }
    }

    @ViewBuilder
    private func doneButton(_ task: TaskDetail) -> some View {
        if task.isHidden {
            Circle()
                .strokeBorder(BrandColor.muted500, style: StrokeStyle(lineWidth: 1.5, dash: [3, 3]))
                .frame(width: 22, height: 22)
                .frame(width: 44, height: 44)
                .accessibilityHidden(true)
        } else if !canWriteNotes {
            TaskDoneRing(isDone: true)
                .accessibilityElement()
                .accessibilityLabel(text("contactsTasks.done"))
        } else {
            Button { model.toggleDone(by: me.user_id) } label: { TaskDoneRing(isDone: task.done) }
                .buttonStyle(.plain)
                .disabled(!task.doneToggleAllowed)
                .accessibilityLabel(text(task.done ? "contactsTasks.markNotDone" : "contactsTasks.markDone"))
        }
    }

    // MARK: - Fields

    private var clock: TaskClock { TaskClock(in: workspaceZone) }

    private func fields(_ task: TaskDetail) -> some View {
        TaskFields(
            values: TaskFieldValues(
                task, clock: clock, locale: appLocale, meUserId: me.user_id, nameOf: { model.name(of: $0) }
            ),
            actions: fieldActions(task),
            choices: TaskFieldChoices(
                members: model.members,
                tags: model.tags,
                meUserId: me.user_id,
                textingCustomer: task.conversation_id == nil ? nil : (task.contact?.name ?? ""),
                searchCustomers: customerSearch(graph: graph, companyId: companyId),
                searchReferences: referenceSearchClosure(graph: graph, companyId: companyId)
            ),
            isReadOnly: !canWriteNotes,
            blockers: task.isHidden
                ? nil : TaskBlockers(links: blockersOf(model.links), onRemove: canWriteNotes ? unlink : nil),
            offer: offer(on: task)
        )
        .id(model.resets)
    }

    private var runningLateSheet: some View {
        RunningLateSheet(
            people: [me.user_id], meUserId: me.user_id, nameOf: { model.name(of: $0) }, load: model.loadLate
        ) { change, message in
            isLate = false
            pushBack(change, message: message)
        }
    }

    private func pushBack(_ change: BookingChange, message: String) {
        let today = clock.today
        Task {
            do {
                let saved = try await model.saveVisits(change, today: today)
                let tasks = saved.tasks(of: change)
                tell(saved, tasks: tasks, done: Toast.undoable(
                    id: AppRouter.newNoticeId(), text: saved.news(message, locale: appLocale), locale: appLocale
                ) {
                    Task {
                        do {
                            tell(try await model.saveVisits(saved.undo, today: today), tasks: tasks)
                        } catch {
                            AppRouter.shared.say(error.userMessage)
                        }
                    }
                })
            } catch {
                AppRouter.shared.say(error.userMessage)
            }
        }
    }

    private func tell(_ saved: SavedBookings, tasks: [String], done: ThreadNotice? = nil) {
        model.refresh()
        AskToText.shared.changed(tasks: tasks, offers: saved.offers, done: done, api: graph.api, companyId: companyId)
    }

    /// Only while there is no visit ahead: the times offered are about the next one.
    private func offer(on task: TaskDetail) -> TaskOfferRow? {
        guard let offer = model.offer, !task.isHidden, !task.done,
              task.visitsAhead(clock, nameOf: { _ in nil }).isEmpty
        else { return nil }
        return TaskOfferRow(
            offer: offer,
            clock: clock,
            isBusy: model.isChangingOffer,
            canChange: canWriteNotes,
            onBook: { model.bookPicked(offer) },
            onStop: { model.stopWaiting(for: offer) }
        )
    }

    private func offered(_ news: String) {
        model.refresh()
        AppRouter.shared.say(news)
    }

    private func fieldActions(_ task: TaskDetail) -> TaskFieldActions {
        var actions = TaskFieldActions(
            setDue: { model.setDue($0) },
            setPeople: { model.setPeople($0) },
            setAddress: { model.setAddress($0) },
            setNotes: { model.setNotes($0, over: $1) },
            setPriority: { model.setPriority($0) },
            setRepeat: { model.setRepeat($0, firstDue: $1, clock: clock) },
            addTag: { model.addTag(id: $0.id, name: nil) },
            createTag: { model.addTag(id: nil, name: $0) },
            removeTag: { model.removeTag($0) }
        )
        if canWriteNotes { actions.setReminder = { model.setReminder($0) } }
        if let contactId = task.contact?.id {
            actions.openCustomer = { AppRouter.shared.openContactId = contactId }
        }
        guard !task.isHidden else { return actions }
        if canWriteNotes {
            actions.sayOnMyWay = { model.sayOnMyWay($0) }
            if task.on_my_way?.late == true { actions.runLate = { isLate = true } }
        }
        if !hasChecklist(task) { actions.addChecklist = { startsChecklist = true } }

        if canWriteNotes { actions.again = { model.doAgain(months: $0) } }
        let label = text(model.askKey)
        if task.done, let conversationId = task.ask_in {
            let ask = LineAction(id: "ask", label: label) {
                let work = PaymentPrefill(taskId: task.id, description: task.title)
                AppRouter.shared.askForPayment(conversationId: conversationId, for: work)
            }
            actions.askForWork = NextStep(label: label, actions: [ask], isBusy: model.canCharge == nil)
        }
        if let work = task.to_bill, model.canCharge != nil {
            actions.bill = NextStep(label: label, actions: [LineAction(id: "bill", label: label) {
                AppRouter.shared.askForPayment(conversationId: work.conversation_id, for: work.work.prefill)
            }])
            actions.money = model.moneyChanger.waysToBill(work.work, locale: appLocale)
        } else if let payment = task.payment {
            let line = paymentLine(payment, changer: model.moneyChanger, locale: appLocale)
            actions.money = (line.main?.actions ?? []) + line.more
        } else if let settled = task.settled {
            let label = AppStrings.translate(appLocale, "quotes.unsettle")
            actions.money = [LineAction(id: "unsettle", label: label) { model.moneyChanger.unsettle(settled.quote_id, locale: appLocale) }]
        }
        if !task.done, canWriteNotes {
            actions.book = { visit in
                let last = task.visitsAhead(clock, nameOf: { _ in nil }).last
                openBooking = OpenBooking(visit: visit, after: visit == nil ? last : nil)
            }
        }
        if let conversationId = task.conversation_id ?? task.customer_conversation_id, let onOpenConversation {
            actions.openConversation = { onOpenConversation(conversationId, nil) }
        }
        // Once it has one, the task's menu takes them off.
        guard canWriteNotes, !task.isFromSource, task.contact == nil else { return actions }
        actions.setCustomer = { picked in
            if let picked { model.setCustomer(picked) }
        }
        return actions
    }

    // MARK: - Checklist

    private func hasChecklist(_ task: TaskDetail) -> Bool {
        startsChecklist || !task.checklistLines.isEmpty
    }

    @ViewBuilder
    private func checklist(_ task: TaskDetail) -> some View {
        if hasChecklist(task) {
            TaskChecklist(
                lines: task.checklistLines,
                isReadOnly: !canChange(task),
                onChange: { model.changeChecklist($0) },
                onRemove: { model.removeLine($0) }
            )
        }
    }

    // MARK: - What the crew wrote, and where it came from

    @ViewBuilder
    private func story(_ task: TaskDetail) -> some View {
        TaskNotesSection(model: model, me: me, waiting: waitingNotes).id(Self.notes)
        if task.source_message != nil || task.source_call != nil {
            TaskSourceBlock(task: task, onOpen: sourceOpener)
        }
        if !task.attachments.isEmpty {
            TaskFilesSection(
                task: task,
                model: model,
                nameOf: { model.name(of: $0) },
                canWrite: canWriteNotes,
                canDelete: mayDeleteFile
            )
        }
    }

    @ViewBuilder
    private var links: some View {
        let others = model.links.filter { $0.relation != TaskRelation.blockedBy }
        if !others.isEmpty { TaskLinksSection(links: others, onRemove: canWriteNotes ? unlink : nil) }
    }

    private func unlink(_ link: TaskLink) {
        model.unlink(link)
    }

    /// Notes on this task that this phone has kept and the server does not have yet.
    private var waitingNotes: [QueuedSend] {
        graph.outbox.store.all().filter {
            $0.what == .note && $0.taskId == taskId && $0.ownerUserId == me.user_id
        }
    }

    /// Goes down as a note, or a file of one, reaches the server.
    private var stillWaiting: Int {
        waitingNotes.reduce(0) { $0 + $1.media.count + ($1.savedNoteId == nil ? 1 : 0) }
    }

    private var canWriteNotes: Bool {
        let role = me.memberships.first { $0.company_id == companyId }?.role
        return MemberRole.has(role, Capability.conversationsNote)
    }

    /// They may change it, and it isn't from a number they can't see.
    private func canChange(_ task: TaskDetail) -> Bool { !task.isHidden && canWriteNotes }

    private func mayDeleteFile(_ file: TaskAttachmentItem) -> Bool {
        let role = me.memberships.first { $0.company_id == companyId }?.role
        return RecordDeletion.canDeleteFile(
            role: role, meUserId: me.user_id, uploadedBy: file.uploaded_by_user_id
        )
    }

    private var sourceOpener: (@MainActor (TaskSourceLink) -> Void)? {
        guard let onOpenConversation else { return nil }
        return { link in
            if let session = link.callSessionId {
                AppRouter.shared.openCallSessionId = session
            } else {
                onOpenConversation(link.conversationId, link.messageId)
            }
        }
    }

    private func composer(_ task: TaskDetail) -> some View {
        TaskNoteComposer(
            outbox: graph.outbox,
            meUserId: me.user_id,
            companyId: companyId,
            conversationId: task.message_id == nil ? nil : task.conversation_id,
            taskId: taskId,
            onKept: { isAwaitingPosted = true },
            referenceSearch: referenceSearchClosure(graph: graph, companyId: companyId)
        )
    }

    // MARK: - Menu

    private func actions(_ task: TaskDetail) -> [RecordAction] {
        let role = me.memberships.first { $0.company_id == companyId }?.role
        let hasDate = task.due(clock) != nil || task.booking(clock) != nil
        let canConfirm = canChange(task) && (task.confirmed_at != nil || (task.contact != nil && !task.done && hasDate))
        return taskActions(
            TaskActionsInput(
                done: task.done,
                hasAccess: !task.isHidden,
                canDelete: RecordDeletion.canDelete(role: role) && !model.isDeleting,
                canOpen: false,
                canCopyLink: false,
                movesDue: false,
                isConfirmed: canConfirm ? task.confirmed_at != nil : nil,
                isFollowing: task.isHidden ? nil : task.subscribed == true,
                canLink: canChange(task),
                canRemoveCustomer: canChange(task) && !task.isFromSource && task.contact != nil,
                allowedActions: task.allowed_actions
            )
        )
        // Its circle is beside this menu.
        .filter { $0.id != TaskActionId.done }
    }

    private func menu(_ task: TaskDetail) -> some View {
        Menu {
            RecordMenuContent(actions: actions(task)) { actionId, choice in
                perform(actionId, choice)
            }
        } label: {
            Image(systemName: "ellipsis.circle")
        }
        .accessibilityLabel(text("contactsTasks.taskActions"))
    }

    private func perform(_ actionId: String, _ choice: String?) {
        switch actionId {
        case TaskActionId.confirmed:
            model.toggleConfirmed()
        case TaskActionId.removeCustomer:
            model.removeCustomer()
        case TaskActionId.following:
            model.toggleFollowing()
        case TaskActionId.link:
            guard let choice else { return }
            linkRelation = choice
            linkingOpen = true
        case TaskActionId.delete:
            model.requestDelete()
        default:
            break
        }
    }
}

/// The visit whose form is open. Nil in it books another, like the last one when there is one.
private struct OpenBooking: Identifiable {
    let id = UUID()
    let visit: VisitAhead?
    let after: VisitAhead?
}

/// What a change can ask before it goes through.
private struct TaskDetailQuestions: ViewModifier {
    @Bindable var model: TaskDetailModel

    @Environment(\.appLocale) private var appLocale

    func body(content: Content) -> some View {
        content
            .confirmationDialog(
                text("contactsTasks.scopeTitle"), isPresented: $model.asksScope, titleVisibility: .visible
            ) {
                Button(text("contactsTasks.scopeThis")) { model.answerScope(TaskScope.this) }
                Button(text("contactsTasks.scopeFuture")) { model.answerScope(TaskScope.future) }
                Button(text("common.cancel"), role: .cancel) { model.answerScope(nil) }
            } message: {
                Text(text("contactsTasks.scopeBody"))
            }
            .onChange(of: model.asksScope) { _, isAsking in
                // Closed without a choice.
                if !isAsking { model.answerScope(nil) }
            }
            .deleteScopeDialog(isPresented: $model.asksDeleteScope) { model.delete(scope: $0) }
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}
