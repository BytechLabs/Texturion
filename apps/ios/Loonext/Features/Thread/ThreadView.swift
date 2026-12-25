import SwiftUI

/// One conversation: header (identity → contact panel, Call, status,
/// assignee, overflow) → interleaved timeline (newest-first,
/// flipped scroll so index 0 is the bottom) → composer or gate banner.
/// State-based detail screen — callers own the "which conversation is open"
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
                    onBack: onBack
                )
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

/// The loaded thread — split out so the controller is non-optional inside.
/// The chained detail sheets off the thread header (#186 item 3). One
/// `.sheet(item:)` swaps between them in place, so the conversation card's
/// "View contact" / "Assign" rows can open the next sheet without the
/// dismiss-then-present flicker two separate presentations would cause.
private enum ThreadDetailSheet: Identifiable {
    case conversation
    case contactPanel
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
    let onBack: @MainActor () -> Void

    /// #520: is a visit or a task of this conversation today?
    ///
    /// Asked here rather than in the composer, which stays presentational —
    /// and "today" is the DEVICE's day, because the person tapping is standing
    /// somewhere and means their today, not the workspace's.
    ///
    /// A failed read leaves it false, so the affordance simply does not
    /// appear. Offering it and having the send find no job would be worse than
    /// not offering it at all.
    @State private var hasJobToday = false
    @State private var newTask: NewTaskContext?
    @State private var quoteDraftOpen = false
    // D221: an accepted quote leads to its booking and to being paid.
    @State private var bookingTask: BookingTask?
    @State private var paymentPrefill: PaymentPrefill?
    @State private var canCharge: Bool?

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
    @Environment(\.appLocale) private var appLocale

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
                switch await Task.detached(operation: { stageNoteFile(pickedURL: url, locale: locale) }).value {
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

    @ViewBuilder
    private var loaded: some View {
        if let detail = controller.conversation {
            let names = memberNames(controller.members, locale: appLocale)
            let contactName = detail.contact.name ?? formatPhone(detail.contact.phone_e164)
            // #224: this viewer's role in THIS workspace. Resolved here rather
            // than inside the payments pane so the pane stays presentational,
            // and resolved the same way `composerPane` and the settings index
            // already do it — a second reading of "who is this" is a second
            // answer waiting to disagree.
            //
            // `first(where:)` spelled out rather than `.first { … }`, for the
            // reason `composerPane` records further down: Swift has BOTH a
            // `first` property and a `first(where:)` method, and a closure whose
            // type cannot be inferred on the spot resolves to the property.
            let viewerRole = me.memberships
                .first(where: { $0.company_id == detail.company_id })?.role

            VStack(spacing: 0) {
                ThreadHeader(
                    controller: controller,
                    detail: detail,
                    contactName: contactName,
                    phoneLabel: formatPhone(detail.contact.phone_e164),
                    meUserId: me.user_id,
                    calling: placingCall,
                    onBack: onBack,
                    onOpenSheet: { detailSheet = .conversation },
                    onFind: { findOpen = true },
                    onCall: { startCall(detail: detail, contactName: contactName) }
                )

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
                    .task(id: findTarget) {
                        guard let target = findTarget else { return }
                        let loaded = await controller.ensureMessageLoaded(target)
                        guard !Task.isCancelled else { return }
                        if loaded {
                            controller.filter = ThreadFilter()
                            jumpToMessageId = target
                            flashMessageId = target
                        }
                        findTarget = nil
                    }
                }

                // #250: the classifier's only visible effect. It suppressed
                // a push and nothing else, so without this the thread simply
                // went quiet for a reason nobody could see. Above the snooze
                // banner: "is this even a customer" outranks "when does this
                // come back".
                if detail.spam_suspected_at != nil {
                    SpamSuspectedBanner(
                        reasons: (detail.spam_signals ?? []).map(\.why),
                        // Clearing it PATCHes the thread, which read_only
                        // cannot do. The reasons stay readable either way.
                        canAct: me.memberships
                            .first { $0.company_id == detail.company_id }?.role
                            != MemberRole.readOnly,
                        onNotSpam: { controller.clearSpamSuspicion() }
                    )
                }

                // #293: a deferred thread says so IN PLACE, with a one-tap
                // way back. The alternative is opening a thread you snoozed,
                // seeing nothing, and finding it gone from the inbox again an
                // hour later — a state the app knew about and did not mention.
                if let until = detail.snoozed_until, isSnoozed(until) {
                    let label = snoozeReturnLabel(
                        until, lead: .of(detail.snooze_kind), locale: appLocale
                    )
                    SnoozedBanner(label: label) {
                        controller.unsnooze()
                    }
                }

                if !controller.pinnedMessages.isEmpty {
                    PinnedStack(
                        conversationId: controller.conversationId,
                        pinned: pinsNewestFirst(controller.pinnedMessages)
                    ) { messageId in
                        Task {
                            if await controller.ensureMessageLoaded(messageId) {
                                jumpToMessageId = messageId
                            }
                        }
                    }
                    .id(controller.conversationId)
                }

                // #247: the catch-up, LAST in the banner stack and immediately
                // above the stream it summarises. Every banner above it is a
                // fact about the conversation — is this a customer, is this
                // deferred, what did somebody pin — and those outrank one
                // machine's reading of the thread. Nothing here reorders or
                // hides anything: it sits on top of the inbox, and the inbox is
                // still the inbox.
                ThreadSummaryCard(
                    offer: controller.catchUpOffer,
                    state: controller.catchUp,
                    onAsk: { controller.askForCatchUp() },
                    onOpenMessage: { messageId in
                        // The pinned banner's exact path: load the message if it
                        // is beyond the first page, then jump. A cited line that
                        // scrolled to nothing would break the one promise this
                        // card makes.
                        controller.reportCatchUpOpened()
                        Task {
                            if await controller.ensureMessageLoaded(messageId) {
                                jumpToMessageId = messageId
                            }
                        }
                    },
                    onHide: { controller.hideCatchUp() }
                )

                timelinePane(
                    names: names,
                    contactName: contactName,
                    allowFailureActions: canContactPhone && controller.threadOptedOut != true
                )

                presenceStrip(detail: detail)
                ThreadActionCards {
                    // #233: what this thread is about to say. Above the composer
                    // and below the transcript, because a scheduled message is not
                    // a message — it has no delivery status and may never become
                    // one, and putting it in the history would mean a reader has to
                    // check a badge before believing anything above the fold
                    // actually went. Rendered outside the banner branch so a HELD
                    // text still says why: a banner means something is wrong with
                    // sending, which is exactly when a queued text is stuck and
                    // most needs saying out loud.
                    // #244: above the scheduled strip, because this is the only
                    // thing on the screen with a clock running on it — somebody is
                    // waiting for a callback, and if nobody claims it the alert
                    // widens to the whole crew.
                    AlertBanner(
                        alert: detail.open_alert,
                        viewerId: me.user_id
                    ) { id in
                        controller.acknowledgeAlert(id)
                    }
                    ScheduledStrip(
                        rows: controller.scheduled,
                        clock: detail.destination_clock,
                        onUpdate: controller.updateScheduled,
                        onCancel: controller.cancelScheduled
                    )
                    // #224: what this thread is owed, what it was paid, and the ask.
                    // Directly above the composer for the same reason the scheduled
                    // strip is — it is STATE, not history, and it changes without
                    // anybody here doing anything: a customer pays, a bank pulls a
                    // payment back, a link expires. Below the scheduled strip
                    // because a text that has not gone yet is about to leave this
                    // phone, and a bill that was already sent is not.
                    //
                    // Draws nothing on almost every thread, and nothing at all for a
                    // notes-only viewer.
                    ThreadPaymentsPane(
                        api: graph.api,
                        companyId: detail.company_id,
                        conversationId: detail.id,
                        role: viewerRole,
                        viewerLevel: detail.viewer_level,
                        messageLocale: MessageLocale.resolve(
                            contact: detail.contact.locale,
                            company: controller.company?.locale
                        ),
                        businessName: controller.company?.name,
                        country: controller.company?.country,
                        // #607: the strip's live wire. The controller is the thread's
                        // only realtime listener, so a `payment.updated` naming this
                        // conversation arrives there and is handed down as a tick —
                        // which the pane turns into one refetch of its list.
                        paymentChangedTick: controller.paymentChangedTick,
                        // The ask sends an ordinary text, so the transcript has a
                        // message it has not seen. The same catch-up the socket
                        // re-JOIN runs, rather than a second refetch path that could
                        // disagree with it.
                        onSent: { controller.refreshAfterReconnect() },
                        prefill: $paymentPrefill,
                        onCanCharge: { canCharge = $0 }
                    )
                    // #287: beside the payment strip because they are the same kind
                    // of thing — state that changes without anybody here doing
                    // anything. Never on a note: a note goes to the crew, a quote
                    // goes to the customer.
                    ThreadQuotesPane(
                        api: graph.api,
                        companyId: detail.company_id,
                        conversationId: detail.id,
                        // A booked task ends the offer to book it.
                        quoteChangedTick: controller.quoteChangedTick + controller.taskChangedTick,
                        role: viewerRole,
                        viewerLevel: detail.viewer_level,
                        draftOpen: Binding(
                            get: { quoteDraftOpen && composer.mode == .text },
                            set: { quoteDraftOpen = $0 }
                        ),
                        currency: BillingCurrency(rawValue: controller.company?.billing_currency ?? "") ?? .usd,
                        onBook: { bookingTask = BookingTask(id: $0) },
                        onAskForPayment: canCharge != nil
                            ? {
                                paymentPrefill = PaymentPrefill(
                                    amountCents: $0.amount_cents, description: $0.description
                                )
                            }
                            : nil,
                        canCharge: canCharge == true,
                        onSent: { controller.refreshAfterReconnect() }
                    )
                }

                // #716: Lou's catch-up offer, one line beside the input.
                // Answering it (Recap or Not now) hides it until somebody else
                // sends something newer; the conversation sheet keeps Catch me up.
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
        // #520: a failed read leaves On my way as it was, hidden to begin with.
        .task(id: "\(controller.conversationId):\(controller.taskChangedTick)") {
            guard
                let companyId = controller.conversation?.company_id,
                let page = try? await graph.tasksApi.list(
                    companyId: companyId,
                    filters: TaskListFilters(status: "open", conversationId: controller.conversationId)
                )
            else { return }
            let now = Date()
            hasJobToday = page.data.contains { taskWhen($0, now: now)?.day == taskDateKey(now) }
        }
            .sheet(item: $detailSheet) { which in
                switch which {
                case .conversation:
                    ConversationSheet(
                        controller: controller,
                        detail: detail,
                        contactName: contactName,
                        onOpenContactPanel: { detailSheet = .contactPanel },
                        onAssign: { detailSheet = .assignee },
                        onManageTags: { detailSheet = .tags },
                        onOpenGallery: { detailSheet = nil; galleryOpen = true },
                        onNewTask: {
                            detailSheet = nil
                            newTask = NewTaskContext(
                                conversationId: controller.conversationId, contactName: contactName
                            )
                        },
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
                        onRefresh: { detailSheet = nil; controller.refreshAfterReconnect() },
                        onDismiss: { detailSheet = nil },
                        onDeleteConversation: deleteConversationAction(),
                        canWrite: canWriteConversations
                    )
                case .contactPanel:
                    ContactPanelSheet(
                        graph: graph,
                        companyId: companyId,
                        controller: controller,
                        members: controller.members,
                        onOpenConversation: { conversationId in
                            detailSheet = nil
                            // The shell pushes the thread ABOVE the current one.
                            AppRouter.shared.openConversationId = conversationId
                        },
                        onOpenTask: { taskId in
                            // #217: dismiss the panel, then push the task detail
                            // ABOVE this thread (the shell's openTaskId route).
                            detailSheet = nil
                            AppRouter.shared.openTaskId = taskId
                        },
                        onOpenContact: { contactId in
                            // #465: the panel holds a copy of the contact's
                            // fields; the contact SCREEN holds its history, its
                            // calls and every conversation. Same dismiss-then-
                            // push route the two rows above use.
                            detailSheet = nil
                            AppRouter.shared.openContactId = contactId
                        },
                        onCall: {
                            detailSheet = nil
                            startCall(detail: detail, contactName: contactName)
                        },
                        calling: placingCall,
                        canAddLeadSource: canAddLeadSource(
                            role: me.memberships.first(where: { $0.company_id == companyId })?.role
                        )
                    )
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
                            || MemberRole.has(viewerRole, Capability.settingsManage),
                        onAttach: { controller.attachTag($0) },
                        onDetach: { controller.detachTag($0) }
                    )
                }
            }
            .fullScreenCover(item: $bookingTask) { booking in
                Planner(graph: graph, companyId: companyId, me: me, initialTask: booking.id) { taskId in
                    AppRouter.shared.openTaskId = taskId
                }
            }
            .fullScreenCover(isPresented: $galleryOpen) {
                AttachmentsGalleryView(
                    repo: controller.repo,
                    companyId: detail.company_id,
                    galleryScope: .conversation(controller.conversationId),
                    contactName: contactName,
                    onBack: { galleryOpen = false }
                )
            }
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
                // cannot see. The quotation marks are punctuation around the
                // customer's own words, so they stay out of the catalogue.
                message: { pending in
                    AppStrings.translate(appLocale, "thread.deleteQueuedBody")
                        + "\n\n“\(pending.body)”"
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
                onPicked: addPickedFiles,
                onProblem: { controller.notifyExternally($0) }
            )
            .newTaskSheet($newTask, graph: graph, companyId: companyId) { made in
                if let message = newTask?.message { controller.becameTask(message, made) }
            }
        }
    }

