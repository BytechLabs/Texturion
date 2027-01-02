import Foundation
import Observation

/// One-shot toast payload (id makes repeats re-fire the effect).
struct ThreadNotice: Identifiable, Sendable {
    let id: Int64
    let text: String
    var actionLabel: String?
    var action: (@MainActor () -> Void)?
    /// #710: a delete notice's second action, "View Trash". Nil on every other notice.
    var trashLabel: String?

    /// The same notice, with one more thing to say.
    func adding(_ words: String) -> ThreadNotice {
        ThreadNotice(id: id, text: "\(text) \(words)", actionLabel: actionLabel, action: action, trashLabel: trashLabel)
    }
}

extension ApiError {
    var scheduleQuietHoursOutcome: ScheduleOutcome {
        let hour = messageVars["hour"].flatMap(Int.init).flatMap { (0...23).contains($0) ? $0 : nil }
        return .needsQuietHoursConfirm(localHour: hour)
    }
}

/// State + mutations for one conversation thread, mirroring the Android
/// ThreadController 1:1. Realtime payloads are treated as ID-only routing
/// hints — every update refetches through the authed API.
@MainActor
@Observable
final class ThreadController {
    let conversationId: String
    let repo: MessagingRepository

    private let meApi: MeApi
    /// Ticks a task or the message it came from, and keeps the tick when there is no signal (D226).
    typealias TickTask = @MainActor (_ taskId: String?, _ messageId: String?, _ done: Bool) async throws -> Void
    private let tickTask: TickTask
    /// The contact-field writes reuse the contacts feature's tested mutation
    /// (explicit-null clears) rather than growing a duplicate here.
    private let contacts: ContactMutations
    let companyId: String
    /// Read by the make-a-task sheet so a new task defaults to its creator.
    let meUserId: String

    private(set) var load: LoadState<Void> = .loading
    /// Structural error code of a failed initial load (drives the honest 404).
    private(set) var loadErrorCode: String?
    private(set) var conversation: ConversationDetail?
    private(set) var messages: [Message] = []
    private(set) var messagesCursor: String?
    private(set) var allMessagesLoaded = false
    private(set) var loadingOlder = false
    /// #718: the cursor toward newer messages. Non-nil only while the loaded
    /// window was opened around a message and ends below the newest one; nil
    /// means the list reaches the newest message, as it always did.
    private(set) var newerCursor: String?
    private(set) var loadingNewer = false
    /// The loaded window stops short of the newest message.
    var awayFromNewest: Bool { newerCursor != nil }
    private(set) var events: [ConversationEvent] = []
    private(set) var pinnedMessages: [Message] = []
    /// #716: the message the composer's catch-up hint was last answered for.
    private(set) var catchUpAnsweredId: String?
    private(set) var pendingSends: [PendingSend] = []
    /// The ids of notes whose files are still uploading.
    private(set) var notesGettingFiles: Set<String> = []
    /// #691: this conversation was deleted from here. The thread swaps to a
    /// "moved to the Trash" pane with an Undo instead of vanishing, because the
    /// screen that could have held the toast is the one being left.
    private(set) var conversationDeleted = false

    /// #247: the catch-up, and whether anybody has asked for one yet.
    ///
    /// Starts `.idle` on every open, deliberately. The server caches against the
    /// thread's last message id, so re-opening an unchanged thread costs
    /// nothing anyway — and a card that reappeared already-expanded would show a
    /// catch-up written before the three messages that arrived since, which is
    /// the manufactured false memory #247 warns about.
    ///
    /// It starts on `.unknown` rather than on an empty standing, which are not
    /// the same claim: nobody has told this thread anything about the carrier
    /// yet, and "they have not opted out" is a sentence only an answer earns.
    private(set) var catchUp: ThreadCatchUpState = .idle(.unknown)
    /// One outcome per catch-up, not per tap.
    ///
    /// A person who checks three cited lines used ONE catch-up and spent one
    /// unit; three `used` reports against a single ledger row would make the
    /// number say something that is not true.
    @ObservationIgnored private var catchUpOutcomeReported = false

    /// #233: texts written for this thread that have not gone yet.
    ///
    /// Kept OUT of ``messages`` on purpose. A scheduled message has no delivery
    /// status and may never become a message at all, so anything that reads the
    /// timeline must not be able to see one — showing an unsent message as sent
    /// is the worst failure this feature has.
    private(set) var scheduled: [ScheduledMessage] = []
    /// The text this reader has just put off. It comes into view, and is read out.
    private(set) var justScheduled: ScheduledMessage?
    @ObservationIgnored private var scheduleAttempt: (body: String, media: [String], sendAt: String, key: String)?

    private let outbox: Outbox
    private let requestOutboxFlush: () -> Void

    private(set) var members: [Member] = []
    private(set) var contact: Contact?
    var threadOptedOut: Bool? { conversation?.opted_out ?? contact?.opted_out }
    var threadOptOutSource: String? {
        conversation?.opted_out != nil ? conversation?.opt_out_source : contact?.opt_out_source
    }
    /// #696: this thread's number on the block list, or nil when it is not.
    private(set) var blockedSender: BlockedSender?
    private var checkedSenderPhone: String?
    @ObservationIgnored private var blockedSenderRevision = 0
    private(set) var company: CompanyView?
    private(set) var usage: Usage?
    private(set) var notice: ThreadNotice?

    /// Bumps when an inbound message lands while this thread is open.
    private(set) var newInboundTick = 0

    /// #607: bumps when a payment on THIS thread is paid, refunded or disputed.
    ///
    /// A TICK RATHER THAN THE PAYMENT ITSELF. The strip above the composer is
    /// `ThreadPaymentsHost` and it owns the list it renders; a copy of that list
    /// here would be a second answer to "what is this thread owed", and the one
    /// nobody refetched would be the one on screen. So this carries no payment
    /// state at all — it is the routing hint, forwarded, and the pane turns it
    /// into one refetch of the list it already reads.
    ///
    /// Read by `ThreadView`, which passes it into the pane. Nothing else may
    /// read it: a second consumer would make this a general-purpose "payments
    /// changed" bus, and a bus is what stops anybody being able to say which
    /// screen a broadcast reaches.
    private(set) var paymentChangedTick = 0
    /// Goes up when a quote changes, or what is left to ask for about one.
    private(set) var quoteChangedTick = 0

    /// Goes up when a text here failed, or went out after all: a quote or a payment request may have been in it.
    private(set) var deliveryTick = 0

    /// Goes up when a task of this conversation changes: a booked one ends its quote's offer to book it.
    private(set) var taskChangedTick = 0

    // MARK: Contact-panel state — loaded lazily when the sheet opens.

    /// Prior conversations with this contact (current thread excluded).
    private(set) var otherConversations: LoadState<[ConversationListItem]>?

    /// The conversation's tasks, open and done.
    private(set) var conversationTasks: LoadState<[TaskItem]>?

    /// Times this customer was offered for them (D277).
    private(set) var offers: [VisitOffer] = []
    private(set) var isBookingPicked = false

    private var loadedNotes: [Message] = []

    /// The crew's notes, newest first, whether or not the texts go back that far.
    var notes: [Message] {
        var seen = Set<String>()
        return (messages.filter { $0.direction == MessageDirection.note } + loadedNotes)
            .filter { seen.insert($0.id).inserted }
            .sorted { $0.created_at > $1.created_at }
    }

    /// When this member last had it open before now, so what was new then stays new until they leave.
    private(set) var seenUntil: String?
    @ObservationIgnored private var opened = false

    private(set) var eventsExhausted = false
    private(set) var loadingEvents = false
    @ObservationIgnored private var eventsCursor: String?
    @ObservationIgnored private var started = false
    @ObservationIgnored private var noticeSeq: Int64 = 0
    @ObservationIgnored private var convRefreshTask: Task<Void, Never>?

    init(
        repo: MessagingRepository,
        meApi: MeApi,
        contacts: ContactMutations,
        companyId: String,
        conversationId: String,
        meUserId: String,
        tickTask: @escaping TickTask,
        outbox: Outbox = Outbox(),
        requestOutboxFlush: @escaping () -> Void = {}
    ) {
        self.repo = repo
        self.meApi = meApi
        self.tickTask = tickTask
        self.contacts = contacts
        self.companyId = companyId
        self.conversationId = conversationId
        self.meUserId = meUserId
        self.outbox = outbox
        self.requestOutboxFlush = requestOutboxFlush
        self.catchUpAnsweredId = CatchUpAnswerStore.read(conversationId)
    }

