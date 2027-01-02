import Foundation
import Observation

/// An open task: what the server says about it, and each change made to it.
@MainActor
@Observable
final class TaskDetailModel {
    enum Phase {
        case loading
        case ready(TaskDetail)
        /// Somebody deleted it.
        case gone
        case failed(String)
    }

    enum PhotosWait { case sending, linking, stopping }

    /// What somebody has typed over one of their comments.
    struct CommentEdit {
        let id: String
        var words: String
    }

    /// Told which of a repeating task's dates it is for.
    private typealias Edit = @MainActor (_ scope: String?) async throws -> Void

    let graph: AppGraph
    let companyId: String
    let taskId: String

    private(set) var phase = Phase.loading
    /// Empty until they load.
    private(set) var members: [Member] = []
    private(set) var tags: [Tag] = []
    /// What people wrote about the task.
    private(set) var notes: [TaskFeedItem] = []
    private(set) var earlierNotes: String?
    /// None of them could be read, so the task can't say it has none.
    private(set) var notesFailed = false
    private(set) var links: [TaskLink] = []
    /// Whether the customer can pay by card. Nil until that is known.
    private(set) var canCharge: Bool?
    /// Without card payments nobody can be asked for it, and the money is only written down.
    var askKey: String { canCharge == false ? "payments.recordAction" : "quotes.askForPayment" }
    /// Times its customer was offered (D277).
    private(set) var offer: VisitOffer?
    private(set) var isChangingOffer = false
    /// Goes up when the task should be read again.
    private(set) var refreshes = 0
    /// Goes up when an edit is given up, so the fields go back to what is saved.
    private(set) var resets = 0
    private(set) var isDeleting = false
    /// What the customer's photos are waiting on.
    private(set) var photosWait: PhotosWait?
    /// A fresh link to the photos, for the share sheet.
    var photoLink: String?
    private(set) var isDeleted = false
    var asksScope = false
    var asksDeleteScope = false
    /// Kept here because reading the list again draws its rows afresh.
    var commentEdit: CommentEdit?

    @ObservationIgnored var isShown = false
    @ObservationIgnored private var waitingForScope: [Edit] = []
    @ObservationIgnored private var hasReadNotes = false
    /// Notes that did not save, and the saved ones each was written over.
    @ObservationIgnored private var unsavedNotes: [String: String] = [:]
    @ObservationIgnored private var checklistChanges = 0
    /// Writes down that finished work was paid for, or that nothing is left to bill.
    @ObservationIgnored private(set) lazy var moneyChanger = PaymentChanger(
        payments: PaymentsApi(api: graph.api), companyId: companyId, canText: true,
        onChanged: { [weak self] in await self?.load() }
    )
    /// The words of the last "On my way" that isn't known to have gone out.
    @ObservationIgnored private var lastTold: (words: String, key: String)?

    init(graph: AppGraph, companyId: String, taskId: String) {
        self.graph = graph
        self.companyId = companyId
        self.taskId = taskId
    }

    var task: TaskDetail? {
        if case .ready(let task) = phase { return task }
        return nil
    }

    var mutations: TaskMutations { TaskMutations(api: graph.api) }

    func changeWords(of item: TaskFeedItem, to words: String) async throws {
        guard item.kind == "note" else {
            _ = try await mutations.editComment(
                companyId: companyId, taskId: taskId, commentId: item.id, body: words
            )
            return
        }
        _ = try await MessagingRepository(api: graph.api).editNote(
            companyId: companyId, messageId: item.id, body: words
        )
    }