    // MARK: - Timeline

    private func timelinePane(
        names: [String: String],
        contactName: String,
        allowFailureActions: Bool
    ) -> some View {
        let (messages, reactions) = foldTapbacks(controller.messages)
        let timeline = buildTimeline(
            messages: messages,
            events: controller.events,
            pending: controller.pendingSends,
            filter: controller.filter,
            allMessagesLoaded: controller.allMessagesLoaded,
            calendar: .current,
            now: Date(),
            locale: appLocale,
            awayFromNewest: controller.awayFromNewest
        )
        return ZStack(alignment: .bottom) {
            if timeline.isEmpty {
                Text(AppStrings.translate(appLocale, "thread.noMessages"))
                    .font(.golos(16))
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollViewReader { proxy in
                    ScrollView {
                        LazyVStack(spacing: 0) {
                            ForEach(Array(timeline.enumerated()), id: \.element.key) { index, item in
                                let flashed = isFlashed(item)
                                itemView(
                                    item, names: names, contactName: contactName,
                                    reactions: reactions, allowFailureActions: allowFailureActions
                                )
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
                        if isAtBottom, let first = timeline.first {
                            proxy.scrollTo(first.key, anchor: .bottom)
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
                        if await controller.ensureMessageLoaded(target) {
                            jumpToMessageId = target
                            flashMessageId = target
                        }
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

    /// #465: what tapping this timeline line does, or nil to leave it inert.
    ///
    /// A task line opens that task above the thread (the shell's `openTaskId`
    /// route, the same target every other task affordance uses). A done line
    /// goes to the message it quotes, loading older pages first if the message
    /// is behind the current window — a jump that silently does nothing reads
    /// as a broken line, which is worse than one that was never tappable.
    private func eventTapAction(
        for event: ConversationEvent
    ) -> (@MainActor () -> Void)? {
        guard let target = eventTarget(of: event) else { return nil }
        switch target {
        case .openTask(let taskId):
            return { AppRouter.shared.openTaskId = taskId }
        case .jumpToMessage(let messageId):
            return {
                Task { @MainActor in
                    if await controller.ensureMessageLoaded(messageId) {
                        jumpToMessageId = messageId
                        flashMessageId = messageId
                    }
                }
            }
        }
    }

    /// VoiceOver reads the sentence AND where it goes; the dotted underline
    /// that carries that for sighted readers is invisible to it.
    private func eventTapLabel(
        for event: ConversationEvent,
        sentence: String
    ) -> String? {
        guard let target = eventTarget(of: event) else { return nil }
        // The sentence is the event line's, which is composed elsewhere; only
        // the destination is ours to translate, so it is appended rather than
        // interpolated into a catalogue string that would then have to carry
        // somebody else's grammar.
        switch target {
        case .openTask:
            return "\(sentence). "
                + AppStrings.translate(appLocale, "thread.openTheTask")
        case .jumpToMessage:
            return "\(sentence). "
                + AppStrings.translate(appLocale, "thread.goToMessage")
        }
    }

    /// True when this timeline item is the search-highlight target currently
    /// flashing (#186 item 2).
    private func isFlashed(_ item: TimelineItem) -> Bool {
        guard let flashMessageId, case .message(let message) = item else { return false }
        return message.id == flashMessageId
    }

    /// The name under a bubble. #101: a teammate's, so a shared inbox shows who
    /// already answered; #725: an automated text names its automation instead.
    private func bubbleAuthorName(_ message: Message, names: [String: String]) -> String? {
        if message.direction == MessageDirection.note {
            return message.sent_by_user_id.flatMap { names[$0] }
                ?? AppStrings.translate(appLocale, "thread.internalNote")
        }
        if message.direction == MessageDirection.outbound {
            return messageSenderLabel(message, names: names, locale: appLocale)
        }
        return nil
    }

    @ViewBuilder
    private func itemView(
        _ item: TimelineItem,
        names: [String: String],
        contactName: String,
        reactions: [String: String],
        allowFailureActions: Bool
    ) -> some View {
        switch item {
        case .message(let message):
            messageBubble(
                message,
                names: names,
                contactName: contactName,
                reaction: reactions[message.id],
                allowFailureActions: allowFailureActions
            )
        case .pending(let pending):
            PendingBubble(
                pending: pending,
                onSendNow: { controller.retryQueued(pending.localId) },
                onDelete: { confirmDiscardQueued = pending },
                onDeleteNote: { controller.discardQueued(pending.localId) }
            )
        case .event(let event):
            // #465: an event that names a task or a message goes there. A done
            // line whose message is older than the loaded window still works:
            // the jump goes through `ensureMessageLoaded`, the same path the
            // search highlight uses, rather than a presence check that would
            // silently do nothing.
            let sentence = eventLine(
                event,
                memberNames: names,
                contactName: contactName,
                locale: appLocale
            )
            EventLine(
                text: sentence,
                timeIso: event.created_at,
                transcript: voicemailTranscript(of: event),
                voicemailIntake: event.voicemail_intake,
                onTap: eventTapAction(for: event),
                tapLabel: eventTapLabel(for: event, sentence: sentence),
                trailing: callTaskTrailing(for: event)
            )
        case .dayDivider(let label, _):
            DayDividerLine(label: label)
        }
    }

    private func messageBubble(
        _ message: Message,
        names: [String: String],
        contactName: String,
        reaction: String?,
        allowFailureActions: Bool
    ) -> MessageBubble {
        // #101 shared-inbox attribution: in a shared inbox the first question
        // about an outbound text is who already answered this customer, so
        // sends carry the teammate's name like the web.
        let authorName: String? = message.direction == MessageDirection.inbound
            ? contactName
            : bubbleAuthorName(message, names: names)
        let doneByName: String? = message.done_by_user_id.flatMap { names[$0] }
        var onSelectPhone: (@MainActor (String) -> Void)?
        if canLinkPhones {
            onSelectPhone = { messagePhone = MessagePhoneSelection(number: $0) }
        }
        return MessageBubble(
            message: message,
            authorName: authorName,
            doneByName: doneByName,
            onOpenFile: { openFile($0) },
            mintAttachmentUrl: {
                try await controller.mintAttachmentUrl($0, variant: $1)
            },
            actions: messageActions(
                for: message,
                contactName: contactName,
                allowFailureActions: allowFailureActions
            ),
            onSelectPhone: onSelectPhone,
            reaction: reaction,
            isGettingFiles: controller.notesGettingFiles.contains(message.id)
        )
    }

    private func filesOnNote(_ noteId: String?) -> Int {
        controller.messages.first { $0.id == noteId }?.attachments.count ?? 0
    }

    private func addPickedFiles(_ files: [StagedFile]) {
        guard let addingFilesTo else { return }
        controller.addFiles(files, toNote: addingFilesTo)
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
        }
        if allowFailureActions {
            actions.onSendAgain = { draftFailedText(message.body) }
            actions.onCall = {
                guard let detail = controller.conversation else { return }
                startCall(detail: detail, contactName: contactName)
            }
        }
        return actions
    }

    private func draftFailedText(_ body: String) {
        guard composer.text.isBlank, composer.photos.isEmpty, composer.files.isEmpty else {
            controller.notifyExternally(AppStrings.translate(appLocale, "thread.finishCurrentDraft"))
            return
        }
        composer.mode = .text
        composer.onTextChange(body)
    }

    private func callTaskTrailing(for event: ConversationEvent) -> AnyView? {
        let session = answeredCallSessionId(of: event)
        guard session != nil || event.voicemail_task != nil,
              let companyId = controller.conversation?.company_id
        else { return nil }
        let customerName = controller.conversation?.contact.name.flatMap { $0.isBlank ? nil : $0 }
        return AnyView(
            CallTaskButton(
                graph: graph,
                companyId: companyId,
                conversationId: event.conversation_id,
                callerName: customerName ?? callLineCaller(of: event, locale: appLocale),
                sessionId: session,
                voicemailDraft: event.voicemail_task
            )
        )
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
            entries: presenceEntries(presenceByTopic[topic] ?? [:]),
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
        case .removeOptOut: confirmRevoke = true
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

    private func composerPane(detail: ConversationDetail) -> some View {
        // #315: a view-only observer may read this thread and change nothing
        // in it. Resolved from the membership, the same way the settings index
        // does it.
        let role = me.memberships.first { $0.company_id == detail.company_id }?.role
        let viewerReadOnly = role == MemberRole.readOnly
        let banner = selectComposerBanner(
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
            viewerReadOnly: viewerReadOnly
        )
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
            onNewQuote = { @MainActor in quoteDraftOpen = true }
        } else {
            onNewQuote = nil
        }
        let onSetTheirTimezone: (@MainActor () -> Void)?
        if viewerReadOnly {
            onSetTheirTimezone = nil
        } else {
            onSetTheirTimezone = { @MainActor in AppRouter.shared.openContactId = detail.contact.id }
        }
        let pane = ThreadComposerView(
            state: composer,
            noteOnly: detail.viewer_level == "note",
            readOnly: viewerReadOnly,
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
            hasJobToday: hasJobToday,
            onSendOnMyWay: { minutes in
                // The ORDINARY send path: the opt-out gate, quiet hours and
                // number access all apply. Being fast is not a reason for an
                // exemption, and the server's refusal is what gets shown.
                controller.sendText(
                    body: OnMyWay.text(
                        minutes,
                        // The CUSTOMER's language, not the crew's: this is the
                        // one body composed on the client rather than by the
                        // server, so the resolution happens here.
                        template: OnMyWay.bodyFor(
                            contact: detail.contact.locale,
                            company: controller.company?.locale
                        )
                    ),
                    photos: []
                )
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

// MARK: - Header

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

/// The paper pill header (#186 item 3): back · avatar · name (+ the #505
/// repeat-customer chip) + status line · ink call circle. The avatar / name /
/// status line all open the conversation info sheet (a bottom-sheet CARD, not a
/// scatter of menus) — assign, pin, gallery, spam, opt-out, and timeline
/// visibility live there, with the full contact panel one tap deeper. The
/// Android ThreadHeader + ConversationSheet twin.
@MainActor
private struct ThreadHeader: View {
    @Bindable var controller: ThreadController
    let detail: ConversationDetail
    let contactName: String
    let phoneLabel: String
    let meUserId: String
    let calling: Bool
    let onBack: @MainActor () -> Void
    let onOpenSheet: @MainActor () -> Void
    let onFind: @MainActor () -> Void
    let onCall: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    private var assigneeName: String? {
        guard let memberId = detail.assigned_user_id else { return nil }
        if let name = controller.members.first(where: { $0.user_id == memberId })?.display_name,
           !name.isBlank {
            return name
        }
        return AppStrings.translate(appLocale, "thread.teammate")
    }

    private var subtitle: String {
        var parts = statusLabel(detail.status, locale: appLocale)
        let trailing = assigneeName ?? phoneLabel
        parts += ", \(trailing)"
        if controller.threadOptedOut == true {
            parts += ", " + AppStrings.translate(appLocale, "thread.optedOut")
        }
        if controller.blockedSender != nil {
            parts += ", " + AppStrings.translate(appLocale, "thread.blockedBadge")
        }
        if detail.muted == true {
            parts += ", " + AppStrings.translate(appLocale, "thread.mutedBadge")
        }
        return parts
    }

    /// #505: "7 conversations", or nil for a first-time caller.
    ///
    /// Read off `controller.contact` — the same number-access-filtered record
    /// (#106/D88) this header already asks for `opted_out`, fetched once on
    /// open. The conversation's own `detail.contact` cannot answer this: it is
    /// a `ConversationDetailContact`, which carries no counts. Nil until that
    /// read lands, so the chip simply arrives with the header's other late
    /// facts rather than being a second thing that flickers.
    private var repeatBadge: String? {
        contactRepeatBadge(controller.contact?.conversation_count, locale: appLocale)
    }

    /// VoiceOver hears the chip too.
    ///
    /// An `accessibilityLabel` on a Button REPLACES its children's text, so a
    /// chip left out of this string is a signal that does not exist at all for
    /// a screen-reader user — which is the same complaint #505 opened with, one
    /// surface further in.
    private var identityLabel: String {
        guard let badge = repeatBadge else {
            return AppStrings.translate(
                appLocale, "thread.conversationOptions", ["name": contactName]
            )
        }
        return AppStrings.translate(
            appLocale,
            "thread.conversationOptionsBadge",
            ["name": contactName, "badge": badge]
        )
    }

    var body: some View {
        HStack(spacing: 8) {
            Button(action: onBack) {
                Image(systemName: "chevron.backward")
                    .font(.scaled(IconSize.standard, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                    .frame(width: 36, height: 36)
            }
            .accessibilityLabel(AppStrings.translate(appLocale, "common.back"))

            // Avatar + name + status line all open the conversation info sheet.
            Button(action: onOpenSheet) {
                HStack(spacing: 8) {
                    InitialsAvatar(name: contactName, size: 38)

                    VStack(alignment: .leading, spacing: 1) {
                        HStack(spacing: 6) {
                            Text(contactName)
                                .font(.golos(14.5, weight: .semibold))
                                .foregroundStyle(BrandColor.ink)
                                .lineLimit(1)
                            // #505: the repeat-customer signal where the reply
                            // actually gets written, instead of only inside a
                            // panel that defaults closed. The contacts list's
                            // "Opted out" chip verbatim — a quiet grey capsule
                            // beside a name is vocabulary this app already has,
                            // and a second one would only be a second thing to
                            // learn. Subordinate to the name by every measure:
                            // 10pt against 14.5, muted against ink.
                            if let badge = repeatBadge {
                                DsChip(
                                    text: badge,
                                    container: BrandColor.insetDeep,
                                    content: BrandColor.muted700
                                )
                                // The NAME yields first when both cannot fit.
                                // This row is tighter than the contacts list's
                                // — a back chevron, a 38pt avatar and a 44pt
                                // call circle are already spending the width —
                                // and a chip clipped to "7 conve…" says less
                                // than a clipped name does. The chip is
                                // intrinsically small, so nothing else in the
                                // header moves for it.
                                .layoutPriority(1)
                            }
                        }
                        HStack(spacing: 5) {
                            Circle()
                                .fill(BrandColor.lime)
                                .frame(width: 6, height: 6)
                            if let assigneeName {
                                InitialsAvatar(name: assigneeName, size: 18, memberId: detail.assigned_user_id)
                                    .accessibilityHidden(true)
                            }
                            Text(subtitle)
                                .font(.golos(11))
                                .foregroundStyle(BrandColor.muted500)
                                .lineLimit(1)
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(identityLabel)

            // #565: the thread an urgent notification opens has to say it is
            // one. OUTSIDE the identity button, for two reasons: that button's
            // `accessibilityLabel` REPLACES its children, so a mark inside it
            // would not exist for a screen reader at all — the very complaint
            // #505 opened with — and out here it cannot be clipped by a long
            // name. Android places it in the same spot. It clears when the
            // thread is closed, same as the inbox row, from the same rule.
            if isConversationFlaggedUrgent(
                emergencyAt: detail.emergency_at,
                closedAt: detail.closed_at
            ) {
                UrgentBadge()
            }

            Button(action: onFind) {
                Image(systemName: "magnifyingglass")
                    .font(.scaled(IconSize.standard, weight: .medium))
                    .frame(width: 40, height: 44)
            }
            .accessibilityLabel(AppStrings.translate(appLocale, "thread.findInThread"))

            if detail.viewer_level == "text" {
                Button(action: onCall) {
                    if calling {
                        ProgressView()
                            .controlSize(.small)
                            .frame(width: 44, height: 44)
                    } else {
                        Image(systemName: "phone")
                            .font(.scaled(IconSize.standard, weight: .medium))
                            .foregroundStyle(BrandColor.canvas)
                            .frame(width: 44, height: 44)
                            .background(Circle().fill(BrandColor.ink))
                    }
                }
                .disabled(calling || controller.threadOptedOut == true)
                .accessibilityLabel(
                    AppStrings.translate(
                        appLocale, "thread.callContact", ["name": contactName]
                    )
                )
            }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 6)
        .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
        .padding(.horizontal, 14)
        .padding(.top, 4)
    }
}

/// The conversation info sheet (#186 item 3) — a bottom-sheet CARD, the web/
/// Android `ConversationSheet` twin: contact identity (→ full contact panel one
/// tap deeper), the four status pills, the assign / pin / gallery / spam /
/// opt-out actions (plus iOS's manual Refresh), and the timeline-visibility
/// toggles. Every action either mutates through the controller and dismisses,
/// or opens the next surface in place.
@MainActor
private struct ConversationSheet: View {
    @Bindable var controller: ThreadController
    let detail: ConversationDetail
    let contactName: String
    let onOpenContactPanel: @MainActor () -> Void
    let onAssign: @MainActor () -> Void
    let onManageTags: @MainActor () -> Void
    let onOpenGallery: @MainActor () -> Void
    let onNewTask: @MainActor () -> Void
    /// #712: leave the thread unread, then leave it.
    let onMarkUnread: @MainActor () -> Void
    /// #716: nil when the thread does not offer a catch-up, which hides the row.
    let onCatchUp: (@MainActor () -> Void)?
    let onOptOut: @MainActor () -> Void
    let onRevokeOptOut: @MainActor () -> Void
    let onBlock: @MainActor () -> Void
    let onRefresh: @MainActor () -> Void
    let onDismiss: @MainActor () -> Void
    /// #691: nil when this member may not delete, which hides the row.
    let onDeleteConversation: (@MainActor () -> Void)?
    /// `conversations.note`: status, assignment, pin, spam and block.
    let canWrite: Bool

    /// #293: the custom-date sheet, owned here rather than inside the row, so
    /// dismissing the actions sheet cannot take the picker with it. The value
    /// is WHICH ladder it is completing; nil is closed.
    @State private var snoozePickerKind: DeferralKind?

    /// #694: the mute durations are open in the sheet.
    @State private var choosingMute = false

    @Environment(\.appLocale) private var appLocale

    private let statuses = [
        ConversationStatus.new,
        ConversationStatus.open,
        ConversationStatus.waiting,
        ConversationStatus.closed,
    ]

    private var assigneeLabel: String {
        let name = controller.members
            .first { $0.user_id == detail.assigned_user_id }?
            .display_name
        guard let name, !name.isBlank else {
            return AppStrings.translate(appLocale, "thread.assignToEllipsis")
        }
        return AppStrings.translate(
            appLocale, "thread.assignedTo", ["name": name]
        )
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                identityRow
                ThreadTagsRow(
                    tags: detail.tags,
                    onManage: onManageTags,
                    onRemove: { controller.detachTag($0) }
                )
                // #712: the sheet draws the conversation's one action list, in its order.
                // Close and reopen are the status pills; snooze, unsnooze and follow-up are
                // the deferral card; everything else is a row.
                ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                    blockView(block)
                }
                refreshCard
                timelineCard
            }
            .padding(.horizontal, 18)
            .padding(.top, 16)
            .padding(.bottom, 24)
        }
        .background(BrandColor.canvas)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    /// Identity → full contact panel (the one-tap-deeper contact info).
    private var identityRow: some View {
        Button(action: onOpenContactPanel) {
            HStack(spacing: 11) {
                InitialsAvatar(name: contactName, size: 40)
                VStack(alignment: .leading, spacing: 2) {
                    Text(contactName)
                        .font(.golos(14, weight: .semibold))
                        .foregroundStyle(BrandColor.ink)
                        .lineLimit(1)
                    Text(formatPhone(detail.contact.phone_e164))
                        .font(.golos(11.5))
                        .monospacedDigit()
                        .foregroundStyle(BrandColor.muted500)
                }
                Spacer(minLength: 8)
                Text(AppStrings.translate(appLocale, "thread.viewContact"))
                    .font(.golos(11.5, weight: .semibold))
                    .foregroundStyle(BrandColor.olive)
            }
            .padding(.horizontal, 15)
            .padding(.vertical, 12)
            .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .phoneNumberCopyOnHold(detail.contact.phone_e164)
    }

    private var statusSection: some View {
        VStack(alignment: .leading, spacing: 7) {
            SectionLabel(AppStrings.translate(appLocale, "thread.statusHeading"))
                .padding(.leading, 6)
            statusControl
        }
    }

    private var statusControl: some View {
        // #722: a move the server would refuse is not offered.
        let offered = statuses.filter { status in
            status == detail.status
                || detail.allowed_actions.allows(
                    ConversationAllowed.statusMove(from: detail.status, to: status)
                )
        }
        let options = offered.map { status in
            SegmentedOption(status, title: statusLabel(status, locale: appLocale))
        }
        return SegmentedControl(
            options: options,
            selected: detail.status,
            size: .compact,
            fill: false
        ) { next in
            if detail.status != next { controller.setStatus(next) }
            onDismiss()
        }
    }

    /// The conversation's one action list for this thread. The thread being open IS
    /// the read state, so leaving it unread is the one choice.
    private var actions: [RecordAction] {
        conversationActions(
            ConversationActionsInput(
                unread: false,
                closed: detail.status == ConversationStatus.closed,
                pinned: detail.pinned_at != nil,
                deferred: detail.snoozed_until.map { isSnoozed($0) } ?? false,
                muted: detail.muted == true,
                followed: detail.followed == true,
                spam: detail.is_spam,
                blocked: controller.blockedSender != nil,
                optOut: controller.threadOptedOut.map {
                    OptOutState(
                        optedOut: $0,
                        carrierEnforced: isCarrierEnforcedOptOut(controller.threadOptOutSource)
                    )
                },
                viewer: RecordViewer(canWrite: canWrite, canDelete: onDeleteConversation != nil),
                hasMembers: !controller.members.isEmpty,
                surface: ConversationSurface(
                    canOpen: false,
                    hasGallery: true,
                    hasCatchUp: onCatchUp != nil,
                    hasNewTask: true
                ),
                allowedActions: detail.allowed_actions
            )
        )
    }

    private var blocks: [ConversationSheetBlock] {
        conversationSheetBlocks(actions)
    }

    @ViewBuilder
    private func blockView(_ block: ConversationSheetBlock) -> some View {
        switch block {
        case .status:
            statusSection
        case .deferral:
            snoozeCard
        case .rows(let rows):
            VStack(spacing: 0) {
                ForEach(Array(rows.enumerated()), id: \.element.id) { index, action in
                    if index > 0 { RowDivider() }
                    actionRow(action)
                }
            }
            .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        }
    }

    /// One row of the list. Pinned, followed and spam are STATES, drawn and named as
    /// such (#465): a trailing mark means state, and the label names the state.
    @ViewBuilder
    private func actionRow(_ action: RecordAction) -> some View {
        let label = AppStrings.translate(appLocale, action.labelKey)
        let symbol = recordActionSymbol(action.id)
        switch action.id {
        case ConversationActionId.markRead, ConversationActionId.markUnread:
            sheetRow(label, icon: symbol, action: onMarkUnread)
        case ConversationActionId.assign:
            sheetRow(assigneeLabel, icon: symbol, action: onAssign)
        case ConversationActionId.pin:
            toggleRow(label, icon: symbol, on: action.checked == true) {
                controller.toggleConversationPin()
                onDismiss()
            }
        case ConversationActionId.catchUp:
            sheetRow(label, icon: symbol) { onCatchUp?() }
        case ConversationActionId.newTask:
            sheetRow(label, icon: symbol, action: onNewTask)
        // #694: mute and follow are this member's own. Mute opens the durations in place
        // rather than a second sheet. #710: Mute reads like Snooze, so its row says what
        // it keeps and what it drops.
        case ConversationActionId.unmute:
            sheetRow(label, icon: symbol) {
                controller.unmute()
                onDismiss()
            }
        case ConversationActionId.mute:
            sheetRow(
                label,
                icon: symbol,
                supporting: AppStrings.translate(appLocale, "thread.muteHint")
            ) {
                choosingMute.toggle()
            }
            if choosingMute {
                ForEach(recordMuteChoices) { choice in
                    sheetRow(
                        AppStrings.translate(appLocale, choice.labelKey ?? choice.id),
                        icon: "clock"
                    ) {
                        controller.mute(choice.id)
                        onDismiss()
                    }
                }
            }
        case ConversationActionId.follow:
            toggleRow(label, icon: symbol, on: action.checked == true) {
                controller.setFollowed(detail.followed != true)
                onDismiss()
            }
        case ConversationActionId.attachments:
            sheetRow(label, icon: symbol, action: onOpenGallery)
        case ConversationActionId.spam:
            toggleRow(label, icon: symbol, on: action.checked == true) {
                controller.setSpam(!detail.is_spam)
                onDismiss()
            }
        // #696: a block sends this number's future texts and calls straight to spam.
        // Unblocking needs no confirmation: it only lets the next one through.
        case ConversationActionId.unblock:
            sheetRow(label, icon: symbol) {
                controller.unblockNumber()
                onDismiss()
            }
        case ConversationActionId.block:
            sheetRow(label, icon: symbol, action: onBlock)
        case ConversationActionId.delete:
            if let onDeleteConversation {
                sheetRow(label, icon: symbol, action: onDeleteConversation)
            }
        // #407: a STOP the customer sent is a CARRIER block, and only they can lift it.
        // So the row becomes a note, which the customer acts on, not an undo we cannot
        // honour.
        case ConversationActionId.carrierStop:
            sheetNote(label)
        case ConversationActionId.optIn:
            sheetRow(label, icon: symbol, action: onRevokeOptOut)
        case ConversationActionId.optOut:
            sheetRow(label, icon: symbol, action: onOptOut)
        default:
            EmptyView()
        }
    }

    /// The manual refresh is this screen's own utility, not an action on the record,
    /// so it stays out of the shared list.
    private var refreshCard: some View {
        VStack(spacing: 0) {
            sheetRow(
                AppStrings.translate(appLocale, "thread.refresh"),
                icon: "arrow.clockwise"
            ) { onRefresh() }
        }
        .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
    }

    /// #293 — "needs attention, but on Thursday".
    ///
    /// Its own card rather than a row in `actionsCard`, because deferring is a
    /// CHOICE (which "later") not a toggle, and four presets folded into that
    /// list would bury the actions that are one tap each.
    ///
    /// Chunking: at most four presets, and the ladder SHRINKS as the day goes —
    /// at 4pm there is no "This afternoon" to offer, so it is not offered. A
    /// disabled row is a worse answer than a shorter list. Once deferred the
    /// card collapses to a single "Bring back now", because at that point there
    /// is exactly one thing a person wants from it.
    @ViewBuilder
    private var snoozeCard: some View {
        let isFollowUp = detail.snooze_kind == DeferralKind.followUp.rawValue
        VStack(spacing: 0) {
            if let until = detail.snoozed_until, isSnoozed(until) {
                sheetNote(
                    snoozeReturnLabel(until, lead: .of(detail.snooze_kind), locale: appLocale)
                )
                RowDivider()
                sheetRow(
                    AppStrings.translate(
                        appLocale,
                        isFollowUp
                            ? "thread.cancelReminder"
                            : "thread.bringBackNow"
                    ),
                    icon: "alarm.slash"
                ) {
                    controller.unsnooze()
                    onDismiss()
                }
            } else {
                sheetNote(
                    AppStrings.translate(appLocale, "thread.snoozeUntil"),
                    hint: AppStrings.translate(appLocale, "thread.snoozeHint")
                )
                ForEach(snoozePresets(locale: appLocale)) { preset in
                    RowDivider()
                    sheetRow(preset.label, trailing: presetClock(preset.at)) {
                        controller.snooze(untilISO: snoozeInstantISO(preset.at))
                        onDismiss()
                    }
                }
                RowDivider()
                sheetRow(
                    AppStrings.translate(appLocale, "thread.pickADate"),
                    icon: "calendar"
                ) { snoozePickerKind = .snooze }

                // #293: a SECOND ladder, not a second label on the first.
                // "This afternoon" is a sensible time to pick a thread back up
                // and a meaningless time to chase a quote — one ladder for both
                // would put three useless options in front of whichever job you
                // were actually doing.
                sheetNote(
                    AppStrings.translate(appLocale, "thread.remindMeToChase")
                )
                ForEach(followUpPresets(locale: appLocale)) { preset in
                    RowDivider()
                    sheetRow(preset.label, trailing: presetClock(preset.at)) {
                        controller.snooze(
                            untilISO: snoozeInstantISO(preset.at),
                            kind: .followUp
                        )
                        onDismiss()
                    }
                }
                RowDivider()
                sheetRow(
                    AppStrings.translate(appLocale, "thread.pickADate"),
                    icon: "calendar"
                ) { snoozePickerKind = .followUp }
            }
        }
        .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .sheet(item: $snoozePickerKind) { kind in
            SnoozeDatePicker(kind: kind) { picked, note in
                snoozePickerKind = nil
                controller.snooze(
                    untilISO: snoozeInstantISO(picked),
                    note: note,
                    kind: kind
                )
                onDismiss()
            }
        }
    }

    private func presetClock(_ date: Date) -> String {
        TimestampFormat.clock(date)
    }

    private var timelineCard: some View {
        VStack(spacing: 0) {
            toggleRow(
                AppStrings.translate(appLocale, "thread.showMessages"),
                icon: "bubble.left",
                on: controller.filter.messages
            ) {
                controller.filter = controller.filter.toggledMessages()
            }
            RowDivider()
            toggleRow(
                AppStrings.translate(appLocale, "thread.showNotes"),
                icon: "lock",
                on: controller.filter.notes
            ) {
                controller.filter = controller.filter.toggledNotes()
            }
            RowDivider()
            toggleRow(
                AppStrings.translate(appLocale, "thread.showEvents"),
                icon: "info.circle",
                on: controller.filter.events
            ) {
                controller.filter = controller.filter.toggledEvents()
            }
        }
        .background(BrandColor.paper, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
    }

    /// A row that says something rather than doing something (#407).
    ///
    /// Deliberately NOT a disabled `sheetRow`: a greyed-out row still reads as
    /// an action somebody could earn, and the whole point here is that this one
    /// is not ours to take at all. Same metrics as its tappable sibling so the
    /// sheet keeps its rhythm; muted, smaller and wrapping so it never reads as
    /// pressable.
    ///
    /// #710: `hint` is a second, quieter line saying what the section does.
    private func sheetNote(_ text: String, hint: String? = nil) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(text)
                .font(.golos(11.5))
                .foregroundStyle(BrandColor.muted500)
            if let hint {
                Text(hint)
                    .font(.golos(11))
                    .foregroundStyle(BrandColor.muted500)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 15)
        .padding(.vertical, 13)
    }

    /// #465: these rows were text-only, so assign, pin and spam all read as one
    /// undifferentiated list. The icon is the fastest way to find the row you
    /// came for. `icon` is optional because the snooze presets are a list of
    /// times, where eight identical clock glyphs would be noise, not help.
    private func sheetRow(
        _ label: String,
        icon: String? = nil,
        trailing: String? = nil,
        supporting: String? = nil,
        action: @escaping @MainActor () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 10) {
                if let icon {
                    Image(systemName: icon)
                        .font(.scaled(IconSize.standard, weight: .regular))
                        .foregroundStyle(BrandColor.muted500)
                        .frame(width: 20, alignment: .leading)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(label)
                        .font(.golos(13.5, weight: .medium))
                        .foregroundStyle(BrandColor.ink)
                    if let supporting {
                        Text(supporting)
                            .font(.golos(11))
                            .foregroundStyle(BrandColor.muted500)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if let trailing {
                    Text(trailing)
                        .font(.golos(11.5))
                        .foregroundStyle(BrandColor.muted500)
                }
            }
            .padding(.horizontal, 15)
            .padding(.vertical, 13)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func toggleRow(
        _ label: String,
        icon: String? = nil,
        on: Bool,
        action: @escaping @MainActor () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 10) {
                if let icon {
                    Image(systemName: icon)
                        .font(.scaled(IconSize.standard, weight: .regular))
                        .foregroundStyle(on ? BrandColor.olive : BrandColor.muted500)
                        .frame(width: 20, alignment: .leading)
                }
                Text(label)
                    .font(.golos(13.5, weight: .medium))
                    .foregroundStyle(BrandColor.ink)
                Spacer()
                // #465: the box is drawn in BOTH states. A bare checkmark that
                // appears only when on leaves an unchecked row pixel-identical
                // to the plain action rows around it, which is the complaint.
                Image(systemName: on ? "checkmark.square.fill" : "square")
                    .font(.scaled(IconSize.standard, weight: .regular))
                    .foregroundStyle(on ? BrandColor.olive : BrandColor.muted400)
            }
            .padding(.horizontal, 15)
            .padding(.vertical, 13)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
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
                ForEach(members.filter { $0.deactivated_at == nil }, id: \.user_id) { member in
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

/// #293 — "Back Thursday, 8:00 AM · Bring back". One line, the same shape as
/// the pinned banner so a second in-thread status strip does not invent a
/// second visual language, and the whole strip is the tap target: at this point
/// there is exactly one thing a person wants from it.
@MainActor
private struct SnoozedBanner: View {
    let label: String
    let onBringBack: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        Button(action: onBringBack) {
            HStack(spacing: 8) {
                Image(systemName: "clock")
                    .font(.scaled(IconSize.small))
                    .foregroundStyle(BrandColor.muted700)
                Text(label)
                    .font(.golos(11.5, weight: .semibold))
                    .foregroundStyle(BrandColor.muted900)
                Spacer()
                Text(AppStrings.translate(appLocale, "thread.bringBack"))
                    .font(.golos(11.5, weight: .semibold))
                    .foregroundStyle(BrandColor.olive)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(
                BrandColor.inset,
                in: RoundedRectangle(cornerRadius: 14, style: .continuous)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 18)
        .padding(.vertical, 5)
        .accessibilityHint(
            AppStrings.translate(appLocale, "thread.bringBackHint")
        )
    }
}

// MARK: - Previews

private func previewMessage(
    id: String,
    direction: String,
    body: String,
    status: String?,
    doneAt: String? = nil
) -> Message {
    Message(
        id: id,
        conversation_id: "c1",
        direction: direction,
        body: body,
        status: status,
        segments: 1,
        encoding: "gsm7",
        sent_by_user_id: direction == MessageDirection.inbound ? nil : "u1",
        error_code: nil,
        error_detail: nil,
        telnyx_message_id: nil,
        done_at: doneAt,
        done_by_user_id: doneAt == nil ? nil : "u1",
        pinned_at: nil,
        pinned_by_user_id: nil,
        created_at: "2026-07-15T15:04:00Z",
        attachments: [],
        has_task: false,
        promoted_task: nil,
        task_id: nil,
        task: nil
    )
}

#Preview("Thread timeline") {
    let actions = MessageBubbleActions(
        onToggleDone: {},
        onTogglePin: {},
        onRetry: {},
        onMakeTask: {},
        onCopied: {},
        onOpenTask: { _ in }
    )
    // #607 A3: what the thread says when a deposit clears. Rendered THROUGH
    // `eventLine` rather than typed, so the only preview anybody can open on a
    // Mac shows the shipped sentence and cannot drift from it. Hoisted out of
    // the `ViewBuilder` below because a construction this size inline is how a
    // body stops type-checking in reasonable time.
    let paidLine = eventLine(
        ConversationEvent(
            id: "ev-paid",
            conversation_id: "c1",
            actor_user_id: nil,
            type: "payment_paid",
            payload: .object([
                "payment_request_id": .string("pr1"),
                "amount_cents": .number(25_000),
                "currency": .string("usd"),
                "description": .string("Deposit"),
            ]),
            created_at: "2026-07-15T15:12:00Z"
        ),
        memberNames: [:],
        contactName: "Marco Alvarez"
    )
    return ScrollView {
        VStack(spacing: 0) {
            PinnedStack(
                conversationId: "preview",
                pinned: [
                    previewMessage(
                        id: "m0",
                        direction: MessageDirection.inbound,
                        body: "Gate code is 4482",
                        status: MessageStatus.received
                    ),
                ],
                onJump: { _ in }
            )
            DayDividerLine(label: "Today")
            MessageBubble(
                message: previewMessage(
                    id: "m1",
                    direction: MessageDirection.inbound,
                    body: "Can you come by Tuesday morning?",
                    status: MessageStatus.received
                ),
                authorName: nil,
                doneByName: nil,
                onOpenFile: { _ in },
                mintAttachmentUrl: { _, _ in "" },
                actions: actions
            )
            MessageBubble(
                message: previewMessage(
                    id: "m2",
                    direction: MessageDirection.outbound,
                    body: "Tuesday at 9 works. See you then!",
                    status: MessageStatus.delivered
                ),
                authorName: nil,
                doneByName: nil,
                onOpenFile: { _ in },
                mintAttachmentUrl: { _, _ in "" },
                actions: actions
            )
            MessageBubble(
                message: previewMessage(
                    id: "m3",
                    direction: MessageDirection.note,
                    body: "Bring the long ladder. The gutter run is 30 ft.",
                    status: nil
                ),
                authorName: "Dana Fields",
                doneByName: nil,
                onOpenFile: { _ in },
                mintAttachmentUrl: { _, _ in "" },
                actions: actions
            )
            EventLine(text: "Dana Fields moved this to Waiting", timeIso: "2026-07-15T15:10:00Z")
            EventLine(text: paidLine, timeIso: "2026-07-15T15:12:00Z")
        }
    }
}