    var newestMessageId: String? {
        messages.first?.id
    }

    /// Mint a signed attachment URL — per view, never cached.
    ///
    /// #240: the default is the PREVIEW, which is what a thread bubble renders.
    /// `variant: "original"` is for opening or handing the file to another app.
    func mintAttachmentUrl(
        _ attachmentId: String,
        variant: String = "preview"
    ) async throws -> String {
        try await repo.attachmentUrl(
            companyId: companyId,
            attachmentId: attachmentId,
            variant: variant
        ).url
    }

    /// #228 — the language this member reads, for the sentences below.
    ///
    /// Read from the store rather than passed in at construction, the same way
    /// `AuthScreens` does: this object is built inside a `.task` before any of
    /// its words are drawn, and a member who changes their language would
    /// otherwise be stuck with whatever was current when they opened the
    /// thread.
    private var locale: String { UiLocaleStore.shared.resolved }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(locale, key, vars)
    }

    private func notify(
        _ text: String,
        actionLabel: String? = nil,
        trashLabel: String? = nil,
        action: (@MainActor () -> Void)? = nil
    ) {
        noticeSeq += 1
        notice = ThreadNotice(
            id: noticeSeq,
            text: text,
            actionLabel: actionLabel,
            action: action,
            trashLabel: trashLabel
        )
    }

    /// A change the product can put back: one Undo (`Toast.undoable`).
    private func notifyUndoable(
        _ text: String,
        trashLabel: String? = nil,
        undo: @escaping @MainActor () -> Void
    ) {
        noticeSeq += 1
        notice = Toast.undoable(
            id: noticeSeq,
            text: text,
            locale: locale,
            trashLabel: trashLabel,
            undo: undo
        )
    }

    /// Work they said yes to got a day or was finished, or that was taken back.
    func workChanged() {
        taskChangedTick += 1
        Task { await self.refreshTasks() }
    }

    /// Times went out to the customer in a text of its own, which isn't in the transcript yet.
    func offered(_ news: String) {
        taskChangedTick += 1
        refreshAfterReconnect()
        notify(news)
    }

    func bookPicked(_ offer: VisitOffer) {
        guard !isBookingPicked else { return }
        isBookingPicked = true
        Task {
            do {
                let booked = try await offersApi.book(offer.id)
                let texts = booked.offers ?? []
                AskToText.shared.changed(tasks: [booked.task_id], offers: texts, api: repo.api, companyId: companyId)
                if texts.isEmpty { notify(t("contactsTasks.offerBooked")) }
            } catch {
                notify(error.userMessage)
            }
            taskChangedTick += 1
            // The button stays off until the conversation says how it ended.
            await refreshTasks()
            isBookingPicked = false
        }
    }

    private var offersApi: VisitOffersApi { VisitOffersApi(api: repo.api, companyId: companyId) }

    /// UI-originated notices (copy confirmations, picker rejections) ride the
    /// same toast channel as controller notices.
    func notifyExternally(
        _ text: String,
        actionLabel: String? = nil,
        action: (@MainActor () -> Void)? = nil
    ) {
        notify(text, actionLabel: actionLabel, action: action)
    }

    func markCopied() {
        notify(t("thread.copied"))
    }

    // MARK: - Loading

    func start() {
        if started { return }
        started = true
        Task { await initialLoad() }
    }

    func retryInitialLoad() {
        Task { await initialLoad() }
    }

    private func initialLoad() async {
        load = .loading
        loadErrorCode = nil
        if let cached: ConversationDetail = await repo.api.cachedGet(
            "/v1/conversations/\(conversationId)", companyId: companyId
        ), !Task.isCancelled {
            showInitialDetail(cached)
        }
        let detail: ConversationDetail
        do {
            detail = try await repo.detail(companyId: companyId, conversationId: conversationId)
        } catch is CancellationError {
            return
        } catch {
            loadErrorCode = (error as? ApiError)?.code
            if (error as? ApiError)?.invalidatesOfflineReads == true {
                conversation = nil
                messages = []
                messagesCursor = nil
            }
            load = .failed(error.userMessage)
            return
        }
        if !opened {
            seenUntil = detail.last_read_at
            opened = true
        }
        showInitialDetail(detail)
        markRead()

        restoreQueued()

        // Secondary loads — quiet failures; they gate niceties, not the thread.
        Task { try? await self.refreshEvents() }
        Task { try? await self.refreshPinned() }
        Task { await self.refreshTasks() }
        Task { try? await self.refreshNotes() }
        Task {
            if let page = try? await self.repo.members(companyId: self.companyId) {
                self.members = page.data
            }
        }
        Task { try? await self.refreshContact() }
        Task {
            if let me = try? await self.meApi.me(companyId: self.companyId) {
                self.company = me.company
            }
        }
        Task {
            if let usage = try? await self.repo.usage(companyId: self.companyId) {
                self.usage = usage
            }
        }
        Task { try? await self.refreshScheduled() }
        Task { try? await self.refreshBlocked() }
    }

    private func showInitialDetail(_ detail: ConversationDetail) {
        conversation = detail
        messages = detail.messages.data
        messagesCursor = detail.messages.next_cursor
        allMessagesLoaded = detail.messages.next_cursor == nil
        load = .ready(())
    }

    private var threadPhone: String? {
        contact?.phone_e164 ?? conversation?.contact.phone_e164
    }

    var canLinkMessagePhones: Bool {
        checkedSenderPhone != nil && checkedSenderPhone == threadPhone && blockedSender == nil
    }

    private func refreshBlocked() async throws {
        guard let phone = threadPhone else { return }
        let revision = blockedSenderRevision
        let sender = try await repo.blockedSenders(companyId: companyId, phoneE164: phone)
            .first { $0.phone_e164 == phone }
        guard revision == blockedSenderRevision else { return }
        blockedSender = sender
        checkedSenderPhone = phone
    }

    /// #696: future texts and calls from this number go straight to spam.
    func blockNumber() {
        guard let phone = threadPhone else { return }
        Task {
            do {
                blockedSender = try await repo.blockSender(
                    companyId: companyId,
                    phoneE164: phone
                )
                blockedSenderRevision += 1
                checkedSenderPhone = phone
                notify(t("thread.numberBlocked"))
            } catch {
                notify(error.userMessage)
            }
        }
    }

    /// #694: mute for `duration` ("1h", "8h", "1w" or "forever").
    func mute(_ duration: String) {
        Task {
            do {
                let state = try await repo.muteConversation(
                    companyId: companyId,
                    conversationId: conversationId,
                    duration: duration
                )
                conversation?.muted = state.muted
                conversation?.muted_until = state.muted_until
                conversation?.followed = state.followed
                notify(t("thread.mutedToast"))
            } catch {
                notify(error.userMessage)
            }
        }
    }

    func unmute() {
        Task {
            do {
                try await repo.unmuteConversation(
                    companyId: companyId,
                    conversationId: conversationId
                )
                conversation?.muted = false
                conversation?.muted_until = nil
                notify(t("thread.unmutedToast"))
            } catch {
                notify(error.userMessage)
            }
        }
    }

    func setFollowed(_ follow: Bool) {
        Task {
            do {
                try await repo.setFollowing(
                    companyId: companyId,
                    conversationId: conversationId,
                    follow: follow
                )
                conversation?.followed = follow
                notify(t(follow ? "thread.followedToast" : "thread.unfollowedToast"))
            } catch {
                notify(error.userMessage)
            }
        }
    }

    func unblockNumber() {
        guard let blocked = blockedSender else { return }
        Task {
            do {
                try await repo.unblockSender(companyId: companyId, id: blocked.id)
                blockedSender = nil
                blockedSenderRevision += 1
                checkedSenderPhone = blocked.phone_e164
                notify(t("thread.numberUnblocked"))
            } catch {
                notify(error.userMessage)
            }
        }
    }

    // MARK: - #233 send later

    /// What this thread still has queued.
    ///
    /// Live rows only — the finished ones are history, and the strip is about
    /// what is coming. Re-read after every inbound, because the server HOLDS a
    /// scheduled message the moment the customer replies, and a screen still
    /// saying "Sending Tue, 8:00 AM" would be telling the crew something that
    /// stopped being true.
    func refreshScheduled() async throws {
        scheduled = try await repo.scheduledMessages(
            companyId: companyId,
            conversationId: conversationId
        ).scheduled_messages
    }

    /// Queue `body` for `sendAtISO`.
    ///
    /// Returns what the API said rather than notifying and swallowing it,
    /// because a quiet-hours 409 is a QUESTION: the composer has to be able to
    /// ask it and retry with the flag, which is #225 ask 2 — warned, never
    /// blocked. Everything else is reported here in the API's own words.
    func scheduleSend(
        body: String,
        sendAtISO: String,
        quietHoursConfirmed: Bool,
        media: [OutboundMedia] = []
    ) async -> ScheduleOutcome {
        let files = media.map(\.base64)
        if scheduleAttempt?.body != body || scheduleAttempt?.media != files || scheduleAttempt?.sendAt != sendAtISO {
            scheduleAttempt = (body, files, sendAtISO, UUID().uuidString)
        }
        let key = scheduleAttempt?.key
        do {
            let row = try await repo.scheduleMessage(
                companyId: companyId,
                conversationId: conversationId,
                body: body,
                sendAtISO: sendAtISO,
                quietHoursConfirmed: quietHoursConfirmed,
                idempotencyKey: key,
                media: media
            )
            if scheduleAttempt?.key == key { scheduleAttempt = nil }
            try? await refreshScheduled()
            justScheduled = row
            return .scheduled
        } catch let error as ApiError
            where error.code == ApiErrorCode.quietHoursConfirmationRequired {
            return error.scheduleQuietHoursOutcome
        } catch {
            notify(error.userMessage)
            return .failed
        }
    }

    func updateScheduled(id: String, change: ScheduledTextChange) async -> ScheduleOutcome {
        do {
            _ = try await repo.changeScheduledMessage(companyId: companyId, id: id, change)
            try? await refreshScheduled()
            AskToText.shared.settled([id])
            return .scheduled
        } catch let error as ApiError
            where error.code == ApiErrorCode.quietHoursConfirmationRequired {
            return error.scheduleQuietHoursOutcome
        } catch {
            try? await refreshScheduled()
            notify(AppStrings.translate(locale, "thread.scheduledUpdateFailed"))
            return .failed
        }
    }

    /// Say yes to a text that nobody has sent yet. The server picks the hour.
    func sendOffered(_ id: String) async {
        do {
            _ = try await repo.sendOffered(companyId: companyId, [OfferedText(id: id)])
            AskToText.shared.settled([id])
        } catch {
            notify(AppStrings.translate(locale, "contactsTasks.askTextFailed"))
        }
        try? await refreshScheduled()
    }

    /// Call one off.
    ///
    /// Removed from the strip before the round trip, then reconciled.
    /// Cancelling something that has not gone is reversible in the only sense
    /// that matters — you can schedule it again — so it confirms rather than
    /// asking.
    func cancelScheduled(_ id: String) {
        let before = scheduled
        scheduled = before.filter { $0.id != id }
        Task {
            do {
                let receipt = try await repo.cancelScheduledWithReceipt(companyId: companyId, id: id)
                notifyUndoable(ScheduledSend.copyLine("canceled_confirmation", locale: locale)) {
                    Task { await self.restoreScheduled(id, canceledAt: receipt.canceled_at) }
                }
                AskToText.shared.settled([id])
                try? await refreshScheduled()
            } catch {
                // It is still queued. Putting it back is the only honest state:
                // a row that vanished from the strip while still being due to
                // send is the silent disappearance DECISIONS.md rules out.
                scheduled = before
                notify(error.userMessage)
            }
        }
    }

    private func restoreScheduled(_ id: String, canceledAt: String) async {
        do {
            try await repo.restoreScheduledMessage(companyId: companyId, id: id, canceledAt: canceledAt)
        } catch {
            notify(AppStrings.translate(locale, "thread.scheduledRestoreFailed"))
        }
        try? await refreshScheduled()
    }

    /// #244 — "I have this."
    ///
    /// Clears the banner before the round trip: the value of tapping it is that
    /// everybody else stops assuming somebody will, and a strip that lingers
    /// while a request is in flight is the same ambiguity for another second.
    /// Put back on failure — a banner that vanished while the alert was still
    /// open would be worse than one that never appeared.
    func acknowledgeAlert(_ alertId: String) {
        let before = conversation
        conversation?.open_alert = nil
        Task {
            do {
                let result = try await repo.acknowledgeAlert(
                    companyId: companyId,
                    alertId: alertId
                )
                notify(
                    result.outcome == "already_acknowledged"
                        ? OnCall.alertTakenLine(t("domain.onCallSomebodyElse"), locale: locale)
                        : AppStrings.translate(locale, OnCall.bannerYoursKey)
                )
            } catch {
                conversation = before
                notify(error.userMessage)
            }
        }
    }

    func loadOlderMessages() {
        guard let cursor = messagesCursor, !loadingOlder else { return }
        loadingOlder = true
        Task {
            do {
                let page = try await repo.messages(
                    companyId: companyId,
                    conversationId: conversationId,
                    cursor: cursor
                )
                messages = appendPage(messages, page.data) { $0.id }
                messagesCursor = page.next_cursor
                if page.next_cursor == nil { allMessagesLoaded = true }
                try? await ensureEventsCoverMessages()
            } catch {
                notify(error.userMessage)
            }
            loadingOlder = false
        }
    }

    private func refreshMessagesFirstPage() async throws {
        // Merging the newest page into a window that stops short of it would
        // leave a gap; the reader pages down, or jumps to the latest.
        if awayFromNewest { return }
        let page = try await repo.messages(companyId: companyId, conversationId: conversationId)
        messages = mergeMessagesFirstPage(messages, page.data)
        if messagesCursor == nil, page.next_cursor != nil, !allMessagesLoaded {
            messagesCursor = page.next_cursor
        }
    }

    /// Re-walk the pages the user already loaded (bounded) so a done/pin toggle
    /// on a deep-history message lands without trusting the broadcast payload.
    private func refetchLoadedWindow() async throws {
        if awayFromNewest { return }
        let target = messages.count
        var acc: [Message] = []
        var cursor: String?
        var pages = 0
        repeat {
            let page = try await repo.messages(
                companyId: companyId,
                conversationId: conversationId,
                cursor: cursor
            )
            acc = appendPage(acc, page.data) { $0.id }
            cursor = page.next_cursor
            pages += 1
        } while cursor != nil && acc.count < target && pages < 12
        messages = acc
        messagesCursor = cursor
        allMessagesLoaded = cursor == nil
    }

    private func refreshEvents() async throws {
        let page = try await repo.events(companyId: companyId, conversationId: conversationId)
        events = mergeFirstPage(events, page.data, idOf: { $0.id }, sortKey: { $0.created_at })
        if eventsCursor == nil, !eventsExhausted {
            eventsCursor = page.next_cursor
            eventsExhausted = page.next_cursor == nil
        }
        try await ensureEventsCoverMessages()
    }

    /// Events interleave only once message history is at least as deep, so keep
    /// paging the audit trail until it covers the oldest loaded message.
    private func ensureEventsCoverMessages() async throws {
        guard let oldestMessageAt = messages.last?.created_at else { return }
        var guardCount = 0
        while !eventsExhausted, guardCount < 6 {
            if let oldestEventAt = events.last?.created_at, oldestEventAt <= oldestMessageAt {
                return
            }
            let page = try await repo.events(
                companyId: companyId,
                conversationId: conversationId,
                cursor: eventsCursor
            )
            events = appendPage(events, page.data) { $0.id }
            eventsCursor = page.next_cursor
            if page.next_cursor == nil {
                eventsExhausted = true
                return
            }
            guardCount += 1
        }
    }

    /// An older page of what happened, for its list.
    func loadOlderEvents() {
        if eventsExhausted || loadingEvents { return }
        loadingEvents = true
        Task {
            defer { loadingEvents = false }
            do {
                let page = try await repo.events(
                    companyId: companyId,
                    conversationId: conversationId,
                    cursor: eventsCursor
                )
                events = appendPage(events, page.data) { $0.id }
                eventsCursor = page.next_cursor
                eventsExhausted = page.next_cursor == nil
            } catch {
                notify(error.userMessage)
            }
        }
    }

    private func refreshNotes() async throws {
        loadedNotes = try await repo.notes(companyId: companyId, conversationId: conversationId).data
    }

    func retryTasks() {
        Task { await refreshTasks() }
    }

    private func hasTaskFrom(_ messageId: String) -> Bool {
        guard case .ready(let rows)? = conversationTasks else { return false }
        return rows.contains { $0.message_id == messageId }
    }

    private func refreshTasks() async {
        async let offered = try? offersApi.offers(conversationId: conversationId)
        do {
            conversationTasks = .ready(
                try await repo.conversationTasks(companyId: companyId, conversationId: conversationId).data
            )
        } catch {
            // What was read before is still the best there is to show.
            if case .ready? = conversationTasks {} else { conversationTasks = .failed(error.userMessage) }
        }
        if let offered = await offered { offers = offered }
    }

    private func refreshPinned() async throws {
        pinnedMessages = try await repo.pinnedMessages(
            companyId: companyId,
            conversationId: conversationId
        ).data
    }

    private func refreshConversationDetail() async throws {
        let detail = try await repo.detail(companyId: companyId, conversationId: conversationId)
        conversation = detail
        messages = mergeMessagesFirstPage(messages, detail.messages.data)
    }

    private func refreshContact() async throws {
        guard let contactId = conversation?.contact_id else { return }
        contact = try await repo.contact(companyId: companyId, contactId: contactId)
    }

    /// Whether a text can go: the opt-out, the subscription and this month's use.
    func refreshGates() {
        Task { try? await self.refreshContact() }
        Task {
            if let me = try? await self.meApi.me(companyId: self.companyId) {
                self.company = me.company
            }
        }
        Task {
            if let usage = try? await self.repo.usage(companyId: self.companyId) {
                self.usage = usage
            }
        }
    }

    /// Reconnect / foreground resync (SPEC §8). MERGE a fresh page 1 — healing a
    /// message a missed/dropped broadcast never delivered — while KEEPING the
    /// pages the user scrolled back to. `.resyncOnForeground` makes this frequent
    /// (an incoming call, the camera, the app switcher), so a page-1 *replace*
    /// would drop loaded history on every foreground; this is the SAME merge the
    /// realtime message path uses (`refreshMessagesFirstPage`). Events/pinned/
    /// contact still refetch as before.
    func refreshAfterReconnect() {
        Task {
            if let detail = try? await repo.detail(
                companyId: companyId,
                conversationId: conversationId
            ) {
                conversation = detail
                if !awayFromNewest {
                    messages = mergeMessagesFirstPage(messages, detail.messages.data)
                    // Only re-open pagination if we hadn't scrolled yet; a
                    // scrolled-back thread keeps its deeper cursor + loaded flag.
                    if messagesCursor == nil, detail.messages.next_cursor != nil, !allMessagesLoaded {
                        messagesCursor = detail.messages.next_cursor
                    }
                }
            }
            if let page = try? await repo.events(
                companyId: companyId,
                conversationId: conversationId
            ) {
                events = page.data
                eventsCursor = page.next_cursor
                eventsExhausted = page.next_cursor == nil
            }
            try? await refreshPinned()
            await refreshTasks()
            try? await refreshNotes()
            refreshGates()
            try? await refreshBlocked()
            if !scheduled.isEmpty { try? await refreshScheduled() }
        }
    }

    // MARK: - Realtime

    private func payloadString(_ event: RealtimeEvent, _ key: String) -> String? {
        event.payload[key]?.stringValue
    }

    /// A burst of changes, to its status, tags or customer, is one reading of the conversation.
    private func refreshDetailSoon() {
        convRefreshTask?.cancel()
        convRefreshTask = Task {
            try? await Task.sleep(for: .milliseconds(250))
            if Task.isCancelled { return }
            try? await self.refreshConversationDetail()
            try? await self.refreshEvents()
            try? await self.refreshPinned()
            try? await self.refreshContact()
        }
    }

    func onRealtime(_ event: RealtimeEvent) {
        switch event.event {
        case "message.created":
            guard payloadString(event, "conversation_id") == conversationId else { return }
            let direction = payloadString(event, "direction")
            Task {
                try? await self.refreshMessagesFirstPage()
                if direction == MessageDirection.inbound { self.newInboundTick += 1 }
                if direction == MessageDirection.note { try? await self.refreshNotes() }
                if direction == MessageDirection.inbound
                    || (direction == MessageDirection.outbound && !self.scheduled.isEmpty) {
                    try? await self.refreshScheduled()
                }
                self.markRead()
            }

        case "message.status":
            guard let id = payloadString(event, "message_id") else { return }
            let payloadKeys = event.payload.objectValue?.keys.map { $0 } ?? []
            // A task made from a text is done when its text is.
            if payloadKeys.contains("done_at"), hasTaskFrom(id) { workChanged() }
            let index = messages.firstIndex { $0.id == id } ?? -1
            let inPinned = pinnedMessages.contains { $0.id == id }
            if index < 0, !inPinned { return }
            let deep = index >= 50 || (index < 0 && inPinned)
            let hadFailed = hasFailed(id)
            Task {
                do {
                    if deep {
                        try await self.refetchLoadedWindow()
                    } else {
                        try await self.refreshMessagesFirstPage()
                    }
                    if self.hasFailed(id) != hadFailed { self.deliveryTick += 1 }
                    // Key PRESENCE routes the extra refetches; values are
                    // never trusted — the API rows are.
                    if payloadKeys.contains("pinned_at") { try await self.refreshPinned() }
                    if payloadKeys.contains("done_at") { try await self.refreshEvents() }
                } catch {
                    // Quiet — the next broadcast or reconnect catches up.
                }
            }

        case "conversation.updated":
            if payloadString(event, "conversation_id") == conversationId { refreshDetailSoon() }

        case "contact.changed":
            if event.changesContact(conversation?.contact_id) { refreshDetailSoon() }

        case "task.changed":
            let changed = payloadString(event, "conversation_id")
            guard changed == conversationId else {
                // The customer's tasks from outside this conversation are in its list too.
                if changed == nil { Task { await self.refreshTasks() } }
                return
            }
            taskChangedTick += 1
            Task { await self.refreshTasks() }
            Task {
                try? await self.refreshMessagesFirstPage()
                try? await self.refreshEvents()
            }

        // #607 — the card cleared, and the crew hears it while they are still
        // standing in the driveway. Stripe tells the server, the server writes a
        // `payment_paid` row into `conversation_events`, and (since
        // 20260813110000) the database broadcasts that row. Before it, "Paid"
        // appeared on the NEXT FETCH: opening the thread again, some other
        // mutation, or coming back to the app.
        //
        // TWO THINGS MOVE, because a settled payment shows in two places on this
        // screen. The strip above the composer is one — `paymentChangedTick` is
        // how it hears, since `ThreadPaymentsHost` owns that list. The timeline
        // is the other: the same insert wrote an audit row, and `refreshEvents`
        // is exactly what `task.changed` above does for the same reason.
        //
        // The timeline half only started being worth its round trip in round
        // two. Until #607 A3 that row rendered through `humanizedEventType` as
        // "Payment paid" — a column value with the underscore taken out, no
        // amount, no context — while web rendered no row for it at all. All
        // three clients now narrate the five payment types in the same words
        // (`paymentEventLine`), which is what makes this refetch a fact arriving
        // rather than a label being redrawn.
        //
        // Refunds and disputes ride this event too and want precisely the same
        // two refreshes — which is why the arm keys on the event and not on the
        // `type` discriminator inside it. Nothing here reads that value: the
        // strip renders each row's own state from the API, so branching on the
        // payload would be this client deciding a question the row answers.
        //
        // `payment_request_id` is in the payload and is deliberately unused.
        // There is no route that reads ONE request — the strip renders the list
        // from `GET /v1/conversations/:id/payment-requests` — so the id would
        // only be a value to get wrong. ID-only hint, one list refetch,
        // authorization left on the server: SPEC §8, same as every arm above.
        case "payment.updated":
            guard payloadString(event, "conversation_id") == conversationId else { return }
            // Bumped SYNCHRONOUSLY, ahead of the refetch it triggers. The pane's
            // reload and this refetch are independent reads of two different
            // routes, and neither waits on the other.
            paymentChangedTick += 1
            // And what is left to ask for on finished work.
            quoteChangedTick += 1
            Task { try? await self.refreshEvents() }

        case "quote.updated":
            guard payloadString(event, "conversation_id") == conversationId else { return }
            quoteChangedTick += 1
            Task { try? await self.refreshEvents() }

        default:
            break
        }
    }

    // MARK: - Read receipts

    func markRead() {
        // Reading it first would lose what was new when it was opened.
        guard opened else { return }
        Task {
            try? await repo.markRead(companyId: companyId, conversationId: conversationId)
        }
    }

    /// #712: leave the thread unread. The caller then leaves it, so it is not read again at once.
    func markUnread() {
        Task {
            try? await repo.markUnread(companyId: companyId, conversationId: conversationId)
        }
    }

    // MARK: - Sending

    @discardableResult
    func sendText(
        body: String,
        photos: [StagedPhoto],
        templateId: String? = nil,
        templateEdited: Bool = false
    ) -> Bool {
        let row = QueuedSend(
            localId: UUID().uuidString,
            companyId: companyId,
            conversationId: conversationId,
            body: body,
            createdAt: ISO8601DateFormatter().string(from: Date()),
            ownerUserId: meUserId,
            templateId: templateId,
            templateEdited: templateEdited
        )
        let media = photos.map { OutboxMediaBytes(contentType: $0.contentType, bytes: $0.bytes) }
        guard outbox.enqueue(row, media: media) else {
            notify(AppStrings.translate(UiLocaleStore.shared.resolved, "thread.outboxCannotSave"))
            return false
        }
        requestOutboxFlush()
        return true
    }

    // MARK: - #234 outbox

    /// Paint the durable queue for this thread back into the timeline.
    private func restoreQueued() {
        updateQueuedRows(outbox.all())
    }

    func updateQueuedRows(_ rows: [QueuedSend]) {
        let mine = rows.filter { row in
            row.companyId == companyId && row.conversationId == conversationId && row.what != .done &&
                (row.ownerUserId == nil || row.ownerUserId == meUserId)
        }
        // A note already in the thread shows its own files arriving.
        let arriving = Set(mine.filter(\.isAddingFiles).compactMap(\.savedNoteId))
        let hasArrived = !notesGettingFiles.subtracting(arriving).isEmpty
        notesGettingFiles = arriving
        let restored = mine.filter { !$0.isAddingFiles }.sorted { $0.createdAt < $1.createdAt }.map { row in
            PendingSend(
                localId: row.localId,
                body: row.body,
                mediaCount: row.media.count,
                createdAt: row.createdAt,
                idempotencyKey: row.localId,
                queued: !row.blocked,
                blockedReason: row.blocked ? row.lastError : nil,
                note: row.what == .note ? WaitingNote(row) : nil
            )
        }
        let known = Set(restored.map(\.localId))
        let delivered = pendingSends.contains { $0.queued && !known.contains($0.localId) }
        let alreadyBlocked = Set(pendingSends.filter { $0.blockedReason != nil }.map(\.localId))
        pendingSends = pendingSends.filter {
            !known.contains($0.localId) && !$0.queued && $0.blockedReason == nil
        } + restored
        if delivered || hasArrived { refreshAfterReconnect() }
        if restored.contains(where: { $0.blockedReason != nil && !alreadyBlocked.contains($0.localId) }) {
            refreshGates()
        }
    }

    /// Drop a queued message the person has decided against (#234).
    func discardQueued(_ localId: String) {
        outbox.remove(localId)
        pendingSends.removeAll { $0.localId == localId }
    }

    /// Try a blocked row again, because the person believes the reason is gone
    /// — the cap reset, the registration came back, or the message is old and
    /// they still want it sent. Clears the block so the next flush actually
    /// asks, rather than reporting the old answer.
    func retryQueued(_ localId: String) {
        guard outbox.release(localId) != nil else { return }
        restoreQueued()
        requestOutboxFlush()
    }

    /// Retry a failed row (server-side rules; retryable gate is in the UI).
    func retrySend(_ messageId: String) {
        Task {
            do {
                let sent = try await repo.retry(companyId: companyId, messageId: messageId)
                // One that carried a private link goes out as a new text, with a new link.
                if sent.id == messageId { replaceMessage(sent) } else { try await refreshMessagesFirstPage() }
                deliveryTick += 1
            } catch {
                if (error as? ApiError)?.code == ApiErrorCode.conflict {
                    // #263: SHOW THE SERVER'S SENTENCE, don't replace it. A 409
                    // used to mean one thing — a carrier-finalized row that is
                    // simply not retryable — and a fixed string was fine for it.
                    // It now also means "only 1 of your 3 photos was saved, write
                    // it again and re-attach them", which is actionable and which
                    // a hardcoded line silently threw away. Web has always shown
                    // the server message here; this is the parity fix. The
                    // refresh stays: both cases mean our copy of the row is
                    // behind.
                    notify(error.userMessage)
                    try? await refreshMessagesFirstPage()
                } else {
                    notify(error.userMessage)
                }
            }
        }
    }

    /// Who this member may name on a note here; the server owns the answer.
    func mentionableMembers() async -> [MentionableMember] {
        (try? await repo.mentionableMembers(
            companyId: companyId,
            conversationId: conversationId
        )) ?? []
    }

    /// The note and its files are kept on the phone first, so no signal loses neither (D226).
    func saveNote(
        body: String,
        files: [StagedFile],
        mentionUserIds: [String] = [],
        /// #294: before or after, for the photos arriving on this note.
        workPhase: String? = nil,
        onRestore: @escaping @MainActor () -> Void
    ) {
        var row = newNote(body)
        row.mentionUserIds = mentionUserIds
        row.workPhase = workPhase
        if !keep(row, files) { onRestore() }
    }

    /// Adds files to a note that is already saved.
    func addFiles(_ files: [StagedFile], toNote noteId: String) {
        if files.isEmpty { return }
        var row = newNote("")
        row.savedNoteId = noteId
        keep(row, files)
    }

    private func newNote(_ body: String) -> QueuedSend {
        QueuedSend(
            localId: UUID().uuidString,
            companyId: companyId,
            conversationId: conversationId,
            body: body,
            createdAt: ISO8601DateFormatter().string(from: Date()),
            ownerUserId: meUserId,
            kind: .note
        )
    }

    @discardableResult
    private func keep(_ row: QueuedSend, _ files: [StagedFile]) -> Bool {
        guard outbox.enqueue(row, media: files.map(\.forOutbox)) else {
            notify(t("thread.noteCannotKeep"))
            return false
        }
        files.forEach(discardStagedFile)
        updateQueuedRows(outbox.all())
        requestOutboxFlush()
        return true
    }

    func deleteFile(_ fileId: String) async {
        do {
            try await repo.deleteAttachment(companyId: companyId, attachmentId: fileId)
        } catch {
            notify(error.userMessage)
            return
        }
        guard var note = messages.first(where: { $0.attachments.contains { $0.id == fileId } }) else { return }
        note.attachments.removeAll { $0.id == fileId }
        replaceMessage(note)
    }

    // MARK: - Per-message facets

    private func hasFailed(_ messageId: String) -> Bool {
        messages.contains { $0.id == messageId && $0.status == MessageStatus.failed }
    }

    private func replaceMessage(_ updated: Message) {
        messages = messages.map { $0.id == updated.id ? updated : $0 }
        loadedNotes = loadedNotes.map { $0.id == updated.id ? updated : $0 }
        pinnedMessages = pinnedMessages.map { $0.id == updated.id ? updated : $0 }
    }

    /// New words for a note. Throws, so the sheet they were typed in can say so and keep them.
    func saveNote(_ note: Message, words: String) async throws {
        let saved = try await repo.editNote(companyId: companyId, messageId: note.id, body: words)
        var shown = messages.first { $0.id == note.id } ?? note
        shown.body = saved.body
        shown.edited_at = saved.edited_at
        replaceMessage(shown)
        try? await refreshEvents()
    }

    /// Optimistic done toggle with rollback.
    func toggleDone(_ message: Message) {
        let turningOn = message.done_at == nil
        let optimistic = message.replacingDone(
            doneAt: turningOn ? ISO8601DateFormatter().string(from: Date()) : nil,
            doneBy: turningOn ? meUserId : nil
        )
        replaceMessage(optimistic)
        Task {
            do {
                try await tickTask(nil, message.id, turningOn)
                if message.has_task { workChanged() }
                try? await refreshEvents()
            } catch {
                replaceMessage(message)
                notify(error.userMessage)
            }
        }
    }

    func togglePin(_ message: Message) {
        let pinning = message.pinned_at == nil
        Task {
            do {
                replaceMessage(
                    try await repo.setMessagePinned(
                        companyId: companyId,
                        messageId: message.id,
                        pinned: pinning
                    )
                )
                try await refreshPinned()
            } catch {
                notify(error.userMessage)
            }
        }
    }

    /// Marks the text a task was just made from.
    func becameTask(_ message: Message, _ task: TaskRowPatch) {
        retryTasks()
        replaceMessage(message.replacingPromotedTask(MessageTaskLink(id: task.id, title: task.title)))
    }

    // MARK: - #247 the catch-up

    /// Is this thread long enough, or forgotten for long enough, to be worth a
    /// catch-up?
    ///
    /// The identical rule the server applies before it reserves anything
    /// (`shouldOfferThreadSummary`), so the control is never on screen to answer
    /// "there was nothing to summarise". Computed from the LOADED page, which
    /// makes it a lower bound on a long paged thread — under-offering costs a
    /// scroll somebody was doing anyway, over-offering spends a unit to be told
    /// no.
    var catchUpOffer: ThreadCatchUpOffer {
        threadCatchUpOffer(for: messages)
    }

    /// #716: the newest customer-visible message somebody else sent. The hint
    /// comes back when it changes.
    var newestFromOthersId: String? {
        newestMessageIdFromOthers(messages, meUserId: meUserId)
    }

    /// #716: Recap or Not now was pressed. Hides the hint until a newer message
    /// from someone else arrives.
    func answerCatchUp() {
        guard let id = newestFromOthersId else { return }
        CatchUpAnswerStore.write(id, conversationId: conversationId)
        catchUpAnsweredId = id
    }

    /// #716: Recap, or the sheet's Catch me up. The same ask the card always made.
    func catchMeUp() {
        answerCatchUp()
        askForCatchUp()
    }

    /// One tap, one AI unit. Never automatic on open, and never on an inbound.
    ///
    /// A thread is the largest input this product hands a model, and a trigger
    /// that fired on new messages would make the spend scale with the CUSTOMER's
    /// behaviour rather than the crew's. Re-entrancy is refused for the same
    /// reason a re-roll is: every ask is real money.
    func askForCatchUp() {
        if catchUp.isLoading { return }
        // `asking()` rather than a `.loading` written here: the pending state
        // keeps the carrier standing the last answer carried. A STOP is not
        // Lou's to withdraw and does not stop being true while a second request
        // is in flight — see `ThreadCatchUpState`.
        catchUp = catchUp.asking()
        catchUpOutcomeReported = false
        Task {
            let answer = await repo.summarizeThread(
                companyId: companyId,
                conversationId: conversationId
            )
            // `answered(...)` for the same reason, one hop later and worse: an
            // ask that was rejected came back with no response to read a
            // standing from, and a phase assembled here out of one would state
            // that the carrier is fine — permanently, rather than for the length
            // of a request. See `ThreadCatchUpAnswer`.
            catchUp = catchUp.answered(answer)
        }
    }

    /// Put the card away. Nothing is re-fetched if it is asked for again within
    /// the same open thread — the server's cache answers for free.
    ///
    /// `putAway()` rather than a bare `.idle`, because this is the FIRST half of
    /// a re-ask on this client: a shown card has a Hide and no ask control, so
    /// every second request goes through here. Dropping the carrier standing at
    /// this hop would lose it before `asking()` ever ran.
    func hideCatchUp() {
        catchUp = catchUp.putAway()
    }

    /// #431/#247: somebody tapped a line through to the message it cites.
    ///
    /// The one observable outcome this feature has, and the reason it is the
    /// POSITIVE one: the citation that makes a catch-up safe was actually used.
    /// Reported once per catch-up (see `catchUpOutcomeReported`).
    func reportCatchUpOpened() {
        guard !catchUpOutcomeReported else { return }
        catchUpOutcomeReported = true
        reportAiOutcome(
            feature: AiOutcome.featureThreadSummary,
            outcome: AiOutcome.openedCitedMessage
        )
    }

    /// #431: record what a human did with one piece of AI output.
    ///
    /// Detached so it can never delay the create or send it describes, and the
    /// repository swallows every failure — losing an outcome costs a data point,
    /// interrupting somebody mid-job costs a job. Lives here rather than in the
    /// view so `companyId` stays private.
    func reportAiOutcome(feature: String, outcome: String) {
        Task { [repo, companyId] in
            await repo.reportAiOutcome(
                companyId: companyId,
                feature: feature,
                outcome: outcome
            )
        }
    }

    // MARK: - Conversation controls

    private func applyConversationRow(_ row: Conversation) {
        conversation = conversation?.applying(row)
    }

    func setStatus(_ status: String) {
        let before = conversation?.status
        Task {
            do {
                applyConversationRow(
                    try await repo.setStatus(
                        companyId: companyId,
                        conversationId: conversationId,
                        status: status
                    )
                )
                // #295: closing takes it out of the inbox, the one status with no way back in sight.
                if status == ConversationStatus.closed, let before, before != status {
                    notifyUndoable(t("inbox.conversationClosed")) { [weak self] in self?.setStatus(before) }
                }
                try? await refreshEvents()
            } catch {
                notify(error.userMessage)
            }
        }
    }

    /// Takes the urgent mark off, with the way back to the time it had.
    func notUrgent() {
        guard let since = conversation?.emergency_at else { return }
        setEmergencyAt(nil) { [weak self] in
            guard let self else { return }
            self.notifyUndoable(self.t("thread.notUrgentToast")) { [weak self] in
                self?.setEmergencyAt(since)
            }
        }
    }

    private func setEmergencyAt(_ at: String?, done: @escaping @MainActor () -> Void = {}) {
        Task {
            do {
                applyConversationRow(
                    try await repo.setEmergencyAt(companyId: companyId, conversationId: conversationId, at: at)
                )
                done()
            } catch {
                notify(error.userMessage)
            }
        }
    }

    func setAssignee(_ userId: String?) {
        let before = conversation?.assigned_user_id
        guard userId != before else { return }
        giveTo(userId) { [weak self] in
            guard let self else { return }
            self.notifyUndoable(self.whoseNow(userId)) { [weak self] in self?.giveTo(before) }
        }
    }

    private func giveTo(_ userId: String?, done: @escaping @MainActor () -> Void = {}) {
        Task {
            do {
                applyConversationRow(
                    try await repo.setAssignee(
                        companyId: companyId,
                        conversationId: conversationId,
                        userId: userId
                    )
                )
                done()
                try? await refreshEvents()
            } catch {
                notify(error.userMessage)
            }
        }
    }

    private func whoseNow(_ userId: String?) -> String {
        guard let userId else { return t("thread.unassigned") }
        if userId == meUserId { return t("thread.assignedToYou") }
        let name = members.first { $0.user_id == userId }?.display_name ?? ""
        return t("thread.assignedTo", ["name": name.isBlank ? t("thread.teammate") : name])
    }

    /// #301: the workspace's own source list, for the panel's picker.
    func leadSources() async throws -> [LeadSource] {
        try await repo.leadSources(companyId: companyId)
    }

    func createLeadSource(_ name: String) async throws -> LeadSource {
        try await repo.createLeadSource(companyId: companyId, name: name)
    }

    /**
     #301: where this customer came from, as a person answered it.

     Returns the updated row rather than only applying it, because the picker
     needs the ORIGIN back — the server decides that a person's answer reads as
     'manual', and a client that assumed it would be inventing the one
     distinction the report depends on.
     */
    @discardableResult
    func setLeadSource(_ leadSourceId: String?) async throws -> Conversation {
        let next = try await repo.setLeadSource(
            companyId: companyId,
            conversationId: conversationId,
            leadSourceId: leadSourceId
        )
        applyConversationRow(next)
        return next
    }

    // MARK: - Deleting (#691)

    private var deletion: RecordDeletionRepository {
        RecordDeletionRepository(api: repo.api)
    }

    func linkedJobsForDeleting(_ messageId: String) async throws -> [TrashLinkedTask] {
        try await deletion.sourceTasks(companyId: companyId, kind: .message, id: messageId)
    }

    /// Both a note and a message. Goes to the Trash, so the toast carries an
    /// Undo that restores it.
    func deleteMessage(
        _ message: Message,
        includeTasks: Bool = false,
        /// Not for somebody who has no Trash to look in.
        offerTrash: Bool = true
    ) {
        Task {
            do {
                try await deletion.deleteMessage(
                    companyId: companyId,
                    messageId: message.id,
                    includeTasks: includeTasks
                )
                messages = messages.filter { $0.id != message.id }
                loadedNotes = loadedNotes.filter { $0.id != message.id }
                pinnedMessages = pinnedMessages.filter { $0.id != message.id }
                try? await refreshEvents()
                notifyUndoable(
                    t(RecordDeletion.messageDeletedKey(message)),
                    trashLabel: offerTrash ? t("trash.viewTrash") : nil
                ) { [weak self] in
                    self?.restoreMessage(message.id)
                }
            } catch {
                notify(error.userMessage)
            }
        }
    }

    private func restoreMessage(_ messageId: String) {
        Task {
            do {
                try await deletion.restore(
                    companyId: companyId,
                    kind: .message,
                    id: messageId
                )
                try? await refetchLoadedWindow()
                try? await refreshNotes()
                try? await refreshPinned()
                try? await refreshEvents()
                notify(t(RecordDeletion.restoredKey(.message)))
            } catch {
                notify(restoreFailureText(error))
            }
        }
    }

    func deleteConversation() {
        Task {
            do {
                try await deletion.deleteConversation(
                    companyId: companyId,
                    conversationId: conversationId
                )
                conversationDeleted = true
            } catch {
                notify(error.userMessage)
            }
        }
    }

    func restoreConversation() {
        Task {
            do {
                let result = try await deletion.restore(
                    companyId: companyId,
                    kind: .conversation,
                    id: conversationId
                )
                conversationDeleted = false
                refreshAfterReconnect()
                notify(result.notice(locale: locale, fallback: RecordDeletion.restoredKey(.conversation)))
            } catch {
                notify(restoreFailureText(error))
            }
        }
    }

    private func restoreFailureText(_ error: Error) -> String {
        let status = (error as? ApiError)?.httpStatus ?? 0
        if let key = RecordDeletion.restoreFailureKey(httpStatus: status) {
            return t(key)
        }
        return error.userMessage
    }

    func resolveOptOutHint(_ hintAt: String, optedOut: Bool) {
        Task {
            do {
                try await repo.resolveOptOutHint(
                    companyId: companyId,
                    conversationId: conversationId,
                    hintAt: hintAt,
                    optedOut: optedOut
                )
                try await refreshConversationDetail()
                try? await refreshContact()
                try? await refreshEvents()
            } catch {
                notify(t("thread.optOutHintFailed"))
                try? await refreshConversationDetail()
            }
        }
    }

    func setSpam(_ spam: Bool) {
        Task {
            do {
                applyConversationRow(
                    try await repo.setSpam(
                        companyId: companyId,
                        conversationId: conversationId,
                        spam: spam
                    )
                )
                try? await refreshEvents()
                if spam {
                    notifyUndoable(t("thread.markedAsSpam")) { [weak self] in
                        self?.setSpam(false)
                    }
                } else {
                    notify(t("thread.markedAsNotSpam"))
                }
            } catch {
                notify(error.userMessage)
            }
        }
    }

    /// #250 — the crew looked, and it is a real customer.
    ///
    /// No undo offered, unlike `setSpam`: the server accepts only false, so
    /// there would be nothing for an Undo to call. An action that cannot be
    /// reversed should not advertise that it can.
    func clearSpamSuspicion() {
        Task {
            do {
                applyConversationRow(
                    try await repo.clearSpamSuspicion(
                        companyId: companyId,
                        conversationId: conversationId
                    )
                )
                notify(t("thread.spamCleared"))
            } catch {
                notify(error.userMessage)
            }
        }
    }

    /// #293 — defer this thread out of MY inbox until `untilISO`.
    ///
    /// Reversible in one tap and cancelled outright by a customer reply, so the
    /// toast confirms rather than offering an undo — and it says WHEN it comes
    /// back, because "Snoozed" alone leaves the crew guessing what they just
    /// agreed to.
    func snooze(
        untilISO: String,
        note: String? = nil,
        kind: DeferralKind = .snooze
    ) {
        Task {
            do {
                try await repo.snooze(
                    companyId: companyId,
                    conversationId: conversationId,
                    untilISO: untilISO,
                    note: note,
                    kind: kind
                )
                conversation?.snoozed_until = untilISO
                conversation?.snooze_note = note
                conversation?.snooze_kind = kind.rawValue
                notify(
                    snoozeReturnLabel(
                        untilISO,
                        lead: .toast,
                        locale: locale
                    )
                )
            } catch {
                notify(error.userMessage)
            }
        }
    }

    /// #293 — bring it back now. Idempotent, so one tap is always safe.
    func unsnooze() {
        Task {
            do {
                try await repo.unsnooze(
                    companyId: companyId,
                    conversationId: conversationId
                )
                conversation?.snoozed_until = nil
                conversation?.snooze_note = nil
                conversation?.snooze_kind = nil
                notify(t("thread.reminderCancelled"))
            } catch {
                notify(error.userMessage)
            }
        }
    }

    func toggleConversationPin() {
        let pinning = conversation?.pinned_at == nil
        Task {
            do {
                applyConversationRow(
                    try await repo.setConversationPinned(
                        companyId: companyId,
                        conversationId: conversationId,
                        pinned: pinning
                    )
                )
            } catch {
                notify(error.userMessage)
            }
        }
    }

    func setThreadOptOut(enabled: Bool) {
        Task {
            do {
                _ = try await repo.setThreadOptOut(companyId: companyId, conversationId: conversationId, enabled: enabled)
                try? await refreshConversationDetail()
                try? await refreshContact()
                try? await refreshEvents()
            } catch {
                notify(error.userMessage)
            }
        }
    }

    // MARK: - Tags

    /// Attach by plan (an existing tag or create-on-attach by name), then
    /// refetch the detail — the tags row renders from server rows, never from
    /// an optimistic guess (the server may have matched an existing tag
    /// case-insensitively).
    func attachTag(_ plan: TagAttachPlan) {
        Task {
            do {
                switch plan {
                case .existing(let tag):
                    _ = try await repo.attachTag(
                        companyId: companyId,
                        conversationId: conversationId,
                        tagId: tag.id
                    )
                case .createNew(let name):
                    _ = try await repo.attachTagByName(
                        companyId: companyId,
                        conversationId: conversationId,
                        name: name
                    )
                }
                try? await refreshConversationDetail()
                try? await refreshEvents()
            } catch {
                notify(error.userMessage)
            }
        }
    }

    func detachTag(_ tag: Tag) {
        // Optimistic remove — a chip that lingers after the tap feels broken.
        let before = conversation
        conversation = before?.replacingTags((before?.tags ?? []).filter { $0.id != tag.id })
        Task {
            do {
                try await repo.detachTag(
                    companyId: companyId,
                    conversationId: conversationId,
                    tagId: tag.id
                )
                try? await refreshEvents()
            } catch {
                if (error as? ApiError)?.code == ApiErrorCode.notFound {
                    // Already detached elsewhere — the optimistic state is right.
                    try? await refreshConversationDetail()
                } else {
                    conversation = before
                    notify(error.userMessage)
                }
            }
        }
    }

    // MARK: - Contact panel

    /// Load the sheet's secondary lists; refreshes on every open.
    func loadContactPanel() {
        if let phone = conversation?.contact.phone_e164 {
            otherConversations = .loading
            Task {
                do {
                    let rows = try await repo.conversationsForPhone(
                        companyId: companyId,
                        phoneE164: phone
                    ).data.filter { $0.id != conversationId }
                    otherConversations = .ready(rows)
                } catch {
                    otherConversations = .failed(error.userMessage)
                }
            }
        }
    }

    /// One contact field write for the sheet's auto-save (the G6 800ms clock
    /// lives in the field view). Refreshes the header/consent line on success;
    /// throws so the field shows its calm failure sentence.
    func saveContactField(_ field: String, _ value: String?, was: String? = nil) async throws {
        guard let contactId = conversation?.contact_id else { return }
        let previous = contact
        var saved = try await contacts.updateField(
            companyId: companyId,
            contactId: contactId,
            field: field,
            value: value,
            was: was
        )
        // #505: PATCH echoes the stored COLUMNS and nothing derived — the
        // relationship counts are computed only in the GET handler
        // (apps/api/src/routes/contacts.ts). Assigning the response wholesale
        // therefore blanked `conversation_count`, so editing a name made the
        // header's repeat chip — and the contact sheet's "Customer since"
        // line, which is #410 and shipped — disappear until a refetch.
        saved.conversation_count =
            previous?.conversation_count ?? saved.conversation_count
        saved.first_conversation_at =
            previous?.first_conversation_at ?? saved.first_conversation_at
        contact = saved
        try? await refreshConversationDetail()
    }

    /// Checklist toggle — completion is ALWAYS the source message's done bit
    /// (PATCH /v1/messages/:id), never a task route. Optimistic with rollback.
    func toggleTaskDone(_ task: TaskItem) {
        guard case .ready(let rows)? = conversationTasks else { return }
        let turningOn = !task.done
        func swap(_ rows: [TaskItem], _ now: TaskItem) -> [TaskItem] {
            rows.map { $0.id == task.id ? now : $0 }
        }
        conversationTasks = .ready(swap(rows, task.ticked(turningOn)))
        Task {
            do {
                try await tickTask(task.id, task.message_id, turningOn)
                taskChangedTick += 1
                if turningOn {
                    notifyUndoable(t("contactsTasks.markedDone")) { [weak self] in
                        guard let self, case .ready(let rows)? = self.conversationTasks,
                              let now = rows.first(where: { $0.id == task.id }), now.done
                        else { return }
                        self.toggleTaskDone(now)
                    }
                }
                try? await refreshMessagesFirstPage()
                try? await refreshEvents()
            } catch {
                if case .ready(let current)? = conversationTasks {
                    conversationTasks = .ready(swap(current, task))
                }
                notify(error.userMessage)
            }
        }
    }

    // MARK: - Pinned jump

    /// #718: make `messageId` present. Already loaded is a yes; otherwise the
    /// server returns the window around it (never the whole history), and a
    /// message that is gone opens the thread at the newest with a short note.
    func ensureMessageLoaded(_ messageId: String) async -> Bool {
        if messages.contains(where: { $0.id == messageId }) { return true }
        do {
            let page = try await repo.messagesAround(
                companyId: companyId,
                conversationId: conversationId,
                messageId: messageId
            )
            if page.anchor_missing == true {
                notify(t("thread.messageGone"))
                return false
            }
            messages = page.data
            messagesCursor = page.next_cursor
            newerCursor = page.newer_cursor
            allMessagesLoaded = page.next_cursor == nil
        } catch {
            notify(error.userMessage)
            return false
        }
        try? await ensureEventsCoverMessages()
        return messages.contains { $0.id == messageId }
    }

    /// #718: page toward the newest message from the bottom of an anchored window.
    func loadNewerMessages() {
        guard let cursor = newerCursor, !loadingNewer else { return }
        loadingNewer = true
        Task {
            do {
                let page = try await repo.messagesNewer(
                    companyId: companyId,
                    conversationId: conversationId,
                    cursor: cursor
                )
                messages = mergeMessagesFirstPage(messages, page.data)
                newerCursor = page.newer_cursor
            } catch {
                notify(error.userMessage)
            }
            loadingNewer = false
        }
    }

    /// #718: leave an anchored window and show the newest messages again.
    func jumpToLatest() async {
        guard awayFromNewest else { return }
        do {
            let page = try await repo.messages(companyId: companyId, conversationId: conversationId)
            messages = page.data
            messagesCursor = page.next_cursor
            allMessagesLoaded = page.next_cursor == nil
            newerCursor = nil
            try? await ensureEventsCoverMessages()
        } catch {
            notify(error.userMessage)
        }
    }
}