    func deleteWords(_ item: TaskFeedItem, locale: String?) async throws {
        guard item.kind == "note" else {
            try await mutations.deleteComment(companyId: companyId, taskId: taskId, commentId: item.id)
            refresh()
            return
        }
        let deletion = RecordDeletionRepository(api: graph.api)
        try await deletion.deleteMessage(companyId: companyId, messageId: item.id)
        refresh()
        AppRouter.shared.notice = Toast.undoable(
            id: AppRouter.newNoticeId(),
            text: AppStrings.translate(locale, "thread.noteDeleted"),
            locale: locale
        ) { [companyId] in
            Task {
                do {
                    try await deletion.restore(companyId: companyId, kind: .message, id: item.id)
                    self.refresh()
                } catch {
                    AppRouter.shared.say(error.userMessage)
                }
            }
        }
    }

    func name(of userId: String?) -> String? {
        guard let name = members.first(where: { $0.user_id == userId })?.display_name, !name.isBlank else {
            return nil
        }
        return name
    }

    private func text(_ key: String) -> String {
        AppStrings.translate(UiLocaleStore.shared.resolved, key)
    }

    // MARK: - Reading

    func refresh() { refreshes += 1 }

    func loadPayoutAccount() async {
        guard canCharge == nil, task?.to_bill != nil || task?.ask_in != nil else { return }
        let account = try? await PayoutAccountCache.shared.account(
            companyId: companyId, using: PaymentsApi(api: graph.api)
        )
        canCharge = account?.resolvedReadiness == .ready
    }

    func load() async {
        if case .loading = phase,
           let cached: TaskDetail = await graph.api.cachedGet("/v1/tasks/\(taskId)", companyId: companyId),
           !Task.isCancelled {
            phase = .ready(cached)
        }
        do {
            let fresh = try await mutations.detail(companyId: companyId, taskId: taskId)
            phase = .ready(fresh)
        } catch is CancellationError {
            return
        } catch let error as ApiError where error.code == ApiErrorCode.notFound {
            // Deleting it here closes the screen instead.
            if !isDeleted { phase = .gone }
        } catch {
            // A refresh that fails keeps what's on screen.
            if task != nil, (error as? ApiError)?.invalidatesOfflineReads != true { return }
            phase = .failed(error.userMessage)
        }
    }

    func loadNotes() async {
        guard let task, !task.isHidden else { return }
        guard let page = try? await mutations.activity(companyId: companyId, taskId: taskId) else {
            notesFailed = !hasReadNotes && !Task.isCancelled
            return
        }
        notesFailed = false
        notes = page.data.filter(\.isWritten)
        earlierNotes = page.next_cursor
        hasReadNotes = true
    }

    func loadEarlierNotes() {
        guard let cursor = earlierNotes else { return }
        Task {
            do {
                let page = try await mutations.activity(companyId: companyId, taskId: taskId, cursor: cursor)
                notes = page.data.filter(\.isWritten) + notes
                earlierNotes = page.next_cursor
            } catch {
                AppRouter.shared.say(error.userMessage)
            }
        }
    }

    func loadLinks() async {
        let found = try? await TaskReferencesApi(api: graph.api).links(companyId: companyId, taskId: taskId)
        if let found { links = found }
    }

    /// A failed read keeps what was read before.
    func loadOffer() async {
        guard let task, !task.isHidden, !task.done else { return }
        if let found = try? await offers.offers(taskId: taskId) { offer = found.first }
    }

    func loadChoices() async {
        let api = mutations
        let company = companyId
        async let people = try? await api.members(companyId: company)
        async let labels = try? await api.tags(companyId: company)
        members = await people?.data ?? []
        tags = await labels?.data ?? []
    }

