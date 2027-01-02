import SwiftUI

/// One conversation (D245): who it is with, the one line that says what they need, what
/// was said (newest-first, flipped scroll so index 0 is the bottom), and the box to
/// answer in. State-based detail screen — callers own the "which conversation is open"
/// state, mirroring the Android ThreadScreen.
@MainActor
struct ThreadView: View {
    let graph: AppGraph
    let companyId: String
    let me: Me
    let conversationId: String
    /// Search-result jump target: scroll to + flash this message once it is in
    /// the timeline (#186 item 2). Nil for an ordinary open.
    var highlightMessageId: String? = nil
    var findQuery: String? = nil
    var incomingShare: SharedAttachments? = nil
    var onShareConsumed: @MainActor () -> Void = {}
    /// The work whose money was asked for elsewhere: its form opens, once (D338, D345).
    var askFor: PaymentPrefill? = nil
    let onBack: @MainActor () -> Void

    @State private var controller: ThreadController?
    @State private var composer: ComposerState?
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Group {
            if let controller, let composer {
                ThreadBody(
                    graph: graph,
                    companyId: companyId,
                    controller: controller,
                    composer: composer,
                    me: me,
                    highlightMessageId: highlightMessageId,
                    findQuery: findQuery,
                    incomingShare: incomingShare,
                    onShareConsumed: onShareConsumed,
                    askFor: askFor,
                    onBack: onBack
                )
                .id(controller.conversationId)
                .fileHold(api: graph.api, companyId: companyId, me: me)
            } else {
                CenteredLoading()
            }
        }
        .task(id: conversationId) {
            if controller?.conversationId != conversationId {
                let repo = MessagingRepository(api: graph.api)
                let created = ThreadController(
                    repo: repo,
                    meApi: graph.meApi,
                    contacts: ContactMutations(
                        api: graph.api,
                        multipart: MultipartClient(api: graph.api, sessionStore: graph.sessionStore)
                    ),
                    companyId: companyId,
                    conversationId: conversationId,
                    meUserId: me.user_id,
                    tickTask: { taskId, messageId, done in
                        try await graph.outbox.setTaskDone(
                            companyId: companyId,
                            taskId: taskId,
                            messageId: messageId,
                            done: done,
                            conversationId: conversationId
                        )
                    },
                    outbox: graph.outbox.store,
                    requestOutboxFlush: graph.outbox.requestFlush
                )
                controller = created
                composer = ComposerState(draftKey: conversationId, drafts: ComposerDrafts())
                created.start()
            }
        }
        .task(id: conversationId) {
            for await event in await graph.realtime.events() {
                controller?.onRealtime(event)
            }
        }
        .task(id: conversationId) {
            for await _ in await graph.realtime.reconnected() {
                controller?.refreshAfterReconnect()
            }
        }
        .onChange(of: graph.outbox.store.all(), initial: true) { _, rows in
            controller?.updateQueuedRows(rows)
        }
        // #215 Part A: a frame missed while this thread was backgrounded/blurred
        // (the #215 repro) self-heals on return — the same page-1 refetch the
        // socket re-JOIN runs.
        .resyncOnForeground {
            controller?.refreshAfterReconnect()
        }
    }
}

@MainActor
struct ThreadActionCards<Content: View>: View {
    private let content: () -> Content
    @State private var contentHeight: CGFloat = 1

    init(@ViewBuilder content: @escaping () -> Content) {
        self.content = content
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 0, content: content)
                .onGeometryChange(for: CGFloat.self) { proxy in
                    proxy.size.height
                } action: { height in
                    contentHeight = min(height, 192)
                }
        }
        .frame(height: contentHeight)
        .scrollBounceBehavior(.basedOnSize)
    }
}

/// The chained detail sheets off the thread header (#186 item 3). One
/// `.sheet(item:)` swaps between them in place, so a row can open the next sheet
/// without the dismiss-then-present flicker two separate presentations would cause.
private enum ThreadDetailSheet: Identifiable {
    case conversation
    /// `naming` when it is opened to type a name.
    case contactPanel(naming: Bool)
    case assignee
    case tags
    /// Writing to us about the notice of this kind.
    case report(String)

    var id: String {
        switch self {
        case .conversation: "conversation"
        case .contactPanel: "contact"
        case .assignee: "assignee"
        case .tags: "tags"
        case .report: "report"
        }
    }
}

/// What can cover the texts (D245): what the line under the name stands for, and the
/// list of what happened.
private enum ThreadPanel: Hashable {
    case work, history
}

/// What every bubble of one conversation is drawn with.
private struct BubbleLook {
    let names: [String: String]
    let contactName: String
    let reactions: [String: String]
    let allowFailureActions: Bool
    /// The newest text, when it is ours.
    let arrivalId: String?
    /// The texts that say who else got them.
    let othersIds: Set<String>
    let tasks: [String: WorkTask]
    let theirZone: TimeZone?
}

private struct MessagePhoneSelection: Identifiable {
    let number: String
    var id: String { number }
}

@MainActor
private struct ThreadBody: View {
    let graph: AppGraph
    let companyId: String
    @Bindable var controller: ThreadController
    let composer: ComposerState
    let me: Me
    let highlightMessageId: String?
    let findQuery: String?
    let incomingShare: SharedAttachments?
    let onShareConsumed: @MainActor () -> Void
    let askFor: PaymentPrefill?
    let onBack: @MainActor () -> Void

    /// What is open over the texts, the way back last.
    @State private var panels: [ThreadPanel] = []
    @State private var moneyState = ThreadMoneyState()
    @State private var workState = ThreadWorkState()
    @State private var hasFiles = false
    @State private var newTask: NewTaskContext?
    // D223: an accepted quote leads to its booking and to being paid.
    @State private var bookingTask: BookingTask?
    @State private var isLate = false

    private struct BookingTask: Identifiable {
        let id: String
    }
    @State private var detailSheet: ThreadDetailSheet?
    @State private var confirmOptOut = false
    @State private var confirmRevoke = false
    @State private var raisingCap = false
    @State private var openingPayment = false
    @State private var confirmBlock = false
    @State private var confirmDiscardQueued: PendingSend?
    @State private var deletingMessage: PendingMessageDeletion?
    @State private var editingNote: NoteBeingEdited?
    @State private var noteFileSource: NoteFileSource?
    /// The note the next picked files go on.
    @State private var addingFilesTo: String?
    @State private var confirmDeleteConversation = false
    @State private var showNewPill = false
    /// #302: who else is on this thread, and this viewer's typing window.
    @State private var presenceByTopic: [String: PresenceMap] = [:]
    @State private var presenceNow = Date().timeIntervalSince1970
    @State private var typingUntilMs = 0
    @State private var lastTypingSentMs = 0
    @State private var isAtBottom = true
    @State private var jumpToMessageId: String?
    @State private var findOpen: Bool?
    @State private var findTarget: String?
    /// The message to FLASH (search-result indication); cleared after ~2.2s.
    @State private var flashMessageId: String?
    @State private var visibleNotice: ThreadNotice?
    @State private var noticeDismissTask: Task<Void, Never>?
    @State private var galleryOpen = false
    @State private var placingCall = false
    @State private var messagePhone: MessagePhoneSelection?
    @State private var afterMessagePhoneDismiss: (@MainActor () -> Void)?
    @Environment(\.openURL) private var openURL
    @Environment(FileHolds.self) private var holds: FileHolds?
    @Environment(\.appLocale) private var appLocale
    @Environment(\.workspaceZone) private var workspaceZone
    @Environment(\.accessibilityReduceMotion) private var reducesMotion

    private var canLinkPhones: Bool {
        guard let detail = controller.conversation else { return false }
        return controller.canLinkMessagePhones && !detail.is_spam && detail.spam_suspected_at == nil
    }

    private var canContactPhone: Bool {
        controller.conversation?.viewer_level == "text" &&
            me.memberships.first { $0.company_id == companyId }?.role != MemberRole.readOnly
    }

    var body: some View {
        ZStack(alignment: .bottom) {
            content
            if let notice = visibleNotice {
                ToastView(notice: notice) {
                    visibleNotice = nil
                }
                .padding(.bottom, 90)
            }
        }
        .background(BrandColor.canvas.ignoresSafeArea())
        .sheet(
            item: $messagePhone,
            onDismiss: {
                let action = afterMessagePhoneDismiss
                afterMessagePhoneDismiss = nil
                if canLinkPhones && canContactPhone { action?() }
            }
        ) { selection in
            messagePhoneSheet(selection.number)
        }
        .onChange(of: canLinkPhones) { _, allowed in
            if !allowed { messagePhone = nil }
        }
        .onChange(of: AskToText.shared.answers) {
            workState.textAnswered()
            Task { try? await controller.refreshScheduled() }
        }
        // #690: a note's `#T-142` draws as a chip, resolved once per workspace.
        .environment(
            \.referenceResolver,
            ReferenceResolverStore.shared.resolver(api: graph.api, companyId: companyId)
        )
        .onChange(of: controller.notice?.id) { _, _ in
            guard let notice = controller.notice else { return }
            visibleNotice = notice
            noticeDismissTask?.cancel()
            noticeDismissTask = Task {
                try? await Task.sleep(for: .seconds(notice.seconds))
                if !Task.isCancelled { visibleNotice = nil }
            }
        }
        // Mark read on open and again whenever the newest message id changes.
        .task(id: controller.newestMessageId ?? "") {
            controller.markRead()
        }
        .task(id: controller.conversation == nil ? nil : incomingShare?.id) {
            if let incomingShare, controller.conversation != nil { await stageShare(incomingShare) }
        }
        .toolbar(.hidden, for: .navigationBar)
    }