// MARK: - Wire-model copy helpers (models are lets; rebuild via memberwise init)

extension ConversationDetail {
    /// The optimistic tag-detach local copy.
    func replacingTags(_ tags: [Tag]) -> ConversationDetail {
        ConversationDetail(
            id: id,
            company_id: company_id,
            contact_id: contact_id,
            phone_number_id: phone_number_id,
            status: status,
            is_spam: is_spam,
            assigned_user_id: assigned_user_id,
            last_read_at: last_read_at,
            pinned_at: pinned_at,
            pinned_by_user_id: pinned_by_user_id,
            last_message_at: last_message_at,
            closed_at: closed_at,
            opt_out_hint_at: opt_out_hint_at,
            created_at: created_at,
            updated_at: updated_at,
            contact: contact,
            tags: tags,
            // #293: carried explicitly. These rebuild the whole struct through
            // the memberwise init, so a field omitted here is a field SILENTLY
            // CLEARED — pinning a deferred thread would have made its snooze
            // banner vanish while the server still had it deferred.
            snoozed_until: snoozed_until,
            snooze_note: snooze_note,
            snooze_kind: snooze_kind,
            muted: muted,
            muted_until: muted_until,
            followed: followed,
            messages: messages,
            viewer_level: viewer_level,
            destination_clock: destination_clock,
            spam_suspected_at: spam_suspected_at,
            spam_signals: spam_signals
        )
    }