    /// Details change on `task.changed`, and a task made from a text is done when its text is.
    func followChanges() async {
        for await event in await graph.realtime.events() {
            switch event.event {
            case "task.changed":
                let changed = event.payload["conversation_id"]?.stringValue
                let mine = task?.conversation_id
                if changed == nil || mine == nil || changed == mine { refresh() }
            // Who is driving there, and when they arrive, is read from our texts (D296).
            case "message.created":
                let texted = event.payload["conversation_id"]?.stringValue
                let isOurs = event.payload["direction"]?.stringValue == MessageDirection.outbound
                if isOurs, texted == task?.conversation_id ?? task?.customer_conversation_id { refresh() }
            case "contact.changed":
                if event.changesContact(task?.contact?.id) { refresh() }
            case "message.status":
                let changed = event.payload["message_id"]?.stringValue
                // One that failed may be what the customer was told about the visit.
                let hasFailed = event.payload["status"]?.stringValue == MessageStatus.failed
                if task == nil || changed == task?.message_id || hasFailed { refresh() }
            case "quote.updated", "payment.updated":
                // What is left to ask for on finished work.
                let changed = event.payload["conversation_id"]?.stringValue
                if let task, task.done, changed == task.conversation_id { refresh() }
            default:
                break
            }
        }
    }

    // MARK: - Saving

    private func save(_ work: @escaping @MainActor () async throws -> Void) {
        Task {
            do {
                try await work()
                refresh()
            } catch {
                AppRouter.shared.say(error.userMessage)
            }
        }
    }

    /// Shows a change at once, and takes it back when it doesn't go through.
    private func showAndSave(
        _ change: (inout TaskDetail) -> Void,
        _ work: @escaping @MainActor () async throws -> Void
    ) {
        guard let before = task else { return }
        var after = before
        change(&after)
        phase = .ready(after)
        Task {
            do {
                try await work()
            } catch {
                phase = .ready(before)
                AppRouter.shared.say(error.userMessage)
            }
            refresh()
        }
    }

    /// An edit to a repeating task asks first whether the later ones change too.
    private func edit(_ change: @escaping Edit) {
        guard taskNeedsScope(task?.repeatRule) else {
            save { try await change(nil) }
            return
        }
        waitingForScope.append(change)
        Task {
            // A sheet that has just closed swallows a question asked in the same breath.
            try? await Task.sleep(for: .milliseconds(300))
            guard !waitingForScope.isEmpty else { return }
            if isShown {
                asksScope = true
            } else {
                // The screen closed on a field being typed in, so there is nobody to ask.
                answerScope(TaskScope.this)
            }
        }
    }

    /// Nil gives the edit up.
    func answerScope(_ scope: String?) {
        asksScope = false
        let edits = waitingForScope
        waitingForScope = []
        guard !edits.isEmpty else { return }
        guard let scope else {
            resets += 1
            return
        }
        save {
            for change in edits { try await change(scope) }
        }
    }

    private func update(_ body: JSONValue, scope: String? = nil) async throws {
        let row = try await mutations.update(companyId: companyId, taskId: taskId, body: body, scope: scope)
        if let task { phase = .ready(task.applying(row)) }
        AskToText.shared.changed(tasks: [taskId], offers: row.offers, api: graph.api, companyId: companyId)
    }

    // MARK: - Changes

    func rename(_ title: String) {
        edit { [self] scope in try await update(taskRenameBody(title), scope: scope) }
    }

    func setDue(_ due: TaskDue?) {
        edit { [self] scope in try await update(.object(taskDueFields(due)), scope: scope) }
    }

    func setPeople(_ userIds: [String]) {
        guard userIds != task?.assigneeIds else { return }
        edit { [self] scope in try await update(taskAssigneesBody(userIds), scope: scope) }
    }

    func setAddress(_ line: String) {
        let body = taskAddressPatchBody(readAddress(line) ?? AddressFieldValues(), provenance: AddressProvenance.manual)
        edit { [self] scope in try await update(body, scope: scope) }
    }

    /// `was` is the text the notes were written over.
    func setNotes(_ notes: String, over was: String) {
        edit { [self] scope in
            let base = unsavedNotes[was] ?? was
            unsavedNotes[notes] = base
            try await update(taskDescribeBody(notes, was: base), scope: scope)
            unsavedNotes[notes] = nil
        }
    }

    func setPriority(_ priority: TaskPriority) {
        guard priority != task?.priorityValue else { return }
        edit { [self] scope in try await update(taskPriorityBody(priority), scope: scope) }
    }