    private func stageShare(_ share: SharedAttachments) async {
        guard canContactPhone, !controller.conversationDeleted else {
            onShareConsumed()
            return
        }
        let forNote = composer.mode == .note
        let room = forNote ? maxNoteFiles - composer.files.count : maxPhotos - composer.photos.count
        let locale = appLocale
        var files: [StagedFile] = []
        var photos: [StagedPhoto] = []
        var notice: String?
        defer { files.forEach(discardStagedFile) }
        for url in share.files.prefix(max(0, room)) {
            if Task.isCancelled { return }
            if forNote {
                switch await stageNotePickedFile(url, locale: locale) {
                case .ready(let file): files.append(file)
                case .rejected(let reason): notice = reason
                }
            } else {
                switch await Task.detached(operation: { stageMmsMedia(pickedURL: url, locale: locale) }).value {
                case .ready(let photo): photos.append(photo)
                case .rejected(let reason): notice = reason
                }
            }
        }
        if Task.isCancelled { return }
        if share.files.count > room {
            notice = forNote
                ? AppStrings.translate(locale, "thread.attachLimitNote")
                : AppStrings.translate(locale, "thread.attachLimitPhotos", ["max": String(maxPhotos)])
        }
        let filesToAdd = min(files.count, max(0, maxNoteFiles - composer.files.count))
        composer.files.append(contentsOf: files.prefix(filesToAdd))
        files.removeFirst(filesToAdd)
        composer.photos.append(contentsOf: photos.prefix(max(0, maxPhotos - composer.photos.count)))
        if let notice { controller.notifyExternally(notice) }
        share.discard()
        onShareConsumed()
    }