    /// Apply a PATCH response row onto the detail (the fields the row owns).
    func applying(_ row: Conversation) -> ConversationDetail {
        ConversationDetail(
            id: id,
            company_id: company_id,
            contact_id: contact_id,
            phone_number_id: phone_number_id,
            status: row.status,
            is_spam: row.is_spam,
            assigned_user_id: row.assigned_user_id,
            last_read_at: last_read_at,
            pinned_at: row.pinned_at,
            pinned_by_user_id: row.pinned_by_user_id,
            last_message_at: last_message_at,
            closed_at: row.closed_at,
            opt_out_hint_at: opt_out_hint_at,
            created_at: created_at,
            updated_at: row.updated_at,
            contact: contact,
            tags: tags,
            // #293: carried explicitly. These rebuild the whole struct through
            // the memberwise init, so a field omitted here is a field SILENTLY
            // CLEARED — pinning a deferred thread would have made its snooze
            // banner vanish while the server still had it deferred.
            snoozed_until: snoozed_until,
            snooze_note: snooze_note,
            // Carried for the same reason, and each of these was being
            // silently cleared until #250 went looking: a status, assign,
            // spam or pin PATCH rebuilt the struct without them, so the
            // opt-out warning, the follow-up kind and the customer's clock
            // all vanished from a thread the server still had them on.
            snooze_kind: snooze_kind,
            muted: muted,
            muted_until: muted_until,
            followed: followed,
            messages: messages,
            viewer_level: viewer_level,
            destination_clock: destination_clock,
            spam_suspected_at: spam_suspected_at,
            spam_signals: spam_signals,
            // The list was computed for the state before this move; the bare
            // PATCH row carries none, so nil keeps the screen's own check
            // rather than a stale list hiding the way back.
            allowed_actions: row.allowed_actions
        )
    }
}