    func addTag(id: String?, name: String?) {
        edit { [self] scope in
            _ = try await mutations.addTag(companyId: companyId, taskId: taskId, tagId: id, name: name, scope: scope)
        }
    }

    func removeTag(_ label: TaskLabel) {
        edit { [self] scope in
            try await mutations.removeTag(companyId: companyId, taskId: taskId, tagId: label.id, scope: scope)
        }
    }

    /// A repeat is always for this task and the ones after it, so it never asks which.
    func setRepeat(_ draft: TaskRepeatDraft?, firstDue: TaskDue?, clock: TaskClock) {
        guard let task else { return }
        let due = firstDue ?? task.due(clock)
        var fields: [String: JSONValue] = [:]
        if let firstDue { fields = taskDueFields(firstDue) }
        fields["repeat"] = draft?.wireBody(due: due?.day) ?? .null
        let body = JSONValue.object(fields)
        save { [self] in try await update(body) }
    }

    /// The same work, that many months from today.
    func doAgain(months: Int) {
        save { [self] in
            try await update(taskAgainBody(months: months))
            AppRouter.shared.notice = Toast.undoable(
                id: AppRouter.newNoticeId(),
                text: text("contactsTasks.againSet"),
                locale: UiLocaleStore.shared.resolved
            ) {
                self.stopRepeating()
            }
        }
    }

    private func stopRepeating() {
        save { [self] in try await update(.object(["repeat": .null])) }
    }

    func setCustomer(_ customer: Contact) {
        save { [self] in
            let conversationId = await findBookingConversation(graph: graph, companyId: companyId, contact: customer)
            try await mutations.setCustomer(
                companyId: companyId, taskId: taskId, contactId: customer.id, conversationId: conversationId
            )
        }
    }

    func removeCustomer() {
        guard let contactId = task?.contact?.id else { return }
        let conversationId = task?.conversation_id
        save { [self] in
            try await mutations.setCustomer(
                companyId: companyId, taskId: taskId, contactId: nil, conversationId: nil
            )
            AppRouter.shared.notice = Toast.undoable(
                id: AppRouter.newNoticeId(),
                text: text("contactsTasks.customerRemoved"),
                locale: UiLocaleStore.shared.resolved
            ) {
                self.putBack(contactId, conversationId)
            }
        }
    }

    private func putBack(_ contactId: String, _ conversationId: String?) {
        save { [self] in
            try await mutations.setCustomer(
                companyId: companyId, taskId: taskId, contactId: contactId, conversationId: conversationId
            )
        }
    }

    func setReminder(_ isOn: Bool) {
        showAndSave({ task in
            task.reminders_off = !isOn
            task.reminders = nil
        }, { [self] in
            _ = try await mutations.setReminders(companyId: companyId, taskId: taskId, off: !isOn)
        })
    }

    func toggleDone(by meUserId: String) {
        guard let task else { return }
        let isDone = !task.done
        if isDone { Haptics.confirm() } else { Haptics.tap() }
        showAndSave({
            $0.done = isDone
            $0.done_at = isDone ? isoTimestamp(Date()) : nil
            $0.done_by_user_id = isDone ? meUserId : nil
        }, { [self] in
            try await graph.outbox.setTaskDone(
                companyId: companyId, taskId: taskId, messageId: task.message_id, done: isDone
            )
        })
    }

    /// D236: shows at once and doesn't wait for the change before it, so a list can be ticked
    /// off as fast as somebody presses. The phone keeps the order.
    func changeChecklist(_ change: ChecklistChange) {
        guard var task, !isDeleted else { return }
        // A line removed while its words were being typed is not reworded as well.
        if let id = change.id, !task.checklistLines.contains(where: { $0.id == id }) { return }
        task.checklist = change.applied(to: task.checklistLines)
        phase = .ready(task)
        checklistChanges += 1
        Task {
            do {
                try await graph.outbox.changeChecklist(companyId: companyId, taskId: taskId, change: change)
            } catch {
                AppRouter.shared.say(error.userMessage)
            }
            // Reading it between two of them would take the second one off the screen.
            checklistChanges -= 1
            if checklistChanges == 0 { refresh() }
        }
    }