    private func messagePhoneSheet(_ number: String) -> some View {
        NavigationStack {
            List {
                CopyablePhoneNumber(number: number, minimumHeight: 44)
                if canContactPhone {
                    Button(AppStrings.translate(appLocale, "thread.callWithLoonext")) {
                        afterMessagePhoneDismiss = {
                            AppRouter.shared.openCalls = true
                            AppRouter.shared.dialTo = number
                        }
                        messagePhone = nil
                    }
                    Button(AppStrings.translate(appLocale, "thread.textPhoneNumber")) {
                        afterMessagePhoneDismiss = { AppRouter.shared.composeTo = number }
                        messagePhone = nil
                    }
                }
            }
            .navigationTitle(AppStrings.translate(appLocale, "shell.numberLabel"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction(placement: .confirmationAction) {
                    Button(AppStrings.translate(appLocale, "common.close")) { messagePhone = nil }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    @ViewBuilder
    private var content: some View {
        switch controller.load {
        case .loading:
            CenteredLoading()
        case .failed(let message):
            if controller.loadErrorCode == ApiErrorCode.notFound {
                VStack(spacing: 12) {
                    Text(AppStrings.translate(appLocale, "thread.notFound"))
                        .font(.golos(14))
                        .foregroundStyle(.secondary)
                    Button(
                        AppStrings.translate(appLocale, "thread.backToInbox"),
                        action: onBack
                    )
                    .buttonStyle(.secondary)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                LoadError(message: message) { controller.retryInitialLoad() }
            }
        case .ready:
            if controller.conversationDeleted {
                deletedPane
            } else {
                loaded
            }
        }
    }

    /// #691: the thread after "Delete conversation". It sits in the Trash for
    /// 30 days, so the way back is on screen rather than behind a toast that
    /// would leave with this screen.
    private var deletedPane: some View {
        VStack(spacing: 12) {
            Image(systemName: "trash")
                .font(.scaled(28, weight: .regular))
                .foregroundStyle(BrandColor.muted500)
                .accessibilityHidden(true)
            Text(AppStrings.translate(appLocale, "thread.conversationDeleted"))
                .font(.golos(16, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
            Text(AppStrings.translate(appLocale, "thread.conversationDeletedBody"))
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted500)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 32)
            Button(Toast.undoLabel(appLocale)) {
                controller.restoreConversation()
            }
            .buttonStyle(.secondary)
            // #710/#735: the native Trash.
            Button(AppStrings.translate(appLocale, "trash.viewTrash")) {
                AppRouter.shared.openTrash = true
            }
            .buttonStyle(.secondary)
            Button(
                AppStrings.translate(appLocale, "thread.backToInbox"),
                action: onBack
            )
            .buttonStyle(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    /// #691: this viewer may delete records in THIS workspace. Resolved from the
    /// same membership the rest of the screen reads its role from.
    private var canDeleteRecords: Bool {
        let workspaceId = controller.conversation?.company_id
        let role = me.memberships
            .first(where: { $0.company_id == workspaceId })?.role
        return RecordDeletion.canDelete(role: role)
    }

    private func isOwnNote(_ message: Message) -> Bool {
        message.direction == MessageDirection.note && message.sent_by_user_id == me.user_id
    }

    private func deleteMessageAction(for message: Message) -> (@MainActor () -> Void)? {
        // Your own note goes at once, with Undo.
        if isOwnNote(message), canWriteConversations {
            return { controller.deleteMessage(message, offerTrash: canDeleteRecords) }
        }
        guard canDeleteRecords else { return nil }
        return { deletingMessage = PendingMessageDeletion(message: message) }
    }

    /// `conversations.note`: status, assignment, pin, spam and block. Resolved from the
    /// same membership the rest of the screen reads its role from.
    private var canWriteConversations: Bool {
        let workspaceId = controller.conversation?.company_id
        let role = me.memberships
            .first(where: { $0.company_id == workspaceId })?.role
        return RecordViewer(role: role).canWrite
    }

    private func deleteConversationAction() -> (@MainActor () -> Void)? {
        guard canDeleteRecords else { return nil }
        return {
            detailSheet = nil
            confirmDeleteConversation = true
        }
    }

    /// #716: the sheet's Catch me up row, present while the thread offers one
    /// and none has been asked for.
    private func catchUpMenuAction() -> (@MainActor () -> Void)? {
        guard controller.catchUpOffer.isOffered, controller.catchUp.isIdle else { return nil }
        return {
            detailSheet = nil
            controller.catchMeUp()
        }
    }

    // MARK: - What the customer needs

    /// #224: this viewer's role in THIS workspace.
    ///
    /// `first(where:)` spelled out rather than `.first { … }`: Swift has BOTH a `first`
    /// property and a `first(where:)` method, and a closure whose type cannot be inferred
    /// on the spot resolves to the property.
    private func viewerRole(_ detail: ConversationDetail) -> String? {
        me.memberships.first(where: { $0.company_id == detail.company_id })?.role
    }

    private func readMoney(_ detail: ConversationDetail) -> ThreadMoney {
        let canText = canContactPhone && composerBanner(detail) == nil
        let write: @MainActor (String) -> Void = { text in
            panels = []
            writeToThem(text)
        }
        return ThreadMoney(
            moneyState,
            canAct: viewerRole(detail) != MemberRole.readOnly,
            offered: Set(controller.offers.map(\.task_id)),
            locale: appLocale,
            onBook: { bookingTask = BookingTask(id: $0) },
            onWrite: canText ? write : nil,
            // The ask went out as an ordinary text, which the transcript has not seen.
            onSent: { controller.refreshAfterReconnect() }
        )
    }

    private var lateSheet: some View {
        RunLateSheet(
            graph: graph, companyId: companyId, meUserId: me.user_id,
            nameOf: { memberNames(controller.members, locale: appLocale)[$0] },
            today: TaskClock(now: Date(), in: workspaceZone).today, onChanged: controller.workChanged
        )
    }

    private func bookSheet(_ taskId: String) -> some View {
        BookTaskSheet(
            graph: graph, companyId: companyId, me: me, taskId: taskId,
            onOpenTask: { AppRouter.shared.openTaskId = $0 },
            onSaved: controller.workChanged,
            onOffered: controller.offered
        )
    }

    private func readWork(
        _ detail: ConversationDetail, money: ThreadMoney, names: [String: String]
    ) -> ThreadWork {
        ThreadWork(
            workState,
            controller: controller,
            money: money,
            viewer: WorkViewer(
                userId: me.user_id,
                memberNames: names,
                canWrite: canWriteConversations,
                canText: canContactPhone && composerBanner(detail) == nil
            ),
            locale: appLocale,
            zone: workspaceZone,
            onBookTask: { bookingTask = BookingTask(id: $0) },
            onLate: { isLate = true },
            onShowNote: { jump(to: $0) }
        )
    }

    private func open(_ panel: ThreadPanel) {
        guard panels.last != panel else { return }
        UIApplication.shared.sendAction(
            #selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil
        )
        panels.append(panel)
    }

    /// To a message, from what covers them: it gives way to it.
    private func jump(to messageId: String) {
        panels = []
        findTarget = messageId
    }

    private func newQuote() {
        moneyState.form.close()
        moneyState.form.isNew = true
    }

    private func panelBody(
        _ panel: ThreadPanel, detail: ConversationDetail, money: ThreadMoney, work: ThreadWork,
        names: [String: String], contactName: String
    ) -> some View {
        ScrollView {
            Group {
                switch panel {
                case .work:
                    WorkPanel(
                        who: whoLines(detail, contact: controller.contact),
                        tags: detail.tags,
                        memo: memoOf(detail, contact: controller.contact),
                        work: work,
                        money: money,
                        memberNames: names,
                        canWrite: canWriteConversations,
                        hasFiles: hasFiles,
                        onRetryMoney: { moneyState.retry() },
                        actions: panelActions(contactName: contactName)
                    ) {
                        if moneyState.form.isOpen, let quotes = moneyState.quotes {
                            QuoteFormView(
                                model: quotes,
                                form: moneyState.form,
                                currency: moneyCurrency(account: moneyState.payments?.account, country: controller.company?.country),
                                onSent: { controller.refreshAfterReconnect() }
                            )
                        }
                    }
                case .history:
                    ThreadHistory(
                        controller: controller,
                        memberNames: names,
                        contactName: contactName,
                        tasks: work.tasks,
                        onOpenTask: { AppRouter.shared.openTaskId = $0 },
                        onOpenMessage: { jump(to: $0) }
                    )
                }
            }
            .padding(.bottom, 24)
        }
        .scrollDismissesKeyboard(.interactively)
        .modifier(ShowsMoneyForm(openedFor: panel == .work ? moneyState.form.openedFor : nil))
        .background(BrandColor.paper)
    }

    private func panelActions(contactName: String) -> WorkPanelActions {
        WorkPanelActions(
            onRetryTasks: { controller.retryTasks() },
            onTaskDone: { controller.toggleTaskDone($0) },
            onNewTask: {
                newTask = NewTaskContext(
                    conversationId: controller.conversationId, contactName: contactName
                )
            },
            onOpenTask: { AppRouter.shared.openTaskId = $0 },
            onOpenGallery: { galleryOpen = true },
            onOpenHistory: { open(.history) },
            onOpenDetails: { detailSheet = .contactPanel(naming: false) }
        )
    }

    // MARK: - The conversation

    @ViewBuilder
    private var loaded: some View {
        if let detail = controller.conversation {
            let names = memberNames(controller.members, locale: appLocale)
            let contactName = detail.contact.name ?? formatPhone(detail.contact.phone_e164)
            let money = readMoney(detail)
            let work = readWork(detail, money: money, names: names)
            let shown = withPresence(
                screen(detail, money: money, work: work, names: names, contactName: contactName)
            )
            let sheeted = withSheets(shown, detail: detail, contactName: contactName)
            withMoney(withDialogs(sheeted, contactName: contactName), detail: detail)
                .onChange(of: detail.viewer_level, initial: true) { _, level in
                    moneyState.canSee = level == "text"
                }
                .onChange(of: moneyState.form.isOpen) { _, isOpen in
                    if isOpen { open(.work) }
                }
                .onChange(of: moneyState.canAsk, initial: true) { _, canAsk in
                    if canAsk, let askFor { moneyState.askOnce(for: askFor) }
                }
                .task { await workState.keepTime() }
                .task(id: TripToRead(work, controller)) {
                    await workState.readTrip(TripToRead(work, controller), companyId: companyId, api: graph.api)
                }
                .task(id: controller.newestMessageId) {
                    guard !hasFiles else { return }
                    let page = try? await controller.repo.gallery(
                        companyId: detail.company_id, scope: .conversation(detail.id), limit: 1
                    )
                    hasFiles = page?.data.isEmpty == false
                }
        }
    }

    private func screen(
        _ detail: ConversationDetail, money: ThreadMoney, work: ThreadWork,
        names: [String: String], contactName: String
    ) -> some View {
        var call: (@MainActor () -> Void)?
        if detail.viewer_level == "text", canWriteConversations, controller.threadOptedOut != true {
            call = { startCall(detail: detail, contactName: contactName) }
        }
        return VStack(spacing: 0) {
            ThreadHeader(
                controller: controller,
                detail: detail,
                contactName: contactName,
                meUserId: me.user_id,
                isCalling: placingCall,
                onBack: { if panels.isEmpty { onBack() } else { panels.removeLast() } },
                isNameOpened: panels.last == .work,
                onOpenCustomer: { if panels.last == .work { panels.removeLast() } else { open(.work) } },
                onAddName: { detailSheet = .contactPanel(naming: true) },
                onCall: call,
                onOpenMenu: { detailSheet = .conversation }
            )
            if panels.isEmpty, let lead = work.lead {
                WorkBar(lead: lead) { open(.work) }
            }
            ZStack {
                // What a panel covers stays as it was: the place in the
                // talk and a half-typed text.
                talk(detail, work: work, names: names, contactName: contactName)
                    .accessibilityHidden(!panels.isEmpty)
                ForEach(panels, id: \.self) { panel in
                    panelBody(
                        panel, detail: detail, money: money, work: work,
                        names: names, contactName: contactName
                    )
                    .accessibilityHidden(panel != panels.last)
                }
            }
        }
        .animation(reducesMotion ? nil : .snappy, value: work.lead?.id)
    }

    private func withMoney(_ screen: some View, detail: ConversationDetail) -> some View {
        screen
            .modifier(
                ThreadPaymentsHost(
                    api: graph.api,
                    contacts: ContactMutations(
                        api: graph.api, multipart: MultipartClient(api: graph.api, sessionStore: graph.sessionStore)
                    ),
                    companyId: detail.company_id,
                    conversationId: detail.id,
                    role: viewerRole(detail),
                    money: moneyState,
                    messageLocale: MessageLocale.resolve(
                        contact: detail.contact.locale,
                        company: controller.company?.locale
                    ),
                    businessName: controller.company?.name,
                    country: controller.company?.country,
                    // #607: the controller is the thread's only realtime listener, so a
                    // `payment.updated` naming this conversation is handed on as a tick.
                    paymentChangedTick: controller.paymentChangedTick + controller.deliveryTick,
                    onSent: { controller.refreshAfterReconnect() }
                )
            )
            .modifier(
                ThreadQuotesHost(
                    api: graph.api,
                    companyId: detail.company_id,
                    conversationId: detail.id,
                    // A booked task ends the offer to book it.
                    quoteChangedTick: controller.quoteChangedTick + controller.taskChangedTick
                        + controller.deliveryTick,
                    onNotice: { controller.notifyExternally($0) },
                    money: moneyState
                )
            )
    }

    /// Everything that was said, what is about to be, and the box to answer in.
    private func talk(
        _ detail: ConversationDetail, work: ThreadWork, names: [String: String], contactName: String
    ) -> some View {
        VStack(spacing: 0) {
            if findOpen ?? (findQuery?.isBlank == false) {
                ThreadFindBar(
                    initialQuery: findQuery ?? "",
                    initialMessage: highlightMessageId,
                    find: { query in
                        try await MessagingRepository(api: graph.api)
                            .findMessages(companyId: companyId, conversationId: detail.id, query: query)
                    },
                    onJump: { findTarget = $0 },
                    onClose: {
                        findOpen = false
                        findTarget = nil
                    }
                )
            }

            // #250: the classifier's only visible effect. It suppressed a push and nothing
            // else, so without this the thread simply went quiet for a reason nobody could see.
            if detail.spam_suspected_at != nil {
                SpamSuspectedBanner(
                    reasons: (detail.spam_signals ?? []).map(\.why),
                    // Clearing it PATCHes the thread, which read_only cannot do. The
                    // reasons stay readable either way.
                    canAct: viewerRole(detail) != MemberRole.readOnly,
                    onNotSpam: { controller.clearSpamSuspicion() }
                )
            }

            if !controller.pinnedMessages.isEmpty {
                PinnedStack(
                    conversationId: controller.conversationId,
                    pinned: pinsNewestFirst(controller.pinnedMessages)
                ) { jump(to: $0) }
                    .id(controller.conversationId)
            }

            // #247: the catch-up, LAST in the banner stack and immediately above the
            // stream it summarises. Every banner above it is a fact about the
            // conversation, and those outrank one machine's reading of it.
            ThreadSummaryCard(
                offer: controller.catchUpOffer,
                state: controller.catchUp,
                onAsk: { controller.askForCatchUp() },
                onOpenMessage: { messageId in
                    // A cited line that scrolled to nothing would break the one promise
                    // this card makes, so it loads the message first like every jump.
                    controller.reportCatchUpOpened()
                    jump(to: messageId)
                },
                onHide: { controller.hideCatchUp() }
            )

            timelinePane(
                detail: detail,
                tasks: work.tasks,
                names: names,
                contactName: contactName,
                allowFailureActions: canContactPhone && controller.threadOptedOut != true
            )

            presenceStrip(detail: detail)
            ThreadActionCards {
                // #244: right above the message box, because this is the only thing on the
                // screen with a clock running on it — somebody is waiting for a callback,
                // and if nobody claims it the alert widens to the whole crew.
                AlertBanner(alert: detail.open_alert, viewerId: me.user_id) { id in
                    controller.acknowledgeAlert(id)
                }
            }

            // #716: Lou's catch-up offer, one line beside the input. Answering it (pressing it
            // or putting it away) hides it until somebody else sends something newer; the
            // conversation menu keeps Catch me up.
            if catchUpHintShown(
                offered: controller.catchUpOffer.isOffered,
                recapOpen: !controller.catchUp.isIdle,
                newestFromOthersId: controller.newestFromOthersId,
                answeredId: controller.catchUpAnsweredId
            ) {
                CatchUpHint(
                    onRecap: { controller.catchMeUp() },
                    onNotNow: { controller.answerCatchUp() }
                )
            }
            composerPane(detail: detail)
        }
        .background(BrandColor.talk)
        .task(id: findTarget) {
            guard let target = findTarget else { return }
            let isLoaded = await controller.ensureMessageLoaded(target)
            guard !Task.isCancelled else { return }
            if isLoaded { show(target) }
            findTarget = nil
        }
    }

    private func withPresence(_ screen: some View) -> some View {
        screen
        // #302: presence for as long as this thread is on screen.
        .task(id: controller.conversationId) {
            guard let detail = controller.conversation else { return }
            let numberId = detail.phone_number_id
            await graph.realtime.joinPresence(numberId: numberId)
            announcePresence(typing: false)
            defer {
                // Leaving stops the announcement immediately rather than waiting
                // out the TTL — "promptly" is the acceptance criterion, and 45
                // seconds of a ghost is not prompt.
                Task { await graph.realtime.leavePresence(numberId: numberId) }
            }
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(PresenceTiming.heartbeatMs))
                if Task.isCancelled { break }
                let nowMs = Int(Date().timeIntervalSince1970 * 1000)
                announcePresence(typing: nowMs < typingUntilMs)
            }
        }
        // A faster tick purely for staleness: a viewer who simply stops speaking
        // must leave the screen, and on a quiet thread nothing else would
        // trigger that. Cheap, and it fetches nothing.
        .task(id: controller.conversationId) {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(5))
                presenceNow = Date().timeIntervalSince1970
            }
        }
        .task(id: controller.conversationId) {
            for await snapshot in await graph.realtime.presence() {
                presenceByTopic = snapshot
                presenceNow = Date().timeIntervalSince1970
            }
        }
    }

    private func withSheets(
        _ screen: some View, detail: ConversationDetail, contactName: String
    ) -> some View {
        screen
            .sheet(item: $detailSheet) { which in
                switch which {
                case .conversation:
                    ConversationSheet(
                        controller: controller,
                        detail: detail,
                        onFind: {
                            detailSheet = nil
                            panels = []
                            findOpen = true
                        },
                        onAssign: { detailSheet = .assignee },
                        onMarkUnread: {
                            // Leaving a thread unread means leaving it: opening it again reads it.
                            detailSheet = nil
                            controller.markUnread()
                            onBack()
                        },
                        onCatchUp: catchUpMenuAction(),
                        onOptOut: { detailSheet = nil; confirmOptOut = true },
                        onRevokeOptOut: { detailSheet = nil; confirmRevoke = true },
                        onBlock: { detailSheet = nil; confirmBlock = true },
                        onDismiss: { detailSheet = nil },
                        onDeleteConversation: deleteConversationAction(),
                        canWrite: canWriteConversations
                    )
                case .contactPanel(let naming):
                    contactPanel(detail, naming: naming)
                case .assignee:
                    AssigneePickerSheet(
                        members: controller.members,
                        meUserId: me.user_id,
                        selectedUserId: detail.assigned_user_id
                    ) { userId in
                        detailSheet = nil
                        if userId != detail.assigned_user_id {
                            controller.setAssignee(userId)
                        }
                    }
                case .report(let kind):
                    SupportMessageSheet(
                        repo: SettingsRepository(api: graph.api, sessionStore: graph.sessionStore),
                        companyId: companyId,
                        title: AppStrings.translate(appLocale, "thread.reportThis"),
                        about: kind,
                        showMessage: { AppRouter.shared.say($0) }
                    )
                case .tags:
                    TagManageSheet(
                        repo: controller.repo,
                        companyId: detail.company_id,
                        attached: detail.tags,
                        mayCreate: controller.company?.tags_locked != true
                            || MemberRole.has(viewerRole(detail), Capability.settingsManage),
                        onAttach: { controller.attachTag($0) },
                        onDetach: { controller.detachTag($0) }
                    )
                }
            }
            .sheet(item: $bookingTask) { bookSheet($0.id) }
            .sheet(isPresented: $isLate) { lateSheet }
            .fullScreenCover(isPresented: $galleryOpen) {
                AttachmentsGalleryView(
                    repo: controller.repo,
                    companyId: detail.company_id,
                    galleryScope: .conversation(controller.conversationId),
                    contactName: contactName,
                    onBack: { galleryOpen = false }
                )
            }
    }

    private func contactPanel(_ detail: ConversationDetail, naming: Bool) -> some View {
        ContactPanelSheet(
            controller: controller,
            members: controller.members,
            onOpenConversation: { conversationId in
                detailSheet = nil
                // The shell pushes the thread ABOVE the current one.
                AppRouter.shared.openConversationId = conversationId
            },
            onOpenContact: { contactId in
                // #465: the panel holds a copy of the contact's fields; the
                // contact SCREEN holds its history, its calls and every
                // conversation.
                detailSheet = nil
                AppRouter.shared.openContactId = contactId
            },
            onManageTags: { detailSheet = .tags },
            canAddLeadSource: canAddLeadSource(role: viewerRole(detail)),
            namesFirst: naming
        )
    }

    private func withDialogs(_ screen: some View, contactName: String) -> some View {
        screen
            .confirmDialog(
                AppStrings.translate(appLocale, "thread.optOutTitle"),
                isPresented: $confirmOptOut,
                message: AppStrings.translate(appLocale, "thread.optOutBody"),
                confirmLabel: AppStrings.translate(appLocale, "thread.optOut"),
                tone: .standard
            ) {
                controller.setThreadOptOut(enabled: true)
            }
            .confirmDialog(
                AppStrings.translate(appLocale, "thread.blockTitle"),
                isPresented: $confirmBlock,
                message: AppStrings.translate(appLocale, "thread.blockBody"),
                confirmLabel: AppStrings.translate(appLocale, "thread.blockConfirm")
            ) {
                controller.blockNumber()
            }
            .confirmDialog(
                AppStrings.translate(appLocale, "thread.revokeTitle"),
                isPresented: $confirmRevoke,
                message: AppStrings.translate(appLocale, "thread.revokeBody"),
                confirmLabel: AppStrings.translate(appLocale, "thread.removeOptOut"),
                tone: .standard
            ) {
                controller.setThreadOptOut(enabled: false)
            }
            // #234: deleting a queued message throws away words the person
            // wrote and that nothing else holds — the draft is long gone by
            // then. Confirming is the one place in this screen where a step is
            // worth the friction.
            // *Applying: Ethical Friction — a deliberate pause before the
            // irreversible.*
            .confirmDialog(
                AppStrings.translate(appLocale, "thread.deleteQueuedTitle"),
                item: $confirmDiscardQueued,
                // Quoting it back is the point: a queued row shows a couple of
                // lines, and the person is about to lose whichever ones they
                // cannot see.
                message: { pending in
                    AppStrings.translate(appLocale, "thread.deleteQueuedBody")
                        + "\n\n"
                        + AppStrings.translate(appLocale, "trash.quoted", ["text": pending.body])
                },
                confirmLabel: AppStrings.translate(appLocale, "common.delete"),
                cancelLabel: AppStrings.translate(appLocale, "thread.keepIt")
            ) { pending in
                controller.discardQueued(pending.localId)
            }
            .modifier(
                ThreadDeleteAlertsModifier(
                    controller: controller,
                    contactName: contactName,
                    message: $deletingMessage,
                    conversation: $confirmDeleteConversation
                )
            )
            .editNoteSheet($editingNote, controller: controller)
            .noteFilePicker(
                $noteFileSource,
                room: maxNoteFiles - filesOnNote(addingFilesTo),
                // The note the files were picked for: a video can take a while, and another note may be open by then.
                onPicked: { [noteId = addingFilesTo] files in addPickedFiles(files, to: noteId) },
                onPreparingVideo: {
                    if $0 != nil { controller.notifyExternally(AppStrings.translate(appLocale, "thread.videoPreparing")) }
                },
                onProblem: { controller.notifyExternally($0) }
            )
            .newTaskSheet($newTask, graph: graph, companyId: companyId) { made in
                if let message = newTask?.message {
                    controller.becameTask(message, made)
                } else {
                    controller.retryTasks()
                }
            }
    }

    // MARK: - Timeline

    private func timelinePane(
        detail: ConversationDetail,
        tasks: [WorkTask],
        names: [String: String],
        contactName: String,
        allowFailureActions: Bool
    ) -> some View {
        let (messages, reactions) = foldTapbacks(controller.messages)
        let timeline = buildTimeline(
            messages: messages,
            events: controller.events,
            pending: controller.pendingSends,
            allMessagesLoaded: controller.allMessagesLoaded,
            calendar: .current,
            now: Date(),
            locale: appLocale,
            awayFromNewest: controller.awayFromNewest
        )
        // Only the last text says whether it arrived, and only when it is ours.
        let newest = messages.first { $0.direction != MessageDirection.note }
        let look = BubbleLook(
            names: names,
            contactName: contactName,
            reactions: reactions,
            allowFailureActions: allowFailureActions,
            arrivalId: newest?.direction == MessageDirection.outbound ? newest?.id : nil,
            othersIds: lastToSameOthers(messages),
            tasks: Dictionary(tasks.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first }),
            theirZone: theirZone(detail)
        )
        // They come after the newest text, so a window that stops short of it has none. One that is
        // being asked about waits here once that is over.
        let asked = Set(AskToText.shared.question?.offers.map(\.id) ?? [])
        let waiting = controller.awayFromNewest ? [] : controller.scheduled.filter { !asked.contains($0.id) }
        return ZStack(alignment: .bottom) {
            if timeline.isEmpty, waiting.isEmpty {
                Text(AppStrings.translate(appLocale, "thread.noMessages"))
                    .font(.golos(16))
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollViewReader { proxy in
                    ScrollView {
                        LazyVStack(spacing: 0) {
                            // #233: what is about to be said, at the end of what was.
                            ScheduledStrip(
                                rows: waiting,
                                clock: detail.destination_clock,
                                onUpdate: controller.updateScheduled,
                                onSend: controller.sendOffered,
                                onCancel: controller.cancelScheduled
                            )
                            .scaleEffect(x: 1, y: -1)
                            ForEach(Array(timeline.enumerated()), id: \.element.key) { index, item in
                                let flashed = isFlashed(item)
                                itemView(item, look)
                                    // Search-result flash on the matched message
                                    // (#186 item 2) — a brief lime wash.
                                    .background(
                                        flashed
                                            ? BrandColor.lime.opacity(0.22)
                                            : Color.clear,
                                        in: RoundedRectangle(cornerRadius: 16, style: .continuous)
                                    )
                                    .animation(.easeInOut(duration: 0.3), value: flashed)
                                    .scaleEffect(x: 1, y: -1)
                                    .id(item.key)
                                    .onAppear { handleItemAppear(index: index, total: timeline.count) }
                                    .onDisappear { handleItemDisappear(index: index) }
                            }
                            if controller.loadingOlder {
                                ProgressView()
                                    .padding(12)
                                    .scaleEffect(x: 1, y: -1)
                            }
                        }
                    }
                    .scaleEffect(x: 1, y: -1)
                    .scrollDismissesKeyboard(.interactively)
                    // A new row (teammate message, note, task line): stick to
                    // bottom when already there, otherwise surface the pill
                    // instead of silently growing the list below the fold
                    // (#186 item 4; the Android newestMessageId twin). The pill
                    // is a "someone else added something" cue — your OWN send
                    // (its newest row is self-authored) never pills, or every
                    // reply-while-scrolled-up would nag you about your own text.
                    .onChange(of: controller.newestMessageId ?? "") { _, _ in
                        // Paging down an anchored window changes the first row too.
                        if controller.awayFromNewest { return }
                        if isAtBottom {
                            if let first = timeline.first {
                                proxy.scrollTo(first.key, anchor: .bottom)
                            }
                        } else if controller.messages.first?.sent_by_user_id != me.user_id {
                            showNewPill = true
                        }
                    }
                    .onChange(of: controller.pendingSends.count) { _, count in
                        // Your own send always wants the bottom, so leave an
                        // anchored window first.
                        if count > 0, controller.awayFromNewest {
                            Task { await controller.jumpToLatest() }
                            return
                        }
                        if count > 0 || isAtBottom, let first = timeline.first {
                            proxy.scrollTo(first.key, anchor: .bottom)
                        }
                    }
                    // What you put off comes into view the same way: no notice repeats it.
                    .onChange(of: controller.justScheduled?.id) { _, id in
                        guard id != nil, let row = controller.justScheduled else { return }
                        AccessibilityNotification.Announcement(scheduledWords(row, locale: appLocale)).post()
                        Task {
                            await controller.jumpToLatest()
                            if let first = timeline.first {
                                withAnimation { proxy.scrollTo(first.key, anchor: .bottom) }
                            }
                        }
                    }
                    // "New message ↓" pill when an inbound lands while scrolled up.
                    .onChange(of: controller.newInboundTick) { _, tick in
                        guard tick > 0, !controller.awayFromNewest else { return }
                        if isAtBottom {
                            if let first = timeline.first {
                                withAnimation { proxy.scrollTo(first.key, anchor: .bottom) }
                            }
                        } else {
                            showNewPill = true
                        }
                    }
                    // Pinned-banner / search-highlight jump: scroll once loaded.
                    .onChange(of: jumpToMessageId) { _, target in
                        guard let target else { return }
                        withAnimation { proxy.scrollTo("m:\(target)", anchor: .center) }
                        jumpToMessageId = nil
                    }
                    // Search-result highlight (#186 item 2): load the matched
                    // message if it's beyond the first page, then jump + flash.
                    .task(id: highlightMessageId) {
                        guard let target = highlightMessageId, flashMessageId != target
                        else { return }
                        if await controller.ensureMessageLoaded(target) { show(target) }
                    }
                    // Clear the flash after it has played (~2.2s, Android parity).
                    .task(id: flashMessageId) {
                        guard flashMessageId != nil else { return }
                        try? await Task.sleep(for: .milliseconds(2200))
                        if !Task.isCancelled { flashMessageId = nil }
                    }
                    .overlay(alignment: .bottom) {
                        if showNewPill || controller.awayFromNewest {
                            Button {
                                showNewPill = false
                                Task {
                                    await controller.jumpToLatest()
                                    if let first = timeline.first {
                                        withAnimation { proxy.scrollTo(first.key, anchor: .bottom) }
                                    }
                                }
                            } label: {
                                HStack(spacing: 4) {
                                    Text(
                                        AppStrings.translate(
                                            appLocale,
                                            controller.awayFromNewest
                                                ? "thread.jumpToLatest"
                                                : "thread.newMessagePill"
                                        )
                                    )
                                    .font(.golos(12, weight: .semibold))
                                    Image(systemName: "chevron.down")
                                        .font(.scaled(IconSize.small, weight: .semibold))
                                }
                                .foregroundStyle(BrandColor.canvas)
                                .padding(.horizontal, 14)
                                .padding(.vertical, 8)
                                .background(Capsule().fill(BrandColor.ink))
                            }
                            .padding(.bottom, 12)
                        }
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func handleItemAppear(index: Int, total: Int) {
        if index == 0 {
            isAtBottom = true
            showNewPill = false
        }
        // #718: an anchored window also pages the other way. The first index
        // is the newest row, so nearing it means nearing the end of what is
        // loaded.
        if index <= 4, controller.awayFromNewest {
            controller.loadNewerMessages()
        }
        // Flipped list: high indexes are the oldest items at the visual top.
        if total > 0, index >= total - 5 {
            controller.loadOlderMessages()
        }
    }

    private func handleItemDisappear(index: Int) {
        if index == 0 { isAtBottom = false }
    }

    /// True when this timeline item is the search-highlight target currently
    /// flashing (#186 item 2).
    /// Goes to a text and marks it for a moment. One that was sent again isn't drawn, so
    /// what points at it lands on the one that is.
    private func show(_ messageId: String) {
        let drawn = resentTexts(controller.messages)[messageId] ?? messageId
        jumpToMessageId = drawn
        flashMessageId = drawn
    }

    private func isFlashed(_ item: TimelineItem) -> Bool {
        guard let flashMessageId, case .message(let message, _, _) = item else { return false }
        return message.id == flashMessageId
    }

    /// Their own clock, when we know it better than by guessing it is ours.
    private func theirZone(_ detail: ConversationDetail) -> TimeZone? {
        guard let clock = detail.destination_clock, clock.rung != "company" else { return nil }
        return TimeZone(identifier: clock.timezone)
    }

    private func author(of message: Message, _ look: BubbleLook) -> String {
        if message.direction == MessageDirection.inbound { return look.contactName }
        // #725: an automated text names its automation, never the owner it was sent in the name of.
        return messageSenderLabel(message, names: look.names, locale: appLocale)
            ?? AppStrings.translate(appLocale, "thread.teammate")
    }

    @ViewBuilder
    private func itemView(_ item: TimelineItem, _ look: BubbleLook) -> some View {
        switch item {
        case .message(let message, let opensRun, let isNamed):
            messageBubble(message, opensRun: opensRun, isNamed: isNamed, look)
        case .pending(let pending):
            PendingBubble(
                pending: pending,
                onSendNow: { controller.retryQueued(pending.localId) },
                onDelete: { confirmDiscardQueued = pending },
                onDeleteNote: { controller.discardQueued(pending.localId) }
            )
        case .event(let event, let time):
            CallLine(
                graph: graph,
                companyId: companyId,
                event: event,
                time: time,
                memberNames: look.names,
                contactName: look.contactName,
                canWrite: canWriteConversations
            )
        case .timeHeading(let label, _):
            TimeHeadingLine(label: label)
        }
    }

    private func messageBubble(
        _ message: Message, opensRun: Bool, isNamed: Bool, _ look: BubbleLook
    ) -> MessageBubble {
        var onSelectPhone: (@MainActor (String) -> Void)?
        if canLinkPhones {
            onSelectPhone = { messagePhone = MessagePhoneSelection(number: $0) }
        }
        let isMine = !message.automated && message.sent_by_user_id == me.user_id
        return MessageBubble(
            message: message,
            authorName: isNamed ? sentAutomaticallyLabel(nil, appLocale) : author(of: message, look),
            // #101: the first question about a text of ours is who already answered,
            // asked once for each run.
            namesSender: opensRun && message.direction == MessageDirection.outbound && !isMine,
            ownNote: !controller.members.hasTeammates && message.sent_by_user_id == me.user_id,
            showsArrival: message.id == look.arrivalId,
            showsOthers: look.othersIds.contains(message.id),
            canReply: look.allowFailureActions,
            task: taskLink(of: message).flatMap { look.tasks[$0.id] },
            theirZone: look.theirZone,
            onOpenFile: { openFile($0) },
            mintAttachmentUrl: {
                try await controller.mintAttachmentUrl($0, variant: $1)
            },
            actions: messageActions(
                for: message,
                contactName: look.contactName,
                allowFailureActions: look.allowFailureActions
            ),
            onSelectPhone: onSelectPhone,
            reaction: look.reactions[message.id],
            isGettingFiles: controller.notesGettingFiles.contains(message.id)
        )
    }

    private func filesOnNote(_ noteId: String?) -> Int {
        controller.messages.first { $0.id == noteId }?.attachments.count ?? 0
    }

    private func addPickedFiles(_ files: [StagedFile], to noteId: String?) {
        guard let noteId else { return }
        controller.addFiles(files, toNote: noteId)
    }

    private func addFiles(to note: Message, from source: NoteFileSource) {
        guard note.attachments.count < maxNoteFiles else {
            controller.notifyExternally(AppStrings.translate(appLocale, "thread.attachLimitNote"))
            return
        }
        addingFilesTo = note.id
        noteFileSource = source
    }

    private func messageActions(
        for message: Message,
        contactName: String,
        allowFailureActions: Bool
    ) -> MessageBubbleActions {
        var actions = MessageBubbleActions(
            onToggleDone: { controller.toggleDone(message) },
            onTogglePin: { controller.togglePin(message) },
            onRetry: { controller.retrySend(message.id) },
            onMakeTask: { newTask = NewTaskContext.text(message, from: contactName, locale: appLocale) },
            onCopied: { controller.markCopied() },
            onOpenTask: { AppRouter.shared.openTaskId = $0 },
            onDelete: deleteMessageAction(for: message)
        )
        if canWriteConversations {
            if isOwnNote(message) {
                actions.onEdit = { editingNote = NoteBeingEdited(note: message) }
            }
            actions.onAddFiles = { addFiles(to: message, from: $0) }
            actions.onDeleteFile = { file in Task { await controller.deleteFile(file.id) } }
            let role = me.memberships.first { $0.company_id == companyId }?.role
            let meUserId = me.user_id
            actions.canDeleteFile = {
                RecordDeletion.canDeleteFile(
                    role: role, meUserId: meUserId, uploadedBy: $0.uploaded_by_user_id
                )
            }
        }
        if allowFailureActions {
            actions.onSendAgain = { writeToThem(message.body) }
            actions.onCall = {
                guard let detail = controller.conversation else { return }
                startCall(detail: detail, contactName: contactName)
            }
        }
        return actions
    }

    /// Words for the customer, in the box to read before they go.
    private func writeToThem(_ body: String) {
        guard composer.text.isBlank, composer.photos.isEmpty, composer.files.isEmpty else {
            controller.notifyExternally(AppStrings.translate(appLocale, "thread.finishCurrentDraft"))
            return
        }
        composer.mode = .text
        composer.onTextChange(body)
    }

    private func openFile(_ attachment: AttachmentSummary, requested: Bool = false) {
        // #289: the thread above already rendered from a 200 KB preview; this
        // is the 25 MB one, and it waits for Wi-Fi when somebody asked it to.
        // The notice carries the action, so the escape is per-photo rather than
        // per-session — the point of the setting is that data is spent
        // deliberately.
        guard MeteredMedia.mayFetch(
            variant: "original",
            connection: ConnectionWatch.shared.connection,
            wifiOnlyOriginals: graph.prefs.wifiOnlyOriginals,
            requested: requested
        ) else {
            controller.notifyExternally(
                AppStrings.translate(appLocale, MeteredMedia.meteredHint),
                actionLabel: AppStrings.translate(appLocale, "thread.loadAnyway"),
                action: { openFile(attachment, requested: true) }
            )
            return
        }
        Task {
            do {
                // #240: handing the file to another app means handing over the
                // FILE, not a picture of it.
                let minted = try await controller.mintAttachmentUrl(
                    attachment.id,
                    variant: "original"
                )
                if let url = URL(string: minted) {
                    openURL(url)
                }
            } catch where error.isFileOnHold {
                holds?.setAndExplain(attachment)
            } catch {
                controller.notifyExternally(error.userMessage)
            }
        }
    }

    // MARK: - Calling

    private func startCall(detail: ConversationDetail, contactName: String) {
        guard !placingCall, controller.threadOptedOut != true else { return }
        let manager = CallsManager.get(graph: graph)
        Task {
            if !manager.hasMicPermission {
                guard await manager.requestMicPermission() else {
                    controller.notifyExternally(
                        AppStrings.translate(
                            appLocale, "thread.micNeededForCalls"
                        )
                    )
                    return
                }
            }
            placingCall = true
            // Idempotent registration — the thread may be the first calls
            // surface this process touches.
            manager.start(companyId: detail.company_id, callerIdName: me.display_name)
            do {
                try await manager.placeCall(
                    displayName: contactName,
                    conversationId: controller.conversationId
                )
            } catch {
                controller.notifyExternally(error.userMessage)
            }
            placingCall = false
        }
    }

    // MARK: - Composer

    /// Deliberately NOT a @ViewBuilder: this returns a single view, so the
    /// result-builder transform buys nothing and spends type-checker budget
    /// this function has none of to spare.
    /// #302 — who else is on this thread.
    ///
    /// Advisory and quiet, at the composer rather than the header: the header is
    /// read once when the thread opens and forgotten, and the decision this
    /// exists to change — "I'll answer this" — is made with a thumb already on
    /// the keyboard. Nothing here is tappable and nothing is locked; a person
    /// who sees a colleague's name simply stops, which is the whole mechanism.
    @ViewBuilder
    private func presenceStrip(detail: ConversationDetail) -> some View {
        let topic = RealtimeClient.presenceTopic(detail.company_id, detail.phone_number_id)
        let viewers = viewersOf(
            entries: teammateEntries(
                presenceEntries(presenceByTopic[topic] ?? [:]), members: controller.members
            ),
            conversationId: detail.id,
            selfUserId: me.user_id,
            now: Int(presenceNow * 1000),
            // The topic's presence in the map IS the health signal, and it is
            // more precise than the socket state: the key exists only once the
            // server has sent a `presence_state` for it, and the client removes
            // it on close or error. An empty ROOM is `[:]` — present and empty,
            // so healthy with nobody here. A dead channel is absent entirely, so
            // "we do not know", which must look like silence rather than like
            // "nobody is here".
            healthy: presenceByTopic[topic] != nil,
            locale: appLocale
        )
        if let line = presenceLabel(viewers, locale: appLocale) {
            HStack(spacing: 6) {
                Circle()
                    .fill(viewers.contains(where: { $0.typing }) ? BrandColor.accentMark : BrandColor.muted500)
                    .frame(width: 6, height: 6)
                Text(line)
                    .font(.golos(11.5))
                    .foregroundStyle(BrandColor.muted700)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 2)
            .accessibilityElement(children: .combine)
        }
    }

    /// Announce this viewer on the thread's presence topic.
    private func announcePresence(typing: Bool) {
        guard let detail = controller.conversation else { return }
        let entry: JSONValue = .object([
            "user_id": .string(me.user_id),
            "display_name": .string(me.display_name),
            "conversation_id": .string(detail.id),
            "typing": .bool(typing),
            "at": .number(Date().timeIntervalSince1970 * 1000),
        ])
        Task {
            await graph.realtime.trackPresence(
                numberId: detail.phone_number_id,
                entry: entry
            )
        }
    }

    private func bannerActions(
        _ banner: ComposerBanner,
        fix: BannerFix?,
        detail: ConversationDetail
    ) -> [BannerAction] {
        var actions: [BannerAction] = []
        if let fix {
            actions.append(BannerAction(labelKey: fix.labelKey, isEnabled: !openingPayment) {
                run(fix, companyId: detail.company_id)
            })
        }
        if banner == .optOutHint, let hintAt = detail.opt_out_hint_at {
            actions.append(BannerAction(labelKey: "thread.optOutHintConfirm") {
                controller.resolveOptOutHint(hintAt, optedOut: true)
            })
            actions.append(BannerAction(labelKey: "thread.optOutHintDismiss") {
                controller.resolveOptOutHint(hintAt, optedOut: false)
            })
        }
        // #106: calling is outreach like texting, so a notes-only member gets
        // no control the API would refuse.
        if offersCallInstead(banner), detail.viewer_level == "text" {
            let name = detail.contact.name ?? formatPhone(detail.contact.phone_e164)
            actions.append(BannerAction(labelKey: "thread.callThemInstead") {
                startCall(detail: detail, contactName: name)
            })
        }
        return actions
    }

    private var settings: SettingsRepository {
        SettingsRepository(api: graph.api, sessionStore: graph.sessionStore)
    }

    private func run(_ fix: BannerFix, companyId: String) {
        switch fix {
        case .openBilling: AppRouter.shared.openSettingsSection = .billing
        case .addUsTexting: AppRouter.shared.openSettingsSection = .numbers
        case .raiseCap: raisingCap = true
        case .updatePayment:
            openingPayment = true
            Task {
                do {
                    let hosted = try await settings.billingPortal(companyId)
                    openExternal(hosted.url)
                } catch {
                    controller.notifyExternally(error.userMessage)
                }
                openingPayment = false
            }
        }
    }

    /// A higher cap lets this month's bill grow, so it asks first.
    private var capChange: CapChange {
        let current = controller.company?.overageCapMultiplier
        return describeCapChange(
            current: current,
            next: nextCap(current) ?? current,
            includedSegments: controller.usage?.included_segments ?? 0,
            locale: appLocale
        )
    }

    private func raiseCap() {
        guard let company = controller.company,
              let next = nextCap(company.overageCapMultiplier) else { return }
        Task {
            do {
                _ = try await settings.updateCompany(
                    company.id,
                    patch: .object(["overage_cap_multiplier": .number(next)])
                )
                controller.refreshGates()
            } catch {
                controller.notifyExternally(error.userMessage)
            }
        }
    }

    private func composerBanner(_ detail: ConversationDetail) -> ComposerBanner? {
        selectComposerBanner(
            contactOptedOut: controller.threadOptedOut == true,
            contactOptOutSource: controller.threadOptOutSource,
            subscriptionStatus: controller.company?.subscription_status
                ?? SubscriptionStatus.active,
            destinationCountry: Nanp.destinationCountry(detail.contact_phone_e164 ?? detail.contact.phone_e164),
            usApproved: controller.company.map(usSendApproved) ?? true,
            usTextingOff: controller.company.map(usTextingOff) ?? false,
            usage: controller.usage,
            // #396: a shared inbox means the person replying is often not the
            // person who read the request.
            optOutHint: detail.opt_out_hint_at != nil,
            // #423: the carrier took an approved registration away.
            usSuspended: controller.company.map(usSuspended) ?? false,
            // #363: the reader's own level on THIS number — the one banner
            // about them rather than about the conversation.
            viewerLevel: detail.viewer_level,
            viewerReadOnly: viewerRole(detail) == MemberRole.readOnly
        )
    }

    private func composerPane(detail: ConversationDetail) -> some View {
        // #315: a view-only observer may read this thread and change nothing in it.
        let role = viewerRole(detail)
        let viewerReadOnly = role == MemberRole.readOnly
        let banner = composerBanner(detail)
        let fix: BannerFix? = banner.flatMap {
            bannerFix($0, role: role, capMultiplier: controller.company?.overageCapMultiplier)
        }
        let actions: [BannerAction] = banner.map {
            bannerActions($0, fix: fix, detail: detail)
        } ?? []
        // Assigned as a local for the same type-checker reason as `onScheduleSend` below.
        let reportBanner: @MainActor (ComposerBanner) -> Void = { banner in
            detailSheet = .report(bannerKind(banner))
        }
        // #233: queue it instead of sending it. Withheld from a notes-only or
        // view-only member for the same reason the send path is — the API
        // would refuse it, and an affordance that only ever fails is worse than
        // no affordance.
        //
        // An `if` and a local, not a ternary: a @MainActor function type is
        // implicitly @Sendable, and a ternary does not carry that contextual
        // type into the literal.
        var onScheduleSend: (@MainActor (String, [OutboundMedia], String, Bool) async -> ScheduleOutcome)?
        if detail.viewer_level == "text", !viewerReadOnly {
            let scheduleController = controller
            onScheduleSend = { body, media, sendAtISO, confirmed in
                await scheduleController.scheduleSend(
                    body: body,
                    sendAtISO: sendAtISO,
                    quietHoursConfirmed: confirmed,
                    media: media
                )
            }
        }
        // #408: built as a LOCAL with an explicit type before the view
        // expression, for the reason the comment above `onScheduleSend` gives —
        // this call site has run the Swift type checker out of budget before,
        // and anything inferred inline is what does it.
        let members = controller.members
        // `first(where:)` spelled out rather than `.first { … }`. Swift has
        // BOTH a `first` property and a `first(where:)` method, and when the
        // closure's type cannot be inferred on the spot it resolves to the
        // property and then tries to call `Member?` — which is the error this
        // exact line produced. Naming the label removes the ambiguity.
        let lastOutbound = controller.messages.first(where: { message in
            message.direction == "outbound"
        })
        // `display_name` is a non-Optional String carrying @Default — an
        // absent one decodes to "", not nil — so the empty check is the whole
        // guard. Binding it with `guard let` would not compile.
        let resolveMemberName: @Sendable (String) -> String? = { id in
            guard let match = members.first(where: { $0.user_id == id }),
                  !match.display_name.isBlank
            else { return nil }
            return match.display_name
        }
        // #507: hold the mic in the note box, say what was agreed, get the
        // words back to check and post. Offered to anyone who reaches this
        // composer at all — both number levels may post a note, and #315
        // read-only never gets a composer.
        //
        // Whether the WORKSPACE wants it is left to the server: it answers
        // `disabled` with copy that names the setting, which beats a client
        // that hides the control and explains nothing (and beats fetching AI
        // settings on every thread open to decide).
        //
        // Built as a LOCAL with an explicit type before the view expression,
        // for the reason `onScheduleSend` gives above — this call site has run
        // the Swift type checker out of budget before.
        let wrapUpUploader = MultipartClient(
            api: graph.api,
            sessionStore: graph.sessionStore
        )
        let wrapUpCompanyId = detail.company_id
        let wrapUpConversationId = detail.id
        let wrapUpDictation = WrapUpDictationContext(
            // D117: never while a call still holds the line. `peek` rather
            // than `get` — a member who has never opened a calls surface has
            // no softphone, and asking the question must not build one.
            callInProgress: {
                guard let manager = CallsManager.peek() else { return false }
                return !manager.state.liveCalls.isEmpty
            },
            transcribe: { audio, seconds in
                await wrapUpUploader.wrapUpTranscript(
                    companyId: wrapUpCompanyId,
                    conversationId: wrapUpConversationId,
                    audio: audio,
                    seconds: seconds,
                    locale: appLocale
                )
            }
        )
        let duplicateReply = DuplicateReplyContext(
            // A note reaches no customer, so it is not a collision: the whole
            // harm here is the CUSTOMER receiving two answers.
            lastOutbound: lastOutbound,
            memberName: resolveMemberName,
            meUserId: me.user_id
        )
        let onNewQuote: (@MainActor () -> Void)?
        if detail.viewer_level == "text", !viewerReadOnly {
            onNewQuote = { @MainActor in newQuote() }
        } else {
            onNewQuote = nil
        }
        let onAskForPayment: (@MainActor () -> Void)?
        if detail.viewer_level == "text", !viewerReadOnly, moneyState.payments?.canStart == true {
            onAskForPayment = { @MainActor in moneyState.askForNewPayment() }
        } else {
            onAskForPayment = nil
        }
        let onSetTheirTimezone: (@MainActor () -> Void)?
        if viewerReadOnly {
            onSetTheirTimezone = nil
        } else {
            onSetTheirTimezone = { @MainActor in
                AppRouter.shared.openContactPlace = .timezone
                AppRouter.shared.openContactId = detail.contact.id
            }
        }
        let pane = ThreadComposerView(
            state: composer,
            noteOnly: detail.viewer_level == "note",
            readOnly: viewerReadOnly,
            hasTeammates: controller.members.hasTeammates,
            banner: banner,
            contactName: detail.contact.name,
            businessName: controller.company?.name,
            // #274: everything this side can answer honestly. The visit day and
            // time are the server's to resolve — a cached answer would be
            // confidently wrong the moment a teammate reschedules the task.
            //
            // In DECLARATION order: a SwiftUI view's memberwise initialiser
            // takes its arguments in the order the properties are declared, so
            // these belong here rather than beside the other new argument.
            contactAddress: detail.contact.address,
            senderName: me.display_name,
            ourNumberE164: controller.company?.numbers
                .first { $0.id == detail.phone_number_id }?.number_e164,
            loadTemplates: { [repo = controller.repo, companyId = detail.company_id] in
                // #274: most-used first. Somebody opening the picker is
                // about to send, and the reply they send twenty times a
                // day should not be wherever its name happens to fall.
                try await repo.templates(companyId: companyId, byUse: true).data
            },
            onSendText: { body, photos, templateId, templateEdited in
                controller.sendText(
                    body: body,
                    photos: photos,
                    templateId: templateId,
                    templateEdited: templateEdited
                )
            },
            onSaveNote: { body, files, mentionUserIds, workPhase in
                let picked = composer.picked
                controller.saveNote(
                    body: body,
                    files: files,
                    mentionUserIds: mentionUserIds,
                    workPhase: workPhase
                ) {
                    // Put the picks back with the words: a restored draft that
                    // still reads "@Sam" must still be able to tell Sam.
                    composer.restore(body: body, photos: [], files: files, picked: picked)
                }
            },
            loadMentionableMembers: { await controller.mentionableMembers() },
            onNotice: { controller.notifyExternally($0) },
            duplicateReply: duplicateReply,
            suggestReplies: { [repo = controller.repo, companyId = detail.company_id] draft in
                await repo.suggestReplies(
                    companyId: companyId,
                    conversationId: detail.id,
                    draft: draft
                )
            },
            // #431: detached inside the controller, so a slow or failed outcome
            // report can never delay or fail the send it describes.
            reportAiOutcome: { feature, outcome in
                controller.reportAiOutcome(feature: feature, outcome: outcome)
            },
            bannerFix: fix,
            bannerActions: actions,
            // #253: the honest banner named exactly what is wrong; without
            // this it is still a dead end. The diagnostics ring is read at
            // TAP time, not here — the useful errors are the ones that
            // happened while the person was staring at the banner.
            onReportBanner: reportBanner,
            onTyping: {
                // #302: throttled — the keystroke rate is not the broadcast rate.
                let now = Int(Date().timeIntervalSince1970 * 1000)
                typingUntilMs = now + PresenceTiming.typingTtlMs
                guard now - lastTypingSentMs >= PresenceTiming.typingThrottleMs else { return }
                lastTypingSentMs = now
                announcePresence(typing: true)
            },
            // Reuse drafts already paid for until a message moves the thread.
            draftCacheKey: DraftSuggestionsCache.key(
                conversationId: detail.id,
                lastActivityAt: detail.last_message_at
            ),
            destinationClock: detail.destination_clock,
            // Last, matching its declaration position on the view — a SwiftUI
            // memberwise initialiser takes its arguments in that order.
            wrapUp: wrapUpDictation,
            onScheduleSend: onScheduleSend,
            // #690: `#` in a note points at a task, contact or conversation.
            searchReferences: referenceSearchClosure(graph: graph, companyId: detail.company_id),
            onNewQuote: onNewQuote,
            onAskForPayment: onAskForPayment,
            onSetTheirTimezone: onSetTheirTimezone
        )
        return pane.confirmDialog(
            capChange.title,
            isPresented: $raisingCap,
            message: capChange.summary,
            confirmLabel: AppStrings.translate(appLocale, "thread.raiseCap"),
            tone: .standard
        ) {
            raiseCap()
        }
    }
}

private struct PendingMessageDeletion: Identifiable {
    let message: Message
    var id: String { message.id }
}

private struct ThreadDeleteAlertsModifier: ViewModifier {
    let controller: ThreadController
    let contactName: String
    @Binding var message: PendingMessageDeletion?
    @Binding var conversation: Bool

    @Environment(\.appLocale) private var appLocale

    func body(content: Content) -> some View {
        content
            .sheet(item: $message) { pending in
                TrashSourceSheet(
                    source: RecordDeletion.isNote(pending.message) ? .note : .message,
                    sentTextNotice: RecordDeletion.isSentText(pending.message)
                        ? AppStrings.translate(appLocale, "thread.deleteSentBody") : nil,
                    loadTasks: { try await controller.linkedJobsForDeleting(pending.id) },
                    onDismiss: { message = nil },
                    onConfirm: { includeTasks in
                        message = nil
                        controller.deleteMessage(pending.message, includeTasks: includeTasks)
                    }
                )
            }
            .confirmDialog(
                AppStrings.translate(
                    appLocale,
                    "thread.deleteConversationTitle",
                    ["name": contactName]
                ),
                isPresented: $conversation,
                message: AppStrings.translate(appLocale, "thread.deleteConversationBody"),
                confirmLabel: AppStrings.translate(appLocale, "common.delete"),
                cancelLabel: AppStrings.translate(appLocale, "thread.keepIt")
            ) {
                controller.deleteConversation()
            }
    }
}

/// Active-member picker with an Unassigned entry. Shared with the inbox
/// rows' Assign swipe action — the one picker for the one mutation.
@MainActor
struct AssigneePickerSheet: View {
    let members: [Member]
    let meUserId: String
    let selectedUserId: String?
    let onPick: @MainActor (String?) -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        NavigationStack {
            List {
                Button {
                    onPick(nil)
                } label: {
                    HStack {
                        Text(AppStrings.translate(appLocale, "thread.unassigned"))
                            .foregroundStyle(.primary)
                        Spacer()
                        if selectedUserId == nil {
                            Image(systemName: "checkmark")
                                .foregroundStyle(BrandColor.olive)
                        }
                    }
                }
                ForEach(members.workers(onIt: [selectedUserId].compactMap { $0 }), id: \.user_id) { member in
                    Button {
                        onPick(member.user_id)
                    } label: {
                        HStack(spacing: 12) {
                            InitialsAvatar(
                                name: member.display_name.isBlank ? nil : member.display_name,
                                size: 30,
                                memberId: member.user_id
                            )
                            let name = member.display_name.isBlank
                                ? AppStrings.translate(
                                    appLocale, "thread.teammate"
                                )
                                : member.display_name
                            let suffix = member.user_id == meUserId
                                ? AppStrings.translate(
                                    appLocale, "thread.youSuffix"
                                )
                                : ""
                            Text(name + suffix)
                                .foregroundStyle(.primary)
                            Spacer()
                            if selectedUserId == member.user_id {
                                Image(systemName: "checkmark")
                                    .foregroundStyle(BrandColor.olive)
                            }
                        }
                    }
                }
            }
            .listStyle(.plain)
            .navigationTitle(AppStrings.translate(appLocale, "thread.assignTo"))
            .navigationBarTitleDisplayMode(.inline)
        }
        .presentationDetents([.medium, .large])
    }
}

// MARK: - Previews

#if DEBUG
#Preview("Thread timeline") {
    threadTimelineFixture()
}
#endif