extension Message {
    /// The optimistic done toggle's local copy.
    func replacingDone(doneAt: String?, doneBy: String?) -> Message {
        Message(
            id: id,
            conversation_id: conversation_id,
            direction: direction,
            body: body,
            status: status,
            segments: segments,
            encoding: encoding,
            sent_by_user_id: sent_by_user_id,
            error_code: error_code,
            error_detail: error_detail,
            telnyx_message_id: telnyx_message_id,
            done_at: doneAt,
            done_by_user_id: doneBy,
            pinned_at: pinned_at,
            pinned_by_user_id: pinned_by_user_id,
            created_at: created_at,
            attachments: attachments,
            has_task: has_task,
            promoted_task: promoted_task,
            promoted_tasks: promoted_tasks,
            task_id: task_id,
            task: task,
            automated: automated,
            automation: automation,
            edited_at: edited_at,
            public_link_ids: public_link_ids
        )
    }
}

extension Message {
    /// The "Make a task" local echo (has_task + the link chip).
    func replacingPromotedTask(_ link: MessageTaskLink) -> Message {
        Message(
            id: id,
            conversation_id: conversation_id,
            direction: direction,
            body: body,
            status: status,
            segments: segments,
            encoding: encoding,
            sent_by_user_id: sent_by_user_id,
            error_code: error_code,
            error_detail: error_detail,
            telnyx_message_id: telnyx_message_id,
            done_at: done_at,
            done_by_user_id: done_by_user_id,
            pinned_at: pinned_at,
            pinned_by_user_id: pinned_by_user_id,
            created_at: created_at,
            attachments: attachments,
            has_task: true,
            promoted_task: link,
            promoted_tasks: (promoted_tasks ?? [promoted_task].compactMap { $0 }) + [link],
            task_id: task_id,
            task: task,
            automated: automated,
            automation: automation,
            edited_at: edited_at,
            public_link_ids: public_link_ids
        )
    }
}