    func removeLine(_ line: ChecklistLine) {
        guard let at = task?.checklistLines.firstIndex(where: { $0.id == line.id }) else { return }
        changeChecklist(ChecklistChange(remove: line.id))
        AppRouter.shared.notice = Toast.undoable(
            id: AppRouter.newNoticeId(),
            text: text("contactsTasks.checklistRemoved"),
            locale: UiLocaleStore.shared.resolved
        ) {
            self.changeChecklist(ChecklistChange(add: [line], at: at))
        }
    }

    /// D296: tells the customer somebody is driving there. It goes now or not at all: a text
    /// about twenty minutes isn't kept on the phone until there is signal again.
    func sayOnMyWay(_ choice: OnMyWayChoice) {
        guard let offer = task?.on_my_way else { return }
        // The answer may be lost after the text went out, and the same words again never send a second one.
        let key = lastTold?.words == choice.text ? lastTold?.key ?? UUID().uuidString : UUID().uuidString
        lastTold = (choice.text, key)
        showAndSave({ task in
            task.on_my_way?.failed = false
            task.on_my_way?.choices = []
        }, { [self] in
            _ = try await MessagingRepository(api: graph.api).send(
                companyId: companyId, conversationId: offer.conversation_id, body: choice.text, media: nil, idempotencyKey: key
            )
            lastTold = nil
        })
    }

    /// Where today's visits of `person` land when they are that much later (D313).
    func loadLate(_ person: String, _ minutes: Int) async throws -> DayMove {
        try await graph.api.get(
            "/v1/planner/late", query: RunningLateSheet.query(person: person, minutes: minutes), companyId: companyId,
            useOfflineFallback: false
        )
    }

    func saveVisits(_ change: BookingChange, today: String) async throws -> SavedBookings {
        try await graph.api.put(
            "/v1/planner/bookings",
            body: BookingsRequest(day: PlannerClock.monday(of: today), change: change),
            companyId: companyId
        )
    }

    func toggleConfirmed() {
        guard let task else { return }
        let isConfirmed = task.confirmed_at == nil
        showAndSave({ $0.confirmed_at = isConfirmed ? encodeDueAt(Date()) : nil }, { [self] in
            try await mutations.setConfirmed(companyId: companyId, taskId: taskId, confirmed: isConfirmed)
        })
    }

    func toggleFollowing() {
        guard let task else { return }
        let isFollowing = task.subscribed != true
        showAndSave({ $0.subscribed = isFollowing }, { [self] in
            try await mutations.follow(companyId: companyId, taskId: taskId, follow: isFollowing)
        })
    }

    // MARK: - The times its customer can pick from

    private var offers: VisitOffersApi { VisitOffersApi(api: graph.api, companyId: companyId) }

    func bookPicked(_ offer: VisitOffer) {
        changeOffer { [self] in
            let texts = try await offers.book(offer.id).offers ?? []
            AskToText.shared.changed(tasks: [taskId], offers: texts, api: graph.api, companyId: companyId)
            if texts.isEmpty { AppRouter.shared.say(text("contactsTasks.offerBooked")) }
        }
    }

    func stopWaiting(for offer: VisitOffer) {
        changeOffer { [self] in try await offers.end(offer.id) }
    }

    private func changeOffer(_ work: @escaping @MainActor () async throws -> Void) {
        guard !isChangingOffer else { return }
        isChangingOffer = true
        Task {
            do {
                try await work()
            } catch {
                AppRouter.shared.say(error.userMessage)
            }
            // The button stays off until the task says how it ended.
            await load()
            await loadOffer()
            isChangingOffer = false
        }
    }

    // MARK: - The customer's photos

    /// D224: says whether one visit's photos are before or after. Nil takes the label off.
    func labelPhotos(noteId: String, phase: String?) {
        Haptics.tap()
        showAndSave({ task in
            for index in task.attachments.indices where task.attachments[index].note_id == noteId {
                task.attachments[index].work_phase = phase
            }
        }, { [self] in
            try await mutations.labelJobPhotos(companyId: companyId, taskId: taskId, noteId: noteId, phase: phase)
        })
    }

    func sendPhotos() {
        withPhotos(.sending) { [self] in
            var share = try await mutations.sendJobPhotos(companyId: companyId, taskId: taskId)
            share.text = "sent"
            showPhotoShare(share)
            AppRouter.shared.say(text("contactsTasks.jobPhotosSent"))
        }
    }

    func linkPhotos() {
        withPhotos(.linking) { [self] in
            let link = try await mutations.shareJobPhotos(companyId: companyId, taskId: taskId)
            showPhotoShare(JobPhotoShare(expires_at: link.expires_at, text: task?.photo_share?.text))
            if isShown { photoLink = link.url }
        }
    }

    func stopSharingPhotos() {
        withPhotos(.stopping) { [self] in
            try await mutations.revokeJobPhotos(companyId: companyId, taskId: taskId)
            showPhotoShare(nil)
            AppRouter.shared.say(text("contactsTasks.jobPhotosOff"))
        }
    }

    private func showPhotoShare(_ share: JobPhotoShare?) {
        guard var task else { return }
        task.photo_share = share
        phase = .ready(task)
    }

    private func withPhotos(_ step: PhotosWait, _ work: @escaping @MainActor () async throws -> Void) {
        guard photosWait == nil else { return }
        photosWait = step
        Haptics.tap()
        Task {
            do {
                try await work()
            } catch {
                AppRouter.shared.say(error.userMessage)
                // A text the carrier turned away keeps its link, for the retry in the conversation.
                refresh()
            }
            photosWait = nil
        }
    }

    func link(_ relation: String, to otherTaskId: String) {
        Task {
            do {
                _ = try await TaskReferencesApi(api: graph.api).addLink(
                    companyId: companyId, taskId: taskId, relation: relation, otherTaskId: otherTaskId
                )
                refresh()
            } catch {
                AppRouter.shared.say(taskLinkErrorKey(error).map { text($0) } ?? error.userMessage)
            }
        }
    }

    func unlink(_ link: TaskLink) {
        links.removeAll { $0.id == link.id }
        Task {
            do {
                try await TaskReferencesApi(api: graph.api).removeLink(
                    companyId: companyId, taskId: taskId, otherTaskId: link.task_id, relation: link.relation
                )
            } catch {
                AppRouter.shared.say(error.userMessage)
            }
            refresh()
        }
    }

    // MARK: - Deleting

    func requestDelete() {
        if taskNeedsScope(task?.repeatRule) {
            asksDeleteScope = true
        } else {
            delete(scope: nil)
        }
    }

    func deleteFile(_ fileId: String) async {
        do {
            try await mutations.deleteAttachment(companyId: companyId, attachmentId: fileId)
            refresh()
        } catch {
            AppRouter.shared.say(error.userMessage)
        }
    }

    func delete(scope: String?) {
        guard !isDeleting else { return }
        isDeleting = true
        Task {
            do {
                let offers = try await mutations.delete(companyId: companyId, taskId: taskId, scope: scope)
                isDeleted = true
                sayTasksDeleted(
                    text("contactsTasks.deleted"), ids: [taskId], offers: offers, api: graph.api,
                    companyId: companyId, locale: UiLocaleStore.shared.resolved
                )
            } catch let error as ApiError where error.code == ApiErrorCode.forbidden {
                AppRouter.shared.say(text("contactsTasks.deleteForbidden"))
            } catch {
                AppRouter.shared.say(error.userMessage)
            }
            isDeleting = false
        }
    }
}
