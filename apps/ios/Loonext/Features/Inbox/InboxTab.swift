import Combine
import Observation
import SwiftUI

/// Inbox: one header row + filter chips
/// (assignee/tag/unread/spam) + pinned section + debounced global search (≥2 chars) + cursor
/// infinite scroll + realtime re-sort + row swipe actions + pull-to-refresh.
///
/// Structure (#186): a flat list — every open routes UP to the shell's root
/// navigation stack (`AppRouter`), so the opened thread renders ABOVE the tab
/// shell with no pill (the pushed thread used to sit inside the tab, under the
/// pill overlay). Compose keeps its own full-screen cover. The Android
/// InboxTab's twin.
///
/// Search routing (#186): a conversation/message hit opens the thread scrolled
/// to + flashing the matched message; a TASK hit opens the TASK (not its
/// conversation); a contact hit composes.
@MainActor
struct InboxTab: View {
    let graph: AppGraph
    let companyId: String
    let me: Me
    var phoneLineId: String? = nil
    /// The workspace's number, when it has just one.
    var onlyLine: PhoneNumberSummary? = nil
    /// The texts waiting to go out, in place of the conversations.
    var showsScheduled = false

    @State private var selection: String?
    @State private var composeOpen = false
    @State private var composeContactId: String?

    var body: some View {
        InboxList(
            graph: graph,
            companyId: companyId,
            me: me,
            phoneLineId: phoneLineId,
            onlyLine: onlyLine,
            showsScheduled: showsScheduled,
            selection: $selection,
            onOpen: { conversationId, highlightMessageId in
                // Push the thread onto the shell's root stack. The highlight
                // (search hit) is read by the shell alongside the open command.
                AppRouter.shared.pendingHighlightMessageId = highlightMessageId
                AppRouter.shared.openConversationId = conversationId
            },
            onOpenTask: { AppRouter.shared.openTaskId = $0 },
            onTextContact: { contactId in
                composeContactId = contactId
                composeOpen = true
            },
            onCompose: { composeOpen = true }
        )
        .fullScreenCover(isPresented: $composeOpen) {
            NewConversationView(
                graph: graph,
                companyId: companyId,
                me: me,
                prefillContactId: composeContactId,
                onCreated: { conversationId in
                    composeOpen = false
                    composeContactId = nil
                    AppRouter.shared.openConversationId = conversationId
                },
                onBack: {
                    composeOpen = false
                    composeContactId = nil
                }
            )
        }
    }
}

// MARK: - Read/unread swipe target

/// The leading read/unread swipe's target for a row's current unread state,
/// pinned pure so the controller and the row label read one source and the
/// Android InboxTab.toggleRead semantics stay in lockstep: an unread row marks
/// read (POST /read), a read row marks unread (DELETE /read).
enum InboxReadSwipe {
    /// True when the swipe should mark the row read (it is currently unread);
    /// false when it should mark the row unread.
    static func marksRead(unread: Bool) -> Bool { unread }

    /// The swipe button title for the row's current state.
    ///
    /// #228: the locale is LAST and defaulted, so `InboxReadSwipeTests` — which
    /// pins the English against the Android twin — keeps calling this unchanged.
    static func title(unread: Bool, locale: String? = nil) -> String {
        unread
            ? AppStrings.translate(locale, "inbox.swipeRead")
            : AppStrings.translate(locale, "inbox.swipeUnread")
    }

    /// The SF Symbol for the row's current state.
    static func symbol(unread: Bool) -> String {
        unread ? "envelope.open" : "envelope.badge"
    }
}

/// #295: the copy and the undo decision for a swipe status change, kept pure so
/// it is testable and so it cannot drift from the Android twin
/// (`InboxTab.kt`: "Conversation closed" + Undo when closing, a bare
/// "Conversation reopened" when reopening).
///
/// Undo is offered ONLY when closing, and that asymmetry is deliberate: closing
/// removes the row from the pane, so without an Undo the way back is knowing to
/// switch to the Closed filter and hunt for it. Reopening puts a row IN FRONT of
/// you, where the swipe is right there to reverse it.
enum InboxStatusSwipe {
    static func isClosing(to status: String) -> Bool {
        status == ConversationStatus.closed
    }

    /// #228: `locale` is last and defaulted, so `InboxStatusSwipeTests` keeps
    /// reading the English it holds the three clients to.
    static func notice(to status: String, locale: String? = nil) -> String {
        isClosing(to: status)
            ? AppStrings.translate(locale, "inbox.conversationClosed")
            : AppStrings.translate(locale, "inbox.conversationReopened")
    }

    /// The status to revert to, or nil when no Undo should be offered.
    ///
    /// Returns the row's ACTUAL prior status rather than a hardcoded "open".
    /// #295 asks that an undo restore full prior state, and a conversation that
    /// was `new` or `waiting` when it got swiped away would otherwise come back
    /// as `open` — quietly losing the fact that nobody had replied to it yet,
    /// which is the whole distinction those statuses carry.
    static func undoTarget(to status: String, from previous: String) -> String? {
        guard isClosing(to: status), previous != status else { return nil }
        return previous
    }
}

// MARK: - List state

enum InboxStatusTab: String, CaseIterable, Identifiable, Sendable {
    case open = "Open"
    case all = "All"
    case closed = "Closed"

    var id: String { rawValue }

    func title(_ locale: String?) -> String {
        switch self {
        case .open: return AppStrings.translate(locale, "inbox.segmentOpen")
        case .all: return AppStrings.translate(locale, "inbox.segmentAll")
        case .closed: return AppStrings.translate(locale, "inbox.segmentClosed")
        }
    }
}

@MainActor
@Observable
final class InboxController {
    private let inboxApi: InboxApi
    private let savedViewsApi: SavedViewsApi
    private let searchApi: SearchApi
    private let repo: MessagingRepository
    private let companyId: String
    /// Read by the rows so "assigned to me" shows as "You".
    let meUserId: String

    /// #228 — the reader's language, pushed in by the view.
    ///
    /// This controller is built inside `.task`, where the environment is not
    /// readable from an initialiser, and a locale captured once at init would go
    /// stale the moment somebody changed it. So the view assigns it and
    /// re-assigns on change, and the controller's own sentences (the swipe
    /// notices and the bulk result) are said in it. The same division
    /// `NotificationsFeedModel` uses.
    var locale: String = MessageLocale.en

    private(set) var tab: InboxStatusTab = .open
    /// #548: the FILTER is an id. The `Member` is only how that id gets a name.
    ///
    /// It used to be the other way round — the state held the `Member` — so a
    /// saved view applied before `/members` had landed ran `members.first { … }`,
    /// got nil, and dropped the filter along with the label. A saved view is one
    /// tap on a cold start, which is exactly when that race is lost.
    private(set) var assigneeUserId: String?
    private(set) var assignedToMe = false
    private(set) var unassignedOnly = false
    private var shellLineId: String?
    private var filterLineId: String?
    private(set) var lineId: String? {
        get { shellLineId ?? filterLineId }
        set { filterLineId = newValue }
    }
    var activeLineFilter: String? { shellLineId == nil ? filterLineId : nil }
    private(set) var tagId: String?

    /// The filtered teammate, once the roster can name them. Labels only.
    var assignee: Member? {
        guard let id = assigneeUserId else { return nil }
        return members.first { $0.user_id == id }
    }

    /// Likewise the tag. A filter that outlives its label is still a filter.
    var tag: Tag? {
        guard let id = tagId else { return nil }
        return allTags.first { $0.id == id }
    }
    private(set) var unreadOnly = false
    private(set) var spamOnly = false
    /// #293: the Snoozed view. Same shape as `spamOnly` — a population hidden
    /// from the default list, revealed by one chip — because that pattern
    /// already exists here and a second invention of it is how two hidden
    /// populations end up behaving differently.
    private(set) var snoozedOnly = false
    /// #508: threads nobody has replied to yet — the #388 lead clock, not
    /// `status`. This is the live set behind the response-time card's "N leads
    /// nobody answered", and the destination that row links to.
    private(set) var awaitingOnly = false

    private(set) var state: LoadState<Void> = .loading
    private(set) var rows: [ConversationListItem] = []
    private(set) var pinnedRows: [ConversationListItem] = []
    private(set) var cursor: String?
    private(set) var loadingMore = false

    private(set) var members: [Member] = []
    private(set) var blockedPhones: Set<String> = []
    private(set) var allTags: [Tag] = []

    /// #280 — the member's saved views, which one they land on, and the bounded
    /// badges. Loaded alongside the other supporting lists: the inbox must paint
    /// whether or not this request has landed, so nothing here gates the list.
    private(set) var savedViews: [SavedView] = []
    private(set) var defaultViewId: String?
    private(set) var viewCounts: [String: Int] = [:]

    /// #233 — every text the WORKSPACE has queued, not just this member's.
    ///
    /// The issue asks for this "so nobody is surprised", and a crew shares one
    /// inbox: a follow-up the owner wrote on Sunday night is invisible to the
    /// tech who answers the same customer on Monday. Loaded alongside the other
    /// supporting lists, so nothing here gates the conversation list.
    private(set) var scheduled: [ScheduledMessage] = []
    private(set) var scheduledLoad: LoadState<Void> = .loading

    /// One-shot toast for row-mutation failures (id makes repeats re-fire).
    private(set) var notice: ThreadNotice?

    // Search (≥2 chars flips the pane to grouped global results).
    var query = ""
    private(set) var searchState: LoadState<SearchResult>?
    private(set) var searchLoadingMore = false
    var searching: Bool { query.trimmingCharacters(in: .whitespaces).count >= 2 }

    @ObservationIgnored private var loadSeq = 0
    @ObservationIgnored private var scheduledLoadSeq = 0
    @ObservationIgnored private var scheduledCancellations: Set<String> = []
    @ObservationIgnored private var searchSeq = 0
    @ObservationIgnored private var realtimeTask: Task<Void, Never>?
    @ObservationIgnored private var supportLoaded = false
    @ObservationIgnored private var noticeSeq: Int64 = 0

    init(api: ApiClient, companyId: String, meUserId: String) {
        self.inboxApi = InboxApi(api: api)
        self.savedViewsApi = SavedViewsApi(api: api)
        self.searchApi = SearchApi(api: api)
        self.repo = MessagingRepository(api: api)
        self.companyId = companyId
        self.meUserId = meUserId
    }

    /// #548: the arrangement in the vocabulary all three clients now share
    /// (`packages/shared/src/inbox-filters.ts`, ported in `InboxFilters.swift`).
    ///
    /// `.open` is this list's HOME view, so it maps to a nil segment — the phones
    /// open there and the web inbox opens on a bare URL, which is why the shared
    /// rule takes each client's own answer rather than deciding it.
    var filterState: InboxFilterState {
        InboxFilterState(
            segment: tab == .open ? nil : String(describing: tab),
            assignedToMe: assignedToMe,
            assigneeUserId: self.assigneeUserId,
            tagId: self.tagId,
            unreadOnly: unreadOnly,
            spamOnly: spamOnly,
            snoozedOnly: snoozedOnly,
            awaitingOnly: awaitingOnly,
            unassignedOnly: unassignedOnly,
            lineId: activeLineFilter
        )
    }

    /// Is the list arranged by ANYTHING — the status segment included?
    ///
    /// THIS USED TO EXCLUDE THE SEGMENT, and that was #548. On this client there
    /// was no reset at all to break, so the omission showed up instead as an
    /// empty-state sentence blaming filters nobody could see.
    var isFiltered: Bool { isInboxFiltered(filterState) }

    /// Anything BEYOND the segment, for the empty-state copy only. Not the same
    /// question as `isFiltered`: the per-tab sentences below are more use than
    /// "nothing matches these filters", and a segment-aware predicate here would
    /// swallow all of them.
    var hasSecondaryFilters: Bool { hasSecondaryInboxFilters(filterState) }

    /// #711: how many filters BEYOND the status are on, for the Filter button's badge. The
    /// picker beside it names the status, so counting it would say one thing twice.
    var activeFilterCount: Int {
        activeInboxFilters(filterState).filter { $0 != .segment }.count
    }

    /// #711: "Clear all" on the applied-filters line: everything but the status, in one reload.
    func clearSecondaryFilters() {
        if activeFilterCount == 0 { return }
        dropSecondaryFilters()
        reload(showLoading: true)
    }

    private func dropSecondaryFilters() {
        assignedToMe = false
        assigneeUserId = nil
        unassignedOnly = false
        lineId = nil
        tagId = nil
        unreadOnly = false
        spamOnly = false
        snoozedOnly = false
        awaitingOnly = false
    }

    /// A status picked over a saved view replaces it, so the view's filters go with it.
    func selectTab(_ next: InboxStatusTab, leavingView: Bool = false) {
        if tab == next && !leavingView { return }
        if leavingView { dropSecondaryFilters() }
        tab = next
        reload(showLoading: true)
    }

    func setAssigneeFilter(_ member: Member?) {
        assigneeUserId = member?.user_id
        assignedToMe = false
        unassignedOnly = false
        reload(showLoading: true)
    }

    func setUnassignedFilter() {
        assigneeUserId = nil
        assignedToMe = false
        unassignedOnly = true
        reload(showLoading: true)
    }

    func selectShellLine(_ id: String?) {
        guard shellLineId != id else { return }
        shellLineId = id
        scheduled = []
        reload(showLoading: true)
        refreshScheduled()
    }

    func setLineFilter(_ id: String?) {
        lineId = id
        reload(showLoading: true)
    }

    func setTagFilter(_ next: Tag?) {
        tagId = next?.id
        reload(showLoading: true)
    }

    func toggleUnread() {
        unreadOnly.toggle()
        reload(showLoading: true)
    }

    func toggleSpam() {
        spamOnly.toggle()
        reload(showLoading: true)
    }

    func toggleSnoozed() {
        snoozedOnly.toggle()
        reload(showLoading: true)
    }

    func toggleAwaiting() {
        awaitingOnly.toggle()
        reload(showLoading: true)
    }

    /// #508: land on the Unanswered set, from the response-time card.
    ///
    /// The whole arrangement at once, then ONE reload — an arrival is not four
    /// taps. It clears the OTHER chips deliberately: the row above says "5 leads
    /// nobody answered", and landing on that filter intersected with whatever
    /// was still selected would show a smaller number under the same sentence.
    /// The tab goes to All for the same reason — the lead clock is the question,
    /// and Open would quietly drop the ones somebody closed without replying.
    ///
    /// Idempotent: arriving twice is arriving once.
    func landOnAwaiting() {
        let alreadyThere = awaitingOnly && tab == .all && !assignedToMe && assigneeUserId == nil
            && tagId == nil && !unreadOnly && !spamOnly && !snoozedOnly && !unassignedOnly && lineId == nil
        if alreadyThere { return }
        tab = .all
        assignedToMe = false
        assigneeUserId = nil
        unassignedOnly = false
        lineId = nil
        tagId = nil
        unreadOnly = false
        spamOnly = false
        snoozedOnly = false
        awaitingOnly = true
        reload(showLoading: true)
    }

    // MARK: - #280 saved views

    /// The arrangement currently on screen, in the shape a view stores.
    var currentSelection: ViewSelection {
        let mapped: SavedViewTab
        switch tab {
        case .open: mapped = .open
        case .all: mapped = .all
        case .closed: mapped = .closed
        }
        return ViewSelection(
            tab: mapped,
            assigneeUserId: assignedToMe ? nil : assigneeUserId,
            assignedToMe: assignedToMe,
            tagId: tagId,
            unreadOnly: unreadOnly,
            spamOnly: spamOnly,
            snoozedOnly: snoozedOnly,
            awaitingOnly: awaitingOnly,
            unassignedOnly: unassignedOnly && !assignedToMe,
            lineId: lineId
        )
    }

    /// Apply a saved view: every control at once, then ONE reload.
    ///
    /// Setting them one at a time would fire a request per filter and leave the
    /// list flickering through arrangements nobody asked for.
    func applyView(_ view: SavedView) {
        let selection = viewToSelection(view.filters)
        switch selection.tab {
        case .open: tab = .open
        case .all: tab = .all
        case .closed: tab = .closed
        }
        // #548: the ids, not a lookup. `members`/`allTags` may not have landed
        // yet — a view applied on a cold start used to lose its assignee and tag
        // to a `first` returning nil, and nothing said so.
        assignedToMe = selection.assignedToMe
        assigneeUserId = selection.assigneeUserId
        unassignedOnly = selection.unassignedOnly
        lineId = selection.lineId
        tagId = selection.tagId
        unreadOnly = selection.unreadOnly
        spamOnly = selection.spamOnly
        snoozedOnly = selection.snoozedOnly
        awaitingOnly = selection.awaitingOnly
        reload(showLoading: true)
    }

    func loadSavedViews(landIfUntouched: Bool = false) {
        Task {
            guard let page = try? await self.savedViewsApi.list(companyId: self.companyId) else {
                return
            }
            self.savedViews = page.data
            self.defaultViewId = page.defaults.conversations
            // Land on the chosen view only from an untouched inbox. Somebody who
            // has already filtered has said what they want to see, and a default
            // that overrode that would be a screen that argues.
            if landIfUntouched, !self.isFiltered,
               let id = page.defaults.conversations,
               let view = page.data.first(where: { $0.id == id }) {
                self.applyView(view)
            }
            self.loadViewCounts()
        }
    }

    private func loadViewCounts() {
        let ids = savedViews.prefix(SavedViewLimits.countMaxViews).map { $0.id }
        if ids.isEmpty { return }
        Task {
            if let result = try? await self.savedViewsApi.counts(
                companyId: self.companyId,
                ids: ids
            ) {
                self.viewCounts = result.counts
            }
        }
    }

    func saveCurrentView(
        name: String,
        shared: Bool,
        onDone: @escaping @MainActor (String?) -> Void
    ) {
        let filters = selectionToView(currentSelection)
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            do {
                _ = try await self.savedViewsApi.create(
                    companyId: self.companyId,
                    name: trimmed,
                    filters: filters,
                    shared: shared
                )
                self.loadSavedViews()
                onDone(nil)
            } catch {
                onDone(error.userMessage)
            }
        }
    }

    func renameView(id: String, name: String) {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        changeViews {
            _ = try await self.savedViewsApi.rename(companyId: self.companyId, id: id, name: trimmed)
            self.loadSavedViews()
        }
    }

    func shareView(id: String, shared: Bool) {
        changeViews {
            _ = try await self.savedViewsApi.share(companyId: self.companyId, id: id, shared: shared)
            self.loadSavedViews()
        }
    }

    func deleteView(id: String) {
        changeViews {
            try await self.savedViewsApi.delete(companyId: self.companyId, id: id)
            self.loadSavedViews()
        }
    }

    func setDefaultView(_ id: String?) {
        changeViews {
            try await self.savedViewsApi.setDefault(companyId: self.companyId, viewId: id)
            self.defaultViewId = id
        }
    }

    /// Says why when it doesn't go through, and what is shown stays as it was.
    private func changeViews(_ change: @escaping @MainActor () async throws -> Void) {
        Task {
            do {
                try await change()
            } catch {
                notify(error.userMessage)
            }
        }
    }

    private var listFilter: ConversationFilter {
        let status: String? = switch tab {
        case .open: ConversationStatus.open
        case .closed: ConversationStatus.closed
        default: nil
        }
        return ConversationFilter(
            status: status,
            assignedUserId: assignedToMe ? meUserId : assigneeUserId,
            unassigned: unassignedOnly && !assignedToMe,
            phoneNumberId: lineId,
            tagId: tagId,
            // Spam is hidden from defaults server-side; the chip reveals it.
            spam: spamOnly,
            unread: unreadOnly,
            snoozed: snoozedOnly ? "only" : nil,
            awaiting: awaitingOnly ? "only" : nil
        )
    }

    private func fetchPage(cursor: String?, pinned: String) async throws -> Page<ConversationListItem> {
        try await inboxApi.conversations(
            companyId: companyId,
            filter: listFilter,
            pinned: pinned,
            cursor: cursor,
            limit: pinned == "only" ? 100 : 25
        )
    }

    func start() {
        if case .ready = state { return }
        reload(showLoading: true)
        loadSupportingLists()
    }

    private func loadSupportingLists() {
        if supportLoaded { return }
        supportLoaded = true
        // #280: the landing view is only applied on this first load, so a later
        // refresh never yanks somebody out of what they are looking at.
        loadSavedViews(landIfUntouched: true)
        Task {
            if let page = try? await self.repo.members(companyId: self.companyId) {
                self.members = page.data
            }
        }
        Task {
            if let page = try? await self.repo.tags(companyId: self.companyId) {
                self.allTags = page.data
            }
        }
        refreshScheduled()
        refreshBlocked()
    }

    private func refreshBlocked() {
        Task {
            guard let rows = try? await repo.blockedSenders(companyId: companyId) else { return }
            blockedPhones = Set(rows.map(\.phone_e164))
        }
    }

    func refreshScheduled() {
        let line = shellLineId
        scheduledLoadSeq += 1
        let seq = scheduledLoadSeq
        scheduledLoad = .loading
        Task {
            do {
                let page = try await repo.scheduledMessages(companyId: companyId, phoneLineId: line)
                if seq == scheduledLoadSeq {
                    scheduled = page.scheduled_messages.filter { !scheduledCancellations.contains($0.id) }
                    scheduledLoad = .ready(())
                }
            } catch {
                if seq == scheduledLoadSeq, !Task.isCancelled {
                    scheduledLoad = .failed(error.userMessage(locale))
                }
            }
        }
    }

    /// #233: call one off from the workspace list.
    ///
    /// Removed before the round trip, then reconciled. Cancelling something
    /// that has not gone is reversible in the only sense that matters — you can
    /// schedule it again — so it confirms rather than asking.
    func cancelScheduled(_ id: String) {
        let line = shellLineId
        guard let row = scheduled.first(where: { $0.id == id }) else { return }
        scheduledCancellations.insert(id)
        scheduled = scheduled.filter { $0.id != id }
        Task {
            defer {
                scheduledCancellations.remove(id)
                refreshScheduled()
            }
            do {
                try await repo.cancelScheduledMessage(companyId: companyId, id: id)
                notify(
                    ScheduledSend.copyLine(
                        "canceled_confirmation", locale: locale
                    )
                )
            } catch {
                if line == shellLineId {
                    scheduled = (scheduled + [row]).sorted { $0.send_at < $1.send_at }
                }
                notify(error.userMessage)
            }
        }
    }

    @discardableResult
    func reload(showLoading: Bool) -> Task<Void, Never> {
        loadSeq += 1
        let seq = loadSeq
        let keepLoaded = if case .ready = state { !showLoading } else { false }
        if showLoading {
            state = .loading
            // What was picked, or "all matching", belonged to the list that is going away.
            bulkSelection = .empty
        }
        return Task {
            var retainRows = keepLoaded
            let line = lineId
            if showLoading, activeInboxFilters(filterState).allSatisfy({ $0 == .line }),
               let page: Page<ConversationListItem> = await inboxApi.api.cachedGet(
                   "/v1/conversations",
                   query: ["status": "open", "pinned": "exclude", "limit": "25", "phone_number_id": line],
                   companyId: companyId
               ) {
                let pinned: Page<ConversationListItem>? = await inboxApi.api.cachedGet(
                    "/v1/conversations",
                    query: ["status": "open", "pinned": "only", "limit": "100", "phone_number_id": line],
                    companyId: companyId
                )
                guard seq == loadSeq, !Task.isCancelled else { return }
                rows = page.data
                cursor = page.next_cursor
                pinnedRows = pinned?.data ?? []
                state = .ready(())
                retainRows = true
            }
            do {
                let page = try await fetchPage(cursor: nil, pinned: "exclude")
                let pinnedPage: Page<ConversationListItem>?
                if retainRows {
                    pinnedPage = try await fetchPage(cursor: nil, pinned: "only")
                } else {
                    pinnedPage = try? await fetchPage(cursor: nil, pinned: "only")
                }
                try Task.checkCancellation()
                if seq != loadSeq { return }
                rows = page.data
                cursor = page.next_cursor
                pinnedRows = pinnedPage?.data ?? []
                state = .ready(())
            } catch is CancellationError {
                return
            } catch {
                guard seq == loadSeq, !Task.isCancelled,
                      !retainRows || (error as? ApiError)?.invalidatesOfflineReads == true else { return }
                rows = []
                pinnedRows = []
                cursor = nil
                state = .failed(error.userMessage)
            }
        }
    }

    func loadMore() {
        guard let next = cursor, !loadingMore, case .ready = state else { return }
        loadingMore = true
        let seq = loadSeq
        Task {
            do {
                let page = try await fetchPage(cursor: next, pinned: "exclude")
                if seq == loadSeq {
                    rows = appendPage(rows, page.data) { $0.id }
                    cursor = page.next_cursor
                }
            } catch {
                // Quiet: the scroll edge simply retries on the next reach.
            }
            loadingMore = false
        }
    }

    /// Realtime tick: debounce 250ms, then merge a fresh page 1 (re-sort).
    func scheduleRealtimeRefresh() {
        guard case .ready = state else { return }
        realtimeTask?.cancel()
        realtimeTask = Task {
            try? await Task.sleep(for: .milliseconds(250))
            if Task.isCancelled { return }
            if !scheduled.isEmpty { refreshScheduled() }
            let seq = loadSeq
            guard let page = try? await fetchPage(cursor: nil, pinned: "exclude") else { return }
            let pinnedPage = try? await fetchPage(cursor: nil, pinned: "only")
            if seq != loadSeq { return }
            let merged = mergeFirstPage(
                rows,
                page.data,
                idOf: { $0.id },
                sortKey: { $0.last_message_at }
            )
            rows = dropVanishedFromFirstWindow(
                merged: merged,
                freshFirstPageIds: Set(page.data.map(\.id)),
                // A full window means older rows may exist beyond it;
                // a short page IS the complete filtered set.
                oldestFreshSortKey: page.next_cursor != nil
                    ? page.data.last?.last_message_at
                    : nil,
                idOf: { $0.id },
                sortKey: { $0.last_message_at }
            )
            if let pinnedPage { pinnedRows = pinnedPage.data }
        }
    }

    /// Reconnect: trim to page 1 and refetch (SPEC §8).
    @discardableResult
    func refreshAfterReconnect() -> Task<Void, Never> {
        if !scheduled.isEmpty { refreshScheduled() }
        refreshBlocked()
        return reload(showLoading: false)
    }

    /// Pull-to-refresh: the same first-page refetch as the reconnect path,
    /// awaitable so `.refreshable` holds its spinner honestly. A failure with
    /// data on screen keeps the data and toasts instead of blanking the list.
    func refreshFirstPage() async {
        loadSeq += 1
        let seq = loadSeq
        do {
            let page = try await fetchPage(cursor: nil, pinned: "exclude")
            let pinnedPage = try? await fetchPage(cursor: nil, pinned: "only")
            guard seq == loadSeq else { return }
            rows = page.data
            cursor = page.next_cursor
            pinnedRows = pinnedPage?.data ?? []
            state = .ready(())
        } catch {
            guard seq == loadSeq else { return }
            if case .ready = state {
                notify(error.userMessage)
            } else {
                state = .failed(error.userMessage)
            }
        }
    }

    /// #295: carries an optional action, exactly like ThreadController's twin.
    /// The inbox had a text-only version, which is why a swipe-close here had no
    /// Undo while the same action on Android did.
    private func notify(
        _ text: String,
        actionLabel: String? = nil,
        action: (@MainActor () -> Void)? = nil
    ) {
        noticeSeq += 1
        notice = ThreadNotice(
            id: noticeSeq,
            text: text,
            actionLabel: actionLabel,
            action: action
        )
    }

    /// A change the product can put back: one Undo (`Toast.undoable`).
    private func notifyUndoable(_ text: String, undo: @escaping @MainActor () -> Void) {
        noticeSeq += 1
        notice = Toast.undoable(id: noticeSeq, text: text, locale: locale, undo: undo)
    }

    // MARK: Row swipe mutations — the EXACT calls the thread header makes.

    /// Done/Reopen/Close: PATCH /v1/conversations/:id {status} (the thread
    /// status menu's mutation), then a quiet first-page refetch re-sorts and
    /// drops rows that left the active filter.
    /// #295: a full swipe closes the row, so an Undo is not a nicety here — it is
    /// the only way back. Android has offered it since the swipe shipped; iOS
    /// closed the conversation silently and the row left the pane, so recovering
    /// meant knowing to switch to the Closed filter and find it again. The named
    /// scenario in #295 is a mis-swipe on a phone, and this is that surface.
    ///
    /// `undoTo` is the status the row was ON, captured by the caller before the
    /// mutation, so the revert restores the prior state rather than assuming
    /// "open" — reopening something that was already closed would be its own
    /// small lie.
    func setRowStatus(
        _ conversationId: String,
        status: String,
        /// #295: the status the row was ON, so an Undo restores it exactly.
        from previous: String? = nil,
        announce: Bool = false
    ) {
        Task {
            do {
                _ = try await repo.setStatus(
                    companyId: companyId,
                    conversationId: conversationId,
                    status: status
                )
                await refreshFirstPage()
                guard announce else { return }
                if let previous,
                   let undoTo = InboxStatusSwipe.undoTarget(to: status, from: previous) {
                    notifyUndoable(
                        InboxStatusSwipe.notice(to: status, locale: locale)
                    ) { [weak self] in
                        // The revert itself announces nothing: a toast for the
                        // undo of a toast is noise.
                        self?.setRowStatus(conversationId, status: undoTo)
                    }
                } else {
                    notify(InboxStatusSwipe.notice(to: status, locale: locale))
                }
            } catch {
                notify(error.userMessage)
            }
        }
    }

    /// Assign: PATCH /v1/conversations/:id {assigned_user_id} (the thread
    /// assignee picker's mutation; nil = unassign).
    func assignRow(_ conversationId: String, userId: String?) {
        Task {
            do {
                _ = try await repo.setAssignee(
                    companyId: companyId,
                    conversationId: conversationId,
                    userId: userId
                )
                await refreshFirstPage()
            } catch {
                notify(error.userMessage)
            }
        }
    }

    // MARK: - #712 the conversation's action list, for one row

    /// The assign choice that clears the assignee; no member id can collide with it.
    private static let unassignedChoice = "unassigned"

    /// The row with this id, wherever it is in the list.
    func row(id conversationId: String) -> ConversationListItem? {
        pinnedRows.first { $0.id == conversationId } ?? rows.first { $0.id == conversationId }
    }

    private var people: [Member] { members.workers() }

    /// Everybody a conversation can go to, and nobody.
    var assignChoices: [RecordSubAction] {
        let you = AppStrings.translate(locale, "inbox.assigneeYou")
        let teammate = AppStrings.translate(locale, "inbox.teammateFallback")
        var choices = [
            RecordSubAction(id: Self.unassignedChoice, labelKey: "recordMenu.unassigned")
        ]
        choices += people.map { member in
            let name = member.display_name.isBlank ? teammate : member.display_name
            let suffix = member.user_id == meUserId ? " (\(you))" : ""
            return RecordSubAction(id: member.user_id, label: name + suffix)
        }
        return choices
    }

    /// What the inbox row offers: the same list the thread's sheet draws, minus what a
    /// row cannot do. It has no gallery to open and no catch-up to run, and it does not
    /// carry the number's blocked or opted-out state, so those are not offered here
    /// rather than offered on a guess.
    func actions(for row: ConversationListItem, viewer: RecordViewer) -> [RecordAction] {
        let owner = row.assigned_user_id
        return conversationActions(
            ConversationActionsInput(
                unread: row.unread,
                closed: row.status == ConversationStatus.closed,
                waiting: row.status == ConversationStatus.waiting,
                urgent: isConversationFlaggedUrgent(emergencyAt: row.emergency_at, closedAt: row.closed_at),
                pinned: row.pinned_at != nil,
                hasReminder: isSnoozed(row.snoozed_until),
                muted: row.muted == true,
                followed: row.followed == true,
                hears: row.followed == true || owner == nil || owner == meUserId,
                spam: row.is_spam,
                blocked: nil,
                optOut: nil,
                viewer: viewer,
                surface: ConversationSurface(
                    // Pressing the row already opens it.
                    canOpen: false,
                    hasCatchUp: false
                ),
                assignChoices: assignChoices,
                hasTeammates: members.hasTeammates,
                laterChoices: laterChoices(laterKind(row.last_message?.direction), locale: locale),
                allowedActions: row.allowed_actions
            )
        )
    }

    /// Run one action from the row's menu. `subId` is the chosen person, duration or instant.
    func runRowAction(
        _ row: ConversationListItem,
        actionId: String,
        subId: String?
    ) {
        clearBulkSelection()
        func call(_ work: @escaping () async throws -> Void) {
            Task {
                do {
                    try await work()
                    await refreshFirstPage()
                } catch {
                    notify(error.userMessage)
                }
            }
        }
        let companyId = self.companyId
        let repo = self.repo
        switch actionId {
        case ConversationActionId.markRead, ConversationActionId.markUnread:
            toggleRead(row)
        case ConversationActionId.notUrgent:
            call { _ = try await repo.setEmergencyAt(companyId: companyId, conversationId: row.id, at: nil) }
        case ConversationActionId.stopWaiting:
            setRowStatus(row.id, status: ConversationStatus.open, from: row.status, announce: false)
        case ConversationActionId.close, ConversationActionId.reopen:
            let closed = row.status == ConversationStatus.closed
            setRowStatus(
                row.id,
                status: closed ? ConversationStatus.open : ConversationStatus.closed,
                from: row.status,
                announce: true
            )
        case ConversationActionId.assign:
            assignRow(row.id, userId: subId == Self.unassignedChoice ? nil : subId)
        case ConversationActionId.pin:
            call {
                _ = try await repo.setConversationPinned(
                    companyId: companyId,
                    conversationId: row.id,
                    pinned: row.pinned_at == nil
                )
            }
        case ConversationActionId.later:
            guard let until = subId else { return }
            if until == ConversationChoiceId.whenTheyReply {
                setRowStatus(row.id, status: ConversationStatus.waiting, from: row.status, announce: false)
                return
            }
            let kind = laterKind(row.last_message?.direction)
            call {
                try await repo.snooze(
                    companyId: companyId,
                    conversationId: row.id,
                    untilISO: until,
                    kind: kind
                )
            }
        case ConversationActionId.unsnooze:
            call { try await repo.unsnooze(companyId: companyId, conversationId: row.id) }
        case ConversationActionId.mute:
            guard let duration = subId else { return }
            if duration == ConversationChoiceId.unfollow {
                call { try await repo.setFollowing(companyId: companyId, conversationId: row.id, follow: false) }
                return
            }
            call {
                _ = try await repo.muteConversation(
                    companyId: companyId,
                    conversationId: row.id,
                    duration: duration
                )
            }
        case ConversationActionId.unmute:
            call { try await repo.unmuteConversation(companyId: companyId, conversationId: row.id) }
        case ConversationActionId.follow:
            call { try await repo.setFollowing(companyId: companyId, conversationId: row.id, follow: true) }
        case ConversationActionId.spam:
            call {
                _ = try await repo.setSpam(
                    companyId: companyId,
                    conversationId: row.id,
                    spam: !row.is_spam
                )
            }
        case ConversationActionId.delete:
            let deletion = RecordDeletionRepository(api: repo.api)
            Task {
                do {
                    try await deletion.deleteConversation(companyId: companyId, conversationId: row.id)
                    await refreshFirstPage()
                    notifyUndoable(
                        AppStrings.translate(locale, "thread.conversationDeleted")
                    ) { [weak self] in
                        self?.restoreConversations([row.id])
                    }
                } catch {
                    notify(error.userMessage)
                }
            }
        default:
            break
        }
    }

    /// Clear the unread dot locally the moment a thread opens.
    func markLocallyRead(_ conversationId: String) {
        rows = rows.map { row in
            var updated = row
            if row.id == conversationId { updated.unread = false }
            return updated
        }
        pinnedRows = pinnedRows.map { row in
            var updated = row
            if row.id == conversationId { updated.unread = false }
            return updated
        }
    }

    /// Set the unread dot locally on both the main and pinned windows — the
    /// read/unread swipe's optimistic flip (and its revert on failure).
    private func setLocalUnread(_ conversationId: String, unread: Bool) {
        rows = rows.map { row in
            var updated = row
            if row.id == conversationId { updated.unread = unread }
            return updated
        }
        pinnedRows = pinnedRows.map { row in
            var updated = row
            if row.id == conversationId { updated.unread = unread }
            return updated
        }
    }

    /// Leading-swipe read/unread toggle, server-backed both ways: an unread row
    /// gets the SAME read receipt the thread posts on open (POST /read); a read
    /// row drops the caller's watermark (DELETE /read) so the dot survives
    /// revalidation and syncs everywhere. The local flip paints first; a failure
    /// reverts it and toasts. The Android InboxTab.toggleRead twin.
    // MARK: - #275 multi-select
    //
    // `bulkSelection` is either the ids the user pointed at or the filter-wide mode
    // the SERVER resolves — see BulkSelection.swift for why those are different
    // things and why the bar never shows a number it was not told. Named
    // `bulkSelection` rather than `selection` because the view already has a
    // `selection` binding, and that one is the navigation selection.

    private(set) var bulkSelection: BulkSelection = .empty
    private(set) var bulkRunning = false

    /// Whether another page exists. The escalation to "all matching this filter" is
    /// only offered when it would reach MORE than what is on screen.
    var hasMorePages: Bool { cursor != nil }

    func toggleBulkSelected(_ conversationId: String) {
        bulkSelection = bulkSelection.toggling(conversationId, loadedIds: rows.map(\.id))
    }

    func selectAllLoaded() {
        bulkSelection = selectLoaded(rows.map(\.id))
    }

    func selectAllMatchingFilter() {
        bulkSelection = .filter
    }

    func clearBulkSelection() {
        bulkSelection = .empty
    }

    /// Run one bulk action over the current selection, then say what actually
    /// happened.
    ///
    /// The message comes from the RESPONSE, never the selection: those two differ
    /// whenever a row was on a denied number, already gone, or past the cap, and
    /// #275 requires that difference be named rather than swallowed. The reversible
    /// actions carry one Undo for the whole operation.
    /// `one` and `many` are catalogue keys for what happened, to one conversation and
    /// to any other number of them.
    func runBulk(
        action: String,
        one: String,
        many: String,
        targetStatus: String? = nil,
        targetSpam: Bool? = nil,
        targetUserId: String? = nil,
        targetTagId: String? = nil,
        unassign: Bool = false
    ) {
        let ids = bulkSelection.idsOrNil
        let filter = listFilter
        Task {
            bulkRunning = true
            do {
                let result = try await repo.bulkConversations(
                    companyId: companyId,
                    action: action,
                    ids: ids,
                    filter: filter,
                    targetStatus: targetStatus,
                    targetSpam: targetSpam,
                    targetUserId: targetUserId,
                    targetTagId: targetTagId,
                    unassign: unassign
                )
                clearBulkSelection()
                await refreshFirstPage()
                let message = bulkResultMessage(
                    one: one,
                    many: many,
                    applied: result.applied.count,
                    failed: result.failed.count,
                    matched: result.matched,
                    capped: result.capped,
                    locale: locale
                )
                if let plan = bulkUndoPlan(result, targetTagId: targetTagId) {
                    notifyUndoable(message) { [weak self] in
                        self?.runBulkUndo(plan)
                    }
                } else {
                    notify(message)
                }
            } catch {
                notify(error.userMessage)
            }
            bulkRunning = false
        }
    }

    /// `choiceId` is one of `assignChoices`.
    func assignSelected(_ choiceId: String) {
        let unassign = choiceId == Self.unassignedChoice
        runBulk(
            action: "assign",
            one: unassign ? "inbox.bulkUnassignedOne" : "inbox.bulkAssignedOne",
            many: unassign ? "inbox.bulkUnassignedMany" : "inbox.bulkAssignedMany",
            targetUserId: unassign ? nil : choiceId,
            unassign: unassign
        )
    }

    /// #691: the picked conversations to the Trash. Only named rows, never a whole filter.
    func deleteSelected() {
        guard let ids = bulkSelection.idsOrNil else { return }
        Task {
            bulkRunning = true
            do {
                let deleted = try await RecordDeletionRepository(api: repo.api)
                    .deleteConversations(companyId: companyId, ids: ids)
                clearBulkSelection()
                await refreshFirstPage()
                let message = bulkResultMessage(
                    one: "inbox.bulkDeletedOne",
                    many: "inbox.bulkDeletedMany",
                    applied: deleted.count,
                    failed: ids.count - deleted.count,
                    matched: ids.count,
                    capped: false,
                    locale: locale
                )
                if deleted.isEmpty {
                    notify(message)
                } else {
                    notifyUndoable(message) { [weak self] in self?.restoreConversations(deleted) }
                }
            } catch {
                notify(error.userMessage)
            }
            bulkRunning = false
        }
    }

    private func restoreConversations(_ ids: [String]) {
        let deletion = RecordDeletionRepository(api: repo.api)
        Task {
            do {
                var missed = 0
                for id in ids {
                    let restored = try await deletion.restore(
                        companyId: companyId, kind: .conversation, id: id
                    )
                    missed += restored.scheduled_missed ?? 0
                }
                if missed > 0 {
                    let restored = RestoredRecord(scheduled_missed: missed)
                    notify(restored.notice(locale: locale, fallback: "trash.restored"))
                }
            } catch {
                notify(error.userMessage)
            }
            await refreshFirstPage()
        }
    }

    /// Replay a plan's groups back, then re-read the page. An undo raises no toast:
    /// a toast for the undo of a toast is noise.
    private func runBulkUndo(_ plan: [BulkUndoGroup]) {
        Task {
            do {
                for group in plan {
                    _ = try await repo.bulkConversations(
                        companyId: companyId,
                        action: group.action,
                        ids: group.ids,
                        targetStatus: group.targetStatus,
                        targetSpam: group.targetSpam,
                        targetUserId: group.targetUserId,
                        targetTagId: group.targetTagId,
                        unassign: group.unassign
                    )
                }
                await refreshFirstPage()
            } catch {
                notify(error.userMessage)
            }
        }
    }

    func toggleRead(_ row: ConversationListItem) {
        let wasUnread = row.unread
        setLocalUnread(row.id, unread: !wasUnread)
        Task {
            do {
                if InboxReadSwipe.marksRead(unread: wasUnread) {
                    try await repo.markRead(companyId: companyId, conversationId: row.id)
                } else {
                    try await repo.markUnread(companyId: companyId, conversationId: row.id)
                }
            } catch {
                setLocalUnread(row.id, unread: wasUnread)
                notify(error.userMessage)
            }
        }
    }

    // MARK: Search

    func runSearch() {
        let q = query.trimmingCharacters(in: .whitespaces)
        if q.count < 2 {
            searchState = nil
            return
        }
        searchSeq += 1
        let seq = searchSeq
        if case .ready? = searchState {} else { searchState = .loading }
        Task {
            do {
                let result = try await searchApi.search(companyId: companyId, q: q)
                if seq == searchSeq { searchState = .ready(result) }
            } catch {
                if seq == searchSeq { searchState = .failed(error.userMessage) }
            }
        }
    }

    /// Conversations arm load-more (other arms are first-page-only).
    func searchMore() {
        guard case .ready(let current)? = searchState,
              let nextCursor = current.next_cursor,
              !searchLoadingMore
        else { return }
        searchLoadingMore = true
        let seq = searchSeq
        Task {
            do {
                let more = try await searchApi.search(
                    companyId: companyId,
                    q: query.trimmingCharacters(in: .whitespaces),
                    cursor: nextCursor
                )
                if seq == searchSeq {
                    searchState = .ready(
                        SearchResult(
                            conversations: appendPage(
                                current.conversations,
                                more.conversations
                            ) { $0.matched_message_id },
                            contacts: current.contacts,
                            tasks: current.tasks,
                            attachments: current.attachments,
                            templates: current.templates,
                            // Declared BEFORE next_cursor in SearchResult, and
                            // a memberwise init takes arguments in declaration
                            // order — placing this anywhere else does not
                            // compile.
                            voicemails: current.voicemails,
                            next_cursor: more.next_cursor
                        )
                    )
                }
            } catch {
                // Quiet — "More results" stays tappable.
            }
            searchLoadingMore = false
        }
    }
}

// MARK: - List UI

@MainActor
private struct InboxList: View {
    @AppStorage("inbox_compact") private var compact = false
    let graph: AppGraph
    let companyId: String
    let me: Me
    var phoneLineId: String? = nil
    var onlyLine: PhoneNumberSummary? = nil
    var showsScheduled = false
    /// List highlight only (the split view is gone in #186); opens route up.
    @Binding var selection: String?
    /// (conversationId, highlightMessageId?) — the highlight rides search hits.
    let onOpen: @MainActor (String, String?) -> Void
    let onOpenTask: @MainActor (String) -> Void
    let onTextContact: @MainActor (String) -> Void
    let onCompose: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    @State private var controller: InboxController?
    @State private var filterSheetOpen = false
    @State private var searchOpen = false
    @State private var assignFor: ConversationListItem?
    /// #295: the whole notice, not just its text — the old `String?` discarded
    /// the action, so an Undo could never have been shown here.
    @State private var visibleNotice: ThreadNotice?
    @State private var noticeDismissTask: Task<Void, Never>?
    /// #280 saved views.
    @State private var savedViewSheetOpen = false
    /// #508: the last destination token this list has landed on, so a command
    /// republished to a fresh subscriber cannot re-apply a filter the reader has
    /// since changed by hand.
    @State private var appliedDestinationToken: Int?

    private var lines: [(id: String, label: String)] {
        guard phoneLineId == nil else { return [] }
        return (me.company?.numbers ?? []).compactMap { number in
            number.number_e164.map { (number.id, MergeFields.formatNanpNumber($0)) }
        }
    }

    var body: some View {
        ZStack(alignment: .bottom) {
            Group {
                if let controller {
                    if showsScheduled {
                        scheduledBody(controller)
                    } else {
                        listBody(controller)
                    }
                } else {
                    ListSkeleton(rows: 7, avatar: true, lines: 2)
                }
            }
            if let visibleNotice {
                ToastView(notice: visibleNotice) {
                    self.visibleNotice = nil
                }
                .padding(.bottom, 12)
            }
        }
        .selectionBar(isShown: controller.map(isSelecting) ?? false) {
            if let controller {
                BulkSelectionBar(controller: controller, viewer: viewer)
            }
        }
        .background(BrandColor.canvas)
        .onChange(of: controller?.notice?.id) { _, _ in
            guard let notice = controller?.notice else { return }
            visibleNotice = notice
            noticeDismissTask?.cancel()
            noticeDismissTask = Task {
                // #295 point 4: an undoable notice stays up longer than a bare
                // one. Three seconds is fine for "Copied"; it is not fine for the
                // only chance to reverse a mis-swipe, and the person doing the
                // mis-swiping is on a ladder holding a phone.
                //
                // Ten seconds matches Android's SnackbarDuration.Long, which its
                // notice host already picks for exactly this case. It is
                // deliberately LONGER than the web primitive's 5s: web undo
                // follows a deliberate click with a mouse, a phone undo follows a
                // gesture you can make by accident. The platform difference is
                // the point, not a drift. See docs/UNDO-AUDIT.md.
                try? await Task.sleep(for: .seconds(notice.seconds))
                if !Task.isCancelled { visibleNotice = nil }
            }
        }
        // #228: the controller says its own sentences (the swipe notices, the
        // bulk result), so it is told the reader's language here — and told
        // again whenever it changes, because the setting is a person's and can
        // be changed while this screen is up.
        .onChange(of: appLocale) { _, next in controller?.locale = next }
        .onChange(of: phoneLineId) { _, next in controller?.selectShellLine(next) }
        .onChange(of: showsScheduled) { _, shown in
            if shown { controller?.refreshScheduled() }
        }
        .onChange(of: AskToText.shared.answers) {
            if showsScheduled { controller?.refreshScheduled() }
        }
        .task(id: companyId) {
            if controller == nil {
                let created = InboxController(
                    api: graph.api,
                    companyId: companyId,
                    meUserId: me.user_id
                )
                created.locale = appLocale
                controller = created
                created.selectShellLine(phoneLineId)
                created.start()
            } else {
                controller?.locale = appLocale
            }
            // #508: the command may have arrived before this list had a
            // controller to apply it to — the response-time card's tap creates
            // this view and publishes in the same beat. Both paths call the
            // same function, and whichever runs second is the one that lands.
            applyDestination(AppRouter.shared.inboxDestination)
        }
        // #508: the inbox owns its own filters, so it consumes the destination
        // half of the command itself; the shell only switched the tab. The
        // published VALUE is what gets read — a @Published emits in `willSet`,
        // so `AppRouter.shared.inboxDestination` still holds the previous one
        // inside this closure.
        .onReceive(AppRouter.shared.$inboxDestination) { applyDestination($0) }
        .task(id: companyId) {
            for await event in await graph.realtime.events()
                where ["message.created", "conversation.updated", "contact.changed"].contains(event.event)
                    || event.isReadBy(me.user_id) {
                controller?.scheduleRealtimeRefresh()
            }
        }
        .task(id: companyId) {
            for await _ in await graph.realtime.reconnected() {
                controller?.refreshAfterReconnect()
            }
        }
        // #215 Part A: re-sort/refetch page 1 on foreground so a row that moved
        // (or an unread that landed) while backgrounded is never stale.
        .resyncOnForeground { _ = controller?.refreshAfterReconnect() }
    }

    /// #508: land on a filter another surface asked for, once per token.
    ///
    /// Clearing the command afterwards is what stops a stale one landing on a
    /// list rebuilt later — the dedupe token lives in `@State` and dies with the
    /// view, so an uncleared command would re-apply on the next one. Deferred to
    /// the next tick because a `@Published` is mid-`willSet` when this runs.
    @MainActor
    private func applyDestination(_ destination: InboxDestination?) {
        guard let controller, let destination,
              destination.token != appliedDestinationToken else { return }
        appliedDestinationToken = destination.token
        switch destination.filter {
        case .awaiting: controller.landOnAwaiting()
        }
        Task { @MainActor in AppRouter.shared.inboxDestination = nil }
    }

    private var startAssigning: (@MainActor (ConversationListItem) -> Void)? {
        guard viewer.canWrite else { return nil }
        return { assignFor = $0 }
    }

    private var viewer: RecordViewer {
        RecordViewer(role: me.memberships.first(where: { $0.company_id == companyId })?.role)
    }

    private func isSelecting(_ controller: InboxController) -> Bool {
        guard !showsScheduled, case .ready = controller.state else { return false }
        return !controller.searching && !controller.bulkSelection.isEmpty
    }

    private func scheduledBody(_ controller: InboxController) -> some View {
        ScheduledList(
            rows: controller.scheduled,
            loadState: controller.scheduledLoad,
            onRetry: controller.refreshScheduled,
            onOpenConversation: { id in
                controller.markLocallyRead(id)
                onOpen(id, nil)
            },
            onCancel: { controller.cancelScheduled($0) }
        )
    }

    @ViewBuilder
    private func listBody(_ controller: InboxController) -> some View {
        @Bindable var controller = controller
        let queue = graph.outbox.store.all().filter { row in
            row.companyId == companyId && row.what != .done && (row.ownerUserId == nil || row.ownerUserId == me.user_id)
        }
        let outboxStatuses = Dictionary(grouping: queue, by: \.conversationId)
            .mapValues { rows in rows.contains(where: \.blocked) }
        let waiting = graph.outbox.store.waitingStarts(.firstText, companyId: companyId, userId: me.user_id)
        let searchVisible = searchOpen || !controller.query.isEmpty
        let views = viewsModel(controller)
        VStack(spacing: 0) {
            InboxHeader(
                queue: controller.tab,
                views: views,
                onQueue: { queue, leavingView in controller.selectTab(queue, leavingView: leavingView) },
                searchOpen: searchVisible,
                onSearch: {
                    searchOpen = !searchVisible
                    controller.query = ""
                },
                // A saved view's name already says what is filtered.
                filterCount: views.activeId == nil ? controller.activeFilterCount : 0,
                onFilter: { filterSheetOpen = true },
                compact: $compact,
                onlyLine: onlyLine,
                isPicking: isSelecting(controller),
                onCompose: viewer.canReach ? onCompose : nil
            )

            if searchVisible {
                searchField(controller)
                    .padding(.horizontal, 18)
                    .padding(.bottom, 10)
            }

            if controller.searching {
                SearchResultsPane(
                    controller: controller,
                    selection: $selection,
                    onOpenConversation: { id, highlight in
                        controller.markLocallyRead(id)
                        AppRouter.shared.pendingFindQuery = highlight == nil ? nil : controller.query
                        onOpen(id, highlight)
                    },
                    onOpenTask: onOpenTask,
                    onTextContact: onTextContact
                )
            } else {
                ActiveFilterChips(
                    chips: activeFilterChips(controller),
                    onClearAll: { controller.clearSecondaryFilters() }
                )

                // #476: first-run guidance, above the list and OUTSIDE the
                // state switch below. Inside it the card would vanish for a
                // brand-new workspace, which is its entire audience.
                GettingStartedCard(
                    graph: graph,
                    companyId: companyId,
                    me: me,
                    latestConversationId: (controller.rows + controller.pinnedRows)
                        .max { $0.last_message_at < $1.last_message_at }?.id,
                    onOpenConversation: { onOpen($0, nil) }
                )
                    .padding(.horizontal, 18)

                switch controller.state {
                case .loading:
                    ListSkeleton(rows: 7, avatar: true, lines: 2)
                case .failed(let message):
                    if !waiting.isEmpty {
                        List { WaitingStarts(outbox: graph.outbox, rows: waiting, kind: .firstText) }
                            .listStyle(.plain)
                            .scrollContentBackground(.hidden)
                    }
                    LoadError(message: message) { _ = controller.reload(showLoading: true) }
                case .ready:
                    ConversationListPane(
                        controller: controller,
                        outbox: graph.outbox,
                        waiting: waiting,
                        compact: compact,
                        outboxStatuses: outboxStatuses,
                        selection: $selection,
                        onOpen: { id in
                            controller.markLocallyRead(id)
                            onOpen(id, nil)
                        },
                        onAssign: startAssigning,
                        viewer: viewer
                    )
                }
            }
        }
        .background(BrandColor.canvas)
        // Debounced search over the query field.
        .task(id: controller.query) {
            if !controller.query.isEmpty {
                try? await Task.sleep(for: .milliseconds(300))
                if Task.isCancelled { return }
            }
            controller.runSearch()
        }
        // `controller` is already unwrapped in this branch of the body, so
        // these take it directly rather than re-binding an optional.
        .sheet(isPresented: $savedViewSheetOpen) {
            SaveViewSheet(
                controller: controller,
                // Computed HERE rather than in the sheet's init: `body` is
                // MainActor-isolated and a View's init is not, so reading the
                // controller's state from an initialiser is a concurrency
                // error under Swift 6.
                suggestedName: suggestViewName(
                    controller.currentSelection,
                    assigneeName: controller.assignee?.display_name,
                    tagName: controller.tag?.name,
                    lineLabel: lines.first { $0.id == controller.lineId }?.label,
                    locale: appLocale
                ),
                canShare: canShareSavedViews && controller.members.hasTeammates,
                onClose: { savedViewSheetOpen = false }
            )
        }
        .sheet(isPresented: $filterSheetOpen) {
            InboxFilterSheet(controller: controller, meUserId: me.user_id, lines: lines)
        }
        // The row swipe's Assign — the thread's picker, the thread's mutation.
        .sheet(
            isPresented: Binding(
                get: { assignFor != nil },
                set: { if !$0 { assignFor = nil } }
            )
        ) {
            if let row = assignFor {
                AssigneePickerSheet(
                    members: controller.members,
                    meUserId: me.user_id,
                    selectedUserId: row.assigned_user_id
                ) { userId in
                    assignFor = nil
                    if userId != row.assigned_user_id {
                        controller.assignRow(row.id, userId: userId)
                    }
                }
            }
        }
    }

    private func searchField(_ controller: InboxController) -> some View {
        @Bindable var controller = controller
        return inboxSearchField($controller.query, locale: appLocale)
    }
}

/// What is shown, then search, filter, the menu and New.
@MainActor
private struct InboxHeader: View {
    let queue: InboxStatusTab
    let views: ListViewsModel
    /// The status picked, and whether a saved view was on.
    let onQueue: @MainActor (InboxStatusTab, Bool) -> Void
    let searchOpen: Bool
    let onSearch: @MainActor () -> Void
    let filterCount: Int
    let onFilter: @MainActor () -> Void
    @Binding var compact: Bool
    var onlyLine: PhoneNumberSummary?
    var isPicking = false
    /// Nil for somebody who can't text customers.
    let onCompose: (@MainActor () -> Void)?

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        let large = dynamicTypeSize.isAccessibilitySize
        let layout = large
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(spacing: 4))
        layout {
            ListShownPicker(
                title: t("inbox.title"),
                queues: InboxStatusTab.allCases.map { SelectOption($0, title: $0.title(appLocale)) },
                queue: queue,
                views: views,
                onQueue: { onQueue($0, views.activeId != nil) }
            )
            if !large { Spacer(minLength: 0) }
            buttons
                .fixedSize()
                .stepsAside(isPicking: isPicking)
        }
        .padding(.horizontal, 18)
        .padding(.bottom, 8)
    }

    private var buttons: some View {
        HStack(spacing: 4) {
            PaperIconButton(
                systemImage: "magnifyingglass",
                label: t("inbox.searchAria"),
                foreground: searchOpen ? BrandColor.ink : BrandColor.muted700,
                action: onSearch
            )
            .accessibilityAddTraits(searchOpen ? .isSelected : [])
            ListFilterButton(count: filterCount, onTap: onFilter)
            SelectField(
                options: [
                    SelectOption(false, title: t("inbox.displayPreview")),
                    SelectOption(true, title: t("inbox.displayCompact")),
                ],
                selected: compact,
                label: t("inbox.displayOptions"),
                showsDetail: false,
                triggerIcon: "ellipsis",
                onlyLine: onlyLine,
                onSelect: { compact = $0 }
            )
            if let onCompose {
                HeaderMainAction(systemImage: "pencil", label: t("inbox.composeAria"), action: onCompose)
            }
        }
    }

    private func t(_ key: String) -> String {
        AppStrings.translate(appLocale, key)
    }
}

/// The inbox's search box, shared with the audit fixture.
private func inboxSearchField(_ query: Binding<String>, locale: String) -> some View {
    SearchField(
        query: query,
        placeholder: AppStrings.translate(locale, "inbox.searchPlaceholder"),
        maxLength: 200,
        clearLabel: AppStrings.translate(locale, "inbox.clearSearchAria")
    )
}

@MainActor
private struct ConversationListPane: View {
    let controller: InboxController
    let outbox: OutboxCoordinator
    /// D351: first texts that wait for a signal.
    let waiting: [QueuedSend]
    let compact: Bool
    let outboxStatuses: [String: Bool]
    @Binding var selection: String?
    let onOpen: @MainActor (String) -> Void
    /// Nil for somebody who can only look.
    let onAssign: (@MainActor (ConversationListItem) -> Void)?
    /// #712: what this member may do to a conversation, for the single-row menu.
    let viewer: RecordViewer

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        let empty = controller.rows.isEmpty && controller.pinnedRows.isEmpty
        if empty, waiting.isEmpty {
            // A List so pull-to-refresh works from the empty state too.
            List {
                EmptyState(title: emptyLabel)
                    .padding(.top, 72)
                    .listRowSeparator(.hidden)
                    .listRowBackground(BrandColor.canvas)
            }
            .listStyle(.plain)
            .scrollContentBackground(.hidden)
            .background(BrandColor.canvas)
            .refreshable { await controller.refreshFirstPage() }
        } else {
            List(selection: $selection) {
                WaitingStarts(outbox: outbox, rows: waiting, kind: .firstText)
                if !controller.pinnedRows.isEmpty {
                    Section {
                        ForEach(controller.pinnedRows, id: \.id) { row in
                            rowCell(row, pinned: true)
                                .lastRowLine(hidden: row.id == controller.pinnedRows.last?.id)
                        }
                    } header: {
                        SectionHeader(
                            label: AppStrings.translate(appLocale, "inbox.sectionPinned")
                        )
                    }
                }
                Section {
                    ForEach(Array(controller.rows.enumerated()), id: \.element.id) { index, row in
                        rowCell(row)
                            .onAppear {
                                if index >= controller.rows.count - 5 {
                                    controller.loadMore()
                                }
                            }
                    }
                    if controller.loadingMore {
                        HStack {
                            Spacer()
                            ProgressView()
                            Spacer()
                        }
                        .listRowSeparator(.hidden)
                        .listRowBackground(BrandColor.canvas)
                    }
                } header: {
                    if !(controller.pinnedRows.isEmpty && waiting.isEmpty), !controller.rows.isEmpty {
                        SectionHeader(
                            label: AppStrings.translate(
                                appLocale, "inbox.sectionConversations"
                            )
                        )
                    }
                }
            }
            .listStyle(.plain)
            .scrollContentBackground(.hidden)
            .background(BrandColor.canvas)
            // The reconnect path's first-page refetch, on demand.
            .refreshable { await controller.refreshFirstPage() }
        }
    }

    private func assigneeName(_ row: ConversationListItem) -> String? {
        guard let userId = row.assigned_user_id, controller.members.hasTeammates else { return nil }
        if let name = controller.members.first(where: { $0.user_id == userId })?.display_name,
           !name.isBlank {
            return name
        }
        let fallback = userId == controller.meUserId ? "inbox.assigneeYou" : "inbox.teammateFallback"
        return AppStrings.translate(appLocale, fallback)
    }

    /// One row + its swipe actions. Done/Reopen IS the close/open status flip
    /// (product vocabulary: "Done" == closed — the web removed the redundant
    /// separate control); Assign opens the thread's assignee picker.
    private func rowCell(_ row: ConversationListItem, pinned: Bool = false) -> some View {
        let closed = row.status == ConversationStatus.closed
        // #275: in selection mode a tap toggles rather than opens. That is the
        // convention and also the only workable one — long-pressing every row would
        // be worse than the tedium this replaces.
        let selecting = !controller.bulkSelection.isEmpty
        let picked = controller.bulkSelection.isRowSelected(row.id)
        return ConversationRow(
            row: row, assigneeName: assigneeName(row), outboxBlocked: outboxStatuses[row.id],
            isBlocked: controller.blockedPhones.contains(row.contact.phone_e164), compact: compact,
            isPicked: selecting ? picked : nil
        ) {
            if selecting {
                controller.toggleBulkSelected(row.id)
            } else {
                onOpen(row.id)
            }
        }
            .tag(row.id)
            // #275: long-press starts selection mode.
            .onLongPressGesture { controller.toggleBulkSelected(row.id) }
            .listRowBackground(
                picked
                    ? PickedMark.rowTint
                    : (pinned ? BrandColor.cream : BrandColor.paper)
            )
            .listRowSeparatorTint(BrandColor.inset)
            // Leading read/unread toggle (#185/#186 parity): mark read when
            // unread, mark unread when read. A shortcut only — the row tap and
            // the thread still mark read the ordinary way.
            .swipeActions(edge: .leading, allowsFullSwipe: true) {
                if !selecting {
                    Button {
                        Haptics.tap()
                        controller.toggleRead(row)
                    } label: {
                        Label(
                            InboxReadSwipe.title(unread: row.unread, locale: appLocale),
                            systemImage: InboxReadSwipe.symbol(unread: row.unread)
                        )
                    }
                    .tint(Color(.systemGray))
                }
            }
            // #722: no close or reopen swipe where the server will not take it, and
            // then a full swipe must not fall through to Assign.
            .swipeActions(edge: .trailing, allowsFullSwipe: row.statusToggleAllowed) {
                if !selecting, row.statusToggleAllowed {
                    Button {
                        // A full swipe COMMITS — the row leaves the list. On a
                        // swipe the finger is already moving, so the buzz is what
                        // separates "it took" from "it sprang back".
                        Haptics.confirm()
                        controller.setRowStatus(
                            row.id,
                            status: closed ? ConversationStatus.open : ConversationStatus.closed,
                            // #295: the swipe announces, so a mis-swipe has an Undo —
                            // back to the status the row actually had.
                            from: row.status,
                            announce: true
                        )
                    } label: {
                        Label(
                            closed
                                ? AppStrings.translate(appLocale, "inbox.swipeReopen")
                                : AppStrings.translate(appLocale, "inbox.swipeDone"),
                            systemImage: closed ? "arrow.uturn.backward" : "checkmark"
                        )
                    }
                    .tint(BrandColor.swipeDone)
                }
                if !selecting, controller.members.hasTeammates, let onAssign {
                    Button {
                        Haptics.tap()
                        onAssign(row)
                    } label: {
                        Label(
                            AppStrings.translate(appLocale, "inbox.swipeAssign"),
                            systemImage: "person"
                        )
                    }
                    .tint(Color(.systemGray))
                }
            }
    }

    private var emptyLabel: String {
        // #508: an empty Unanswered list is the best news this screen can give,
        // and "nothing matches these filters" reports it as an absence. Said as
        // the result it is.
        if controller.awaitingOnly {
            return AppStrings.translate(appLocale, "inbox.emptyEveryoneAnswered")
        }
        if controller.hasSecondaryFilters {
            return AppStrings.translate(appLocale, "inbox.emptyNoFilterMatch")
        }
        switch controller.tab {
        case .open: return AppStrings.translate(appLocale, "inbox.emptyNothingWaiting")
        case .closed: return AppStrings.translate(appLocale, "inbox.emptyNoClosed")
        case .all: return AppStrings.translate(appLocale, "inbox.emptyNoConversations")
        }
    }
}

private struct ConversationRow: View {
    let row: ConversationListItem
    /// Who owns this conversation, already resolved to a display name ("You"
    /// for the reader). Nil when nobody has it. In a shared inbox this is the
    /// difference between a list you can triage and one where every row looks
    /// like yours; web and Android both show it, so the row does too.
    var assigneeName: String?
    var outboxBlocked: Bool? = nil
    var isBlocked = false
    var compact = false
    /// Nil outside of picking, when the row opens the conversation.
    var isPicked: Bool?
    let onTap: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    private var name: String {
        row.contact.name ?? formatPhone(row.contact.phone_e164)
    }

    /// When the first text goes out, on a conversation where nothing has been said yet.
    private var firstTextAt: Date? {
        row.last_message == nil ? row.first_text_at.flatMap(parseSnoozeInstant) : nil
    }

    private var snippet: String {
        if let firstTextAt {
            return AppStrings.translate(appLocale, "inbox.rowScheduledFor", ["when": sendAtLabel(firstTextAt, locale: appLocale)])
        }
        return messagePreview(row.last_message, locale: appLocale)
    }

    var body: some View {
        let largeText = textSize.isAccessibilitySize
        let contentLayout = largeText
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(alignment: .top, spacing: 12))
        let detailLayout = largeText
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 6))
        let tagsLayout = largeText ? detailLayout : AnyLayout(HStackLayout(spacing: 4))
        Button(action: onTap) {
            contentLayout {
                if let isPicked {
                    PickedMark(isPicked: isPicked, size: compact ? 32 : 40)
                } else {
                    InitialsAvatar(name: name, size: compact ? 32 : 40)
                }
                VStack(alignment: .leading, spacing: 2) {
                    detailLayout {
                        Text(name)
                            .font(.golos(14, weight: row.unread ? .bold : .medium))
                            .foregroundStyle(BrandColor.ink)
                            .lineLimit(largeText ? nil : 1)
                            .phoneNumberCopyOnHold(row.contact.name == nil ? row.contact.phone_e164 : nil)
                        // #293: normally this row only exists in the Snoozed
                        // view — but it also survives a mid-session return, and
                        // a row that came back with no explanation is what
                        // makes people stop trusting the list. The return time
                        // IS its reason for being here.
                        if let until = row.snoozed_until, isSnoozed(until) {
                            Text(
                                row.snooze_note.map {
                                    "\(snoozeReturnLabel(until, locale: appLocale)), \($0)"
                                } ?? snoozeReturnLabel(until, locale: appLocale)
                            )
                                .font(.golos(10, weight: .bold))
                                .foregroundStyle(BrandColor.muted600)
                                .padding(.horizontal, 7)
                                .padding(.vertical, 2)
                                .background(BrandColor.inset, in: Capsule())
                                .lineLimit(largeText ? nil : 1)
                        }
                        // #694: muted by me. It still counts as unread; it only
                        // stops making noise.
                        if row.muted == true {
                            Image(systemName: "bell.slash")
                                .font(.scaled(IconSize.small, weight: .semibold))
                                .foregroundStyle(BrandColor.muted600)
                                .accessibilityLabel(
                                    AppStrings.translate(appLocale, "thread.mutedBadge")
                                )
                        }
                        if row.is_spam {
                            Text(AppStrings.translate(appLocale, "inbox.spamLabel"))
                                .font(.golos(10, weight: .bold))
                                .foregroundStyle(BrandColor.muted600)
                                .padding(.horizontal, 7)
                                .padding(.vertical, 2)
                                .background(BrandColor.inset, in: Capsule())
                        }
                        // #414 ask 2 — "visibly flagged in the inbox". Same
                        // chip shape as Spam so the row keeps one vocabulary,
                        // in the destructive pair so it is the thing the eye
                        // lands on first. Flagged until the crew CLOSES the
                        // thread: closing is the product's existing word for
                        // "handled", so nothing here invents a second notion
                        // of resolved or lets a timer decide an emergency
                        // stopped mattering.
                        if isConversationFlaggedUrgent(
                            emergencyAt: row.emergency_at,
                            closedAt: row.closed_at
                        ) {
                            UrgentBadge()
                        }
                    }
                    if !snippet.isEmpty || isFailedTextLast {
                        // A message carrying media reads differently at a glance
                        // from one that is only text. The clip shows whenever
                        // there is an attachment, including alongside a caption,
                        // where the label alone would not appear at all.
                        HStack(alignment: .top, spacing: 4) {
                            if isFailedTextLast { failedTextLabel("inbox.rowNotDelivered") }
                            if row.last_message?.has_attachments == true {
                                Image(systemName: "paperclip")
                                    .font(.scaled(9.5))
                                    .foregroundStyle(BrandColor.muted300)
                                    .padding(.top, 2)
                            }
                            if firstTextAt != nil {
                                Image(systemName: "clock")
                                    .font(.scaled(9.5))
                                    .foregroundStyle(BrandColor.muted300)
                                    .padding(.top, 2)
                            }
                            Text(snippet)
                                .font(.golos(12))
                                .foregroundStyle(BrandColor.muted600)
                                .lineLimit(compact && !largeText ? 1 : 2)
                        }
                    }
                    if row.last_outbound_failed_at != nil, !isFailedTextLast, outboxBlocked == nil {
                        failedTextLabel("inbox.rowTextNotDelivered")
                    }
                    if let outboxBlocked {
                        let key = outboxBlocked ? "thread.outboxNotSent" : "thread.outboxQueued"
                        Text(AppStrings.translate(appLocale, key))
                            .font(.golos(11, weight: .semibold))
                            .foregroundStyle(outboxBlocked ? BrandColor.destructive : BrandColor.muted600)
                    }
                    if isBlocked || row.opted_out == true || !shownTags.isEmpty || (!compact && assigneeName != nil) {
                        tagsLayout {
                            if isBlocked { BlockedBadge() }
                            if row.opted_out == true { OptedOutBadge() }
                            ForEach(shownTags.prefix(3), id: \.id) { tag in
                                TagChip(tag: tag)
                            }
                            if shownTags.count > 3 {
                                Text(
                                    AppStrings.translate(
                                        appLocale,
                                        "inbox.tagOverflow",
                                        ["count": String(shownTags.count - 3)]
                                    )
                                )
                                    .font(.golos(10.5, weight: .semibold))
                                    .foregroundStyle(BrandColor.muted500)
                            }
                            if !compact, let assigneeName {
                                HStack(spacing: 4) {
                                    assigneeAvatar(assigneeName)
                                    Text(assigneeName)
                                        .font(.golos(10.5, weight: .semibold))
                                        .foregroundStyle(BrandColor.muted500)
                                        .lineLimit(largeText ? nil : 1)
                                }
                            }
                        }
                        .padding(.top, 2)
                    }
                }
                if !largeText { Spacer() }
                HStack(spacing: 6) {
                    if row.unread { AttentionDot() }
                    Text(relativeTime(row.last_message_at))
                        .exactTime(row.last_message_at)
                        .font(.golos(11))
                        .monospacedDigit()
                        .foregroundStyle(BrandColor.muted300)
                    if compact, let assigneeName {
                        assigneeAvatar(assigneeName)
                    }
                }
                .padding(.top, largeText ? 0 : 2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, compact ? 2 : 6)
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .rowLine(from: largeText ? 0 : (compact ? 32 : 40) + 12)
        // Announce read/unread to VoiceOver — the AttentionDot that conveys it
        // to sighted users isn't otherwise exposed, so read and unread
        // conversations sounded identical. Matches NotificationsView.
        .accessibilityValue(accessibilityValue)
        .accessibilityAddTraits(isPicked == true ? .isSelected : [])
        .accessibilityHint(
            assigneeName.map {
                AppStrings.translate(
                    appLocale, "inbox.rowAssignedToTitle", ["name": $0]
                )
            } ?? ""
        )
    }

    /// A compact row leaves its tags to the full one.
    private var shownTags: [Tag] { compact ? [] : row.tags }

    /// The failed text's own words stand in the row. Beside the customer's
    /// words "Not delivered" would read as theirs.
    private var isFailedTextLast: Bool {
        row.last_outbound_failed_at != nil && row.last_message?.direction == "outbound"
    }

    private func failedTextLabel(_ key: String) -> some View {
        Label(AppStrings.translate(appLocale, key), systemImage: "exclamationmark.triangle")
            .font(.golos(11, weight: .semibold))
            .foregroundStyle(BrandColor.destructive)
    }

    private func assigneeAvatar(_ name: String) -> some View {
        InitialsAvatar(name: name, size: 20, memberId: row.assigned_user_id)
            .accessibilityHidden(true)
    }

    private var accessibilityValue: String {
        var values: [String] = []
        if row.unread { values.append(AppStrings.translate(appLocale, "inbox.rowStateUnread")) }
        if compact, !row.tags.isEmpty {
            values.append(AppStrings.translate(
                appLocale, "inbox.displayTags", ["tags": row.tags.map(\.name).joined(separator: ", ")]
            ))
        }
        return values.joined(separator: ". ")
    }
}

struct TagChip: View {
    let tag: Tag

    var body: some View {
        HStack(spacing: 4) {
            if let tint = tag.color.flatMap(parseHexColor) {
                Circle()
                    .fill(tint)
                    .frame(width: 6, height: 6)
            }
            Text(tag.name)
                .font(.golos(10.5, weight: .semibold))
                .foregroundStyle(BrandColor.muted600)
        }
        .padding(.horizontal, 7)
        .padding(.vertical, 2)
        .background(BrandColor.inset, in: Capsule())
    }
}

/// "#rrggbb" → Color, nil for anything unparseable.
private func parseHexColor(_ hex: String) -> Color? {
    var value = hex
    if value.hasPrefix("#") { value = String(value.dropFirst()) }
    guard value.count == 6, let parsed = UInt32(value, radix: 16) else { return nil }
    return Color(hex: parsed)
}

// MARK: - Filter sheet

/// #711: everything that narrows the inbox beyond the status, behind the Filter button.
@MainActor
struct InboxFilterSheet: View {
    let controller: InboxController
    let meUserId: String
    let lines: [(id: String, label: String)]

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dismiss) private var dismiss

    private func memberName(_ member: Member) -> String {
        if member.user_id == meUserId { return AppStrings.translate(appLocale, "inbox.filterMe") }
        return member.display_name.isBlank
            ? AppStrings.translate(appLocale, "inbox.teammateFallback")
            : member.display_name
    }

    private func option(
        _ title: String,
        selected: Bool,
        member: Member? = nil,
        select: @escaping @MainActor () -> Void
    ) -> some View {
        Button {
            select()
        } label: {
            HStack(spacing: 8) {
                if let member {
                    InitialsAvatar(name: member.display_name, size: 26, memberId: member.user_id)
                        .accessibilityHidden(true)
                }
                Text(title)
                Spacer()
                if selected {
                    Image(systemName: "checkmark")
                        .accessibilityHidden(true)
                }
            }
            .foregroundStyle(BrandColor.ink)
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    var body: some View {
        NavigationStack {
            Form {
                if controller.members.hasTeammates {
                    Section(heading: AppStrings.translate(appLocale, "inbox.filterGroupAssignee")) {
                        option(
                            AppStrings.translate(appLocale, "inbox.filterAnyone"),
                            selected: !controller.assignedToMe && controller.assigneeUserId == nil && !controller.unassignedOnly
                        ) {
                            controller.setAssigneeFilter(nil)
                        }
                        option(
                            AppStrings.translate(appLocale, "inbox.forYouSectionUnassigned"),
                            selected: controller.unassignedOnly
                        ) {
                            controller.setUnassignedFilter()
                        }
                        ForEach(controller.members.filter { $0.deactivated_at == nil }, id: \.user_id) { member in
                            option(
                                memberName(member),
                                selected: controller.assigneeUserId == member.user_id ||
                                    (controller.assignedToMe && member.user_id == meUserId),
                                member: member
                            ) {
                                controller.setAssigneeFilter(member)
                            }
                        }
                    }
                }
                if !controller.allTags.isEmpty {
                    Section(heading: AppStrings.translate(appLocale, "inbox.filterGroupTag")) {
                        option(
                            AppStrings.translate(appLocale, "inbox.filterAnyTag"),
                            selected: controller.tagId == nil
                        ) {
                            controller.setTagFilter(nil)
                        }
                        ForEach(controller.allTags, id: \.id) { tag in
                            option(tag.name, selected: controller.tagId == tag.id) {
                                controller.setTagFilter(tag)
                            }
                        }
                    }
                }
                advancedFilters
            }
            .navigationTitle(AppStrings.translate(appLocale, "inbox.filterAction"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction(placement: .confirmationAction) {
                    Button(AppStrings.translate(appLocale, "common.close")) { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    @ViewBuilder
    private var advancedFilters: some View {
        if lines.count > 1 {
            Picker(
                AppStrings.translate(appLocale, "inbox.filterGroupLine"),
                selection: Binding(
                    get: { controller.lineId ?? "" },
                    set: { controller.setLineFilter($0.isEmpty ? nil : $0) }
                )
            ) {
                Text(AppStrings.translate(appLocale, "inbox.filterAnyLine")).tag("")
                ForEach(lines, id: \.id) { line in
                    Text(line.label).tag(line.id)
                }
            }
        }
        Section {
            Toggle(
                AppStrings.translate(appLocale, "inbox.chipUnanswered"),
                isOn: Binding(
                    get: { controller.awaitingOnly },
                    set: { _ in controller.toggleAwaiting() }
                )
            )
            Toggle(
                AppStrings.translate(appLocale, "inbox.chipUnread"),
                isOn: Binding(
                    get: { controller.unreadOnly },
                    set: { _ in controller.toggleUnread() }
                )
            )
            Toggle(
                AppStrings.translate(appLocale, "inbox.chipSpam"),
                isOn: Binding(
                    get: { controller.spamOnly },
                    set: { _ in controller.toggleSpam() }
                )
            )
            Toggle(
                AppStrings.translate(appLocale, "inbox.chipSnoozed"),
                isOn: Binding(
                    get: { controller.snoozedOnly },
                    set: { _ in controller.toggleSnoozed() }
                )
            )
        }
    }
}

// MARK: - Search results

/// The server wraps what matched in <b>…</b>. It is shown in bold, so a found text says why it was found.
private func foundText(_ snippet: String) -> AttributedString {
    var shown = AttributedString()
    for (index, part) in snippet.replacingOccurrences(of: "</b>", with: "<b>").components(separatedBy: "<b>").enumerated() {
        var piece = AttributedString(part)
        if index % 2 == 1 {
            piece.font = Font.golos(12, weight: .semibold)
            piece.foregroundColor = BrandColor.ink
        }
        shown += piece
    }
    return shown
}

@MainActor
private struct SearchResultsPane: View {
    let controller: InboxController
    /// List highlight only.
    @Binding var selection: String?
    /// (conversationId, highlightMessageId) — opens the thread scrolled to the
    /// matched message with a flash (#186 item 2).
    let onOpenConversation: @MainActor (String, String?) -> Void
    /// A TASK hit opens the TASK, not its conversation (#186 item 2).
    let onOpenTask: @MainActor (String) -> Void
    let onTextContact: @MainActor (String) -> Void

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    /// Dispatch a computed `SearchResultRoute` (the tested routing decision).
    private func dispatch(_ route: SearchResultRoute) {
        switch route {
        case .thread(let id, let highlight): onOpenConversation(id, highlight)
        case .task(let id): onOpenTask(id)
        }
    }

    var body: some View {
        switch controller.searchState {
        case nil, .loading?:
            ListSkeleton(rows: 7, avatar: true, lines: 2)
        case .failed(let message)?:
            LoadError(message: message) { controller.runSearch() }
        case .ready(let result)?:
            resultsList(result)
        }
    }

    @ViewBuilder
    private func resultsList(_ result: SearchResult) -> some View {
        let empty = result.conversations.isEmpty && result.contacts.isEmpty &&
            result.tasks.isEmpty && result.attachments.isEmpty && result.templates.isEmpty
            && result.voicemails.isEmpty
        if empty {
            EmptyState(
                title: AppStrings.translate(
                    appLocale,
                    "inbox.searchNoMatches",
                    ["query": controller.query.trimmingCharacters(in: .whitespaces)]
                ),
                fill: true
            )
        } else {
            List(selection: $selection) {
                if !result.conversations.isEmpty {
                    Section {
                        ForEach(result.conversations, id: \.matched_message_id) { hit in
                            conversationHit(hit)
                                .rowLine(from: 49)
                                .listRowBackground(BrandColor.paper)
                                .listRowSeparatorTint(BrandColor.inset)
                                .lastRowLine(hidden: result.next_cursor == nil && hit.matched_message_id == result.conversations.last?.matched_message_id)
                        }
                        if result.next_cursor != nil {
                            Button(
                                controller.searchLoadingMore
                                    ? AppStrings.translate(
                                        appLocale, "inbox.searchLoadingMore"
                                    )
                                    : AppStrings.translate(
                                        appLocale, "inbox.searchMoreResults"
                                    )
                            ) {
                                controller.searchMore()
                            }
                            .buttonStyle(.secondary)
                            .controlSize(.small)
                            .disabled(controller.searchLoadingMore)
                            .listRowBackground(BrandColor.paper)
                            .listRowSeparatorTint(BrandColor.inset)
                            .lastRowLine(hidden: true)
                        }
                    } header: {
                        SectionHeader(
                            label: AppStrings.translate(
                                appLocale, "inbox.searchHeadingConversations"
                            )
                        )
                    }
                }
                if !result.contacts.isEmpty {
                    Section {
                        ForEach(result.contacts, id: \.id) { contact in
                            contactHit(contact)
                                .rowLine(from: 49)
                                .listRowBackground(BrandColor.paper)
                                .listRowSeparatorTint(BrandColor.inset)
                                .lastRowLine(hidden: contact.id == result.contacts.last?.id)
                        }
                    } header: {
                        SectionHeader(
                            label: AppStrings.translate(
                                appLocale, "inbox.searchHeadingContacts"
                            )
                        )
                    }
                }
                if !result.tasks.isEmpty {
                    Section {
                        ForEach(result.tasks, id: \.id) { task in
                            Button {
                                // The TASK opens its detail — not its thread.
                                dispatch(InboxSearchRouting.route(forTask: task))
                            } label: {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(task.title)
                                        .font(.golos(13, weight: .semibold))
                                        .foregroundStyle(BrandColor.ink)
                                    if let line = task.matched_line {
                                        Text(line)
                                            .font(.golos(11.5))
                                            .foregroundStyle(BrandColor.muted600)
                                            .lineLimit(2)
                                    }
                                    if task.done {
                                        Text(AppStrings.translate(appLocale, "inbox.taskDone"))
                                            .font(.golos(11))
                                            .foregroundStyle(BrandColor.muted400)
                                    }
                                }
                            }
                            .buttonStyle(.plain)
                            .listRowBackground(BrandColor.paper)
                            .listRowSeparatorTint(BrandColor.inset)
                            .lastRowLine(hidden: task.id == result.tasks.last?.id)
                        }
                    } header: {
                        SectionHeader(
                            label: AppStrings.translate(
                                appLocale, "inbox.searchHeadingTasks"
                            )
                        )
                    }
                }
                if !result.attachments.isEmpty {
                    Section {
                        ForEach(result.attachments, id: \.id) { hit in
                            attachmentHit(hit)
                                .listRowBackground(BrandColor.paper)
                                .listRowSeparatorTint(BrandColor.inset)
                                .lastRowLine(hidden: hit.id == result.attachments.last?.id)
                        }
                    } header: {
                        SectionHeader(
                            label: AppStrings.translate(
                                appLocale, "inbox.searchHeadingAttachments"
                            )
                        )
                    }
                }
                // #409: the words somebody SPOKE. Above saved replies because
                // a customer's voice outranks our own copy when both match.
                //
                // NOT TAPPABLE, and that is a deliberate call rather than an
                // omission. #336 gave a call a permalink on WEB; the phones
                // have no call-detail screen to open, and routing a tap to the
                // calls tab would drop the reader in a list to scroll — most
                // of the way back to the problem this arm exists to solve. The
                // snippet already answers the question somebody is actually
                // asking, so the row earns its place unlinked. A row that
                // looks tappable and lands nowhere useful is worse than one
                // that does not.
                if !result.voicemails.isEmpty {
                    Section {
                        ForEach(result.voicemails, id: \.id) { hit in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(
                                    hit.caller_e164.map { formatPhone($0) }
                                        ?? AppStrings.translate(
                                            appLocale, "inbox.voicemailFallback"
                                        )
                                )
                                .font(.golos(13, weight: .semibold))
                                .foregroundStyle(BrandColor.ink)
                                Text(foundText(hit.snippet))
                                    .font(.golos(12))
                                    .foregroundStyle(BrandColor.muted600)
                                    .lineLimit(2)
                            }
                            .listRowBackground(BrandColor.paper)
                            .listRowSeparatorTint(BrandColor.inset)
                            .lastRowLine(hidden: hit.id == result.voicemails.last?.id)
                        }
                    } header: {
                        SectionHeader(
                            label: AppStrings.translate(
                                appLocale, "inbox.searchHeadingVoicemails"
                            )
                        )
                    }
                }
                if !result.templates.isEmpty {
                    Section {
                        ForEach(result.templates, id: \.id) { hit in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(hit.name)
                                    .font(.golos(13, weight: .semibold))
                                    .foregroundStyle(BrandColor.ink)
                                Text(foundText(hit.snippet))
                                    .font(.golos(12))
                                    .foregroundStyle(BrandColor.muted600)
                                    .lineLimit(2)
                            }
                            .listRowBackground(BrandColor.paper)
                            .listRowSeparatorTint(BrandColor.inset)
                            .lastRowLine(hidden: hit.id == result.templates.last?.id)
                        }
                    } header: {
                        SectionHeader(
                            label: AppStrings.translate(
                                appLocale, "inbox.searchHeadingTemplates"
                            )
                        )
                    }
                }
            }
            .listStyle(.plain)
            .scrollContentBackground(.hidden)
            .background(BrandColor.canvas)
        }
    }

    private func foundTime(_ hit: SearchConversationHit) -> some View {
        Text(relativeTime(hit.matched_at))
            .exactTime(hit.matched_at)
            .font(.golos(11))
            .monospacedDigit()
            .foregroundStyle(BrandColor.muted300)
            .fixedSize()
    }

    private func conversationHit(_ hit: SearchConversationHit) -> some View {
        let name = hit.contact.name ?? formatPhone(hit.contact.phone_e164)
        return Button {
            // Open the thread scrolled to + flashing the matched message.
            dispatch(InboxSearchRouting.route(forConversation: hit))
        } label: {
            HStack(spacing: 11) {
                InitialsAvatar(name: name, size: 38)
                VStack(alignment: .leading, spacing: 2) {
                    // The signs go to the next line before the name is cut for them.
                    WrappingRows(spacing: 6, lineSpacing: 3) {
                        Text(name)
                            .font(.golos(13.5, weight: .semibold))
                            .foregroundStyle(BrandColor.ink)
                            .lineLimit(textSize.isAccessibilitySize ? 2 : 1)
                        if controller.blockedPhones.contains(hit.contact.phone_e164) { BlockedBadge() }
                        if hit.opted_out == true { OptedOutBadge() }
                    }
                    if textSize.isAccessibilitySize { foundTime(hit) }
                    Text(
                        AttributedString(
                            hit.direction == "note"
                                ? AppStrings.translate(appLocale, "inbox.searchNotePrefix")
                                : ""
                        )
                            + foundText(hit.snippet)
                    )
                    .font(.golos(12))
                    .foregroundStyle(BrandColor.muted600)
                    .lineLimit(2)
                }
                Spacer()
                if !textSize.isAccessibilitySize { foundTime(hit) }
            }
        }
        .buttonStyle(.plain)
    }

    private func contactHit(_ contact: SearchContactHit) -> some View {
        let name = contact.name ?? formatPhone(contact.phone_e164)
        return Button {
            if let conversation = contact.conversation {
                onOpenConversation(conversation.id, nil)
            } else if contact.opted_out == true {
                AppRouter.shared.openContactId = contact.id
            } else {
                onTextContact(contact.id)
            }
        } label: {
            HStack(spacing: 11) {
                InitialsAvatar(name: name, size: 38)
                VStack(alignment: .leading, spacing: 2) {
                    // The signs go to the next line before the name is cut for them.
                    WrappingRows(spacing: 6, lineSpacing: 3) {
                        Text(name)
                            .font(.golos(13.5, weight: .semibold))
                            .foregroundStyle(BrandColor.ink)
                            .lineLimit(textSize.isAccessibilitySize ? 2 : 1)
                        if controller.blockedPhones.contains(contact.phone_e164) { BlockedBadge() }
                        if contact.opted_out == true { OptedOutBadge() }
                    }
                    Text(contact.matched_line ?? formatPhone(contact.phone_e164))
                        .font(.golos(11.5))
                        .monospacedDigit()
                        .foregroundStyle(BrandColor.muted600)
                        .lineLimit(1)
                }
                Spacer()
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .phoneNumberCopyOnHold(contact.phone_e164)
    }

    @ViewBuilder
    private func attachmentHit(_ hit: SearchAttachmentHit) -> some View {
        let content = VStack(alignment: .leading, spacing: 2) {
            Text(hit.file_name)
                .font(.golos(13, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
                .lineLimit(1)
            Text(relativeTime(hit.created_at))
                .exactTime(hit.created_at)
                .font(.golos(11))
                .foregroundStyle(BrandColor.muted400)
        }
        if let conversationId = hit.conversation_id {
            Button {
                dispatch(InboxSearchRouting.route(forAttachment: conversationId))
            } label: {
                content.foregroundStyle(.primary)
            }
            .buttonStyle(.plain)
        } else {
            content
        }
    }
}

// MARK: - Previews

private func previewListItem(
    id: String,
    name: String?,
    status: String,
    unread: Bool,
    snippet: String,
    assigneeId: String? = nil,
    tags: [Tag] = []
) -> ConversationListItem {
    ConversationListItem(
        id: id,
        company_id: "co",
        contact_id: "p-\(id)",
        phone_number_id: "n1",
        status: status,
        is_spam: false,
        assigned_user_id: assigneeId,
        pinned_at: nil,
        pinned_by_user_id: nil,
        last_message_at: "2026-07-15T12:00:00Z",
        closed_at: nil,
        created_at: "2026-07-14T12:00:00Z",
        updated_at: "2026-07-15T12:00:00Z",
        contact: ContactSummary(id: "p-\(id)", name: name, phone_e164: "+14155550134"),
        tags: tags,
        unread: unread,
        last_message: ConversationSnippet(
            id: "m-\(id)",
            direction: "inbound",
            body: snippet,
            created_at: "2026-07-15T12:00:00Z",
            has_attachments: false
        )
    )
}

#Preview("Inbox rows") {
    inboxRowsFixture()
}

/// The inbox as a screen reader meets it: the Filter button with two filters
/// on, above an unread, tagged, assigned row and a closed, unnamed one.
/// Shared by the preview and the #238 accessibility audit, so the audit
/// inspects exactly what the canvas draws.
@MainActor
func inboxRowsFixture() -> some View {
    InboxAuditScreen()
}

/// The answers of a search, as the inbox draws them.
@MainActor
struct InboxSearchAuditScreen: View {
    @State private var controller: InboxController
    @State private var selection: String?

    init(api: ApiClient, companyId: String, query: String) {
        let controller = InboxController(api: api, companyId: companyId, meUserId: "")
        controller.query = query
        _controller = State(initialValue: controller)
    }

    var body: some View {
        SearchResultsPane(
            controller: controller, selection: $selection,
            onOpenConversation: { _, _ in }, onOpenTask: { _ in }, onTextContact: { _ in }
        )
        .background(BrandColor.canvas)
        .task { controller.runSearch() }
    }
}

/// The inbox as a person sees it, on fixture rows: the header, the list and two saved views.
@MainActor
private struct InboxAuditScreen: View {
    @State private var compact = false

    private var views: ListViewsModel {
        ListViewsModel(
            entries: [
                ViewsMenuEntry(id: "v1", name: "Fence quotes", count: 4, shared: true, isDefault: false),
                ViewsMenuEntry(id: "v2", name: "My week", count: nil, shared: false, isDefault: false),
            ],
            activeId: nil,
            canSaveCurrent: true,
            canShare: false,
            onApply: { _ in },
            onSaveCurrent: {},
            onDefault: { _ in },
            onRename: { _, _ in },
            onShare: { _, _ in },
            onDelete: { _ in }
        )
    }

    var body: some View {
        VStack(spacing: 0) {
            InboxHeader(
                queue: .open,
                views: views,
                onQueue: { _, _ in },
                searchOpen: false,
                onSearch: {},
                filterCount: 2,
                onFilter: {},
                compact: $compact,
                onCompose: {}
            )
            inboxFixtureList(compact: compact)
        }
        .background(BrandColor.canvas)
    }
}

@MainActor
private func inboxFixtureList(compact: Bool) -> some View {
    VStack(spacing: 0) {
        List {
            ConversationRow(
                row: previewListItem(
                    id: "c1",
                    name: "Dana Whitcomb",
                    status: "open",
                    unread: true,
                    snippet: "can you come by tuesday morning to look at the fence?",
                    assigneeId: "audit-member-1",
                    tags: [
                        Tag(id: "t1", name: "Estimate", color: "#66801F", created_at: nil, updated_at: nil),
                    ]
                ),
                assigneeName: "Sam Lee",
                compact: compact,
                onTap: {}
            )
            .listRowBackground(BrandColor.paper)
            .listRowSeparatorTint(BrandColor.inset)
            ConversationRow(
                row: previewListItem(
                    id: "c2",
                    name: nil,
                    status: "closed",
                    unread: false,
                    snippet: "thanks, payment sent."
                ),
                compact: compact,
                onTap: {}
            )
            .listRowBackground(BrandColor.paper)
            .listRowSeparatorTint(BrandColor.inset)
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
    }
}

/// What can be done to the picked conversations. "Select all" says what it will do: the loaded
/// rows first, then everything the filter matches, and never one that quietly means either.
@MainActor
private struct BulkSelectionBar: View {
    let controller: InboxController
    /// #712: what this member may do to a conversation.
    let viewer: RecordViewer

    @State private var isConfirmingDelete = false

    @Environment(\.appLocale) private var appLocale

    private var loadedIds: [String] { controller.rows.map(\.id) }

    /// The conversations picked by name, or nil for everything matching the filter.
    private var pickedIds: Set<String>? {
        guard case let .ids(ids) = controller.bulkSelection else { return nil }
        return ids
    }

    /// The one conversation picked, when exactly one is.
    private var single: ConversationListItem? {
        guard let pickedIds, pickedIds.count == 1, let id = pickedIds.first else { return nil }
        return controller.row(id: id)
    }

    var body: some View {
        SelectionBar(
            count: controller.bulkSelection.count,
            onLeave: { controller.clearBulkSelection() },
            main: main,
            isBusy: controller.bulkRunning,
            menuLabel: menuLabel
        ) {
            RecordMenuContent(actions: actions.filter { $0.group != .danger }, onSelect: run)
            tagsMenu
            RecordMenuContent(actions: actions.filter { $0.group == .danger }, onSelect: run)
        }
        .confirmDialog(
            t("inbox.bulkDeleteTitle", ["count": String(pickedIds?.count ?? 0)]),
            isPresented: $isConfirmingDelete,
            message: t("inbox.bulkDeleteBody"),
            confirmLabel: t("common.delete")
        ) {
            controller.deleteSelected()
        }
    }

    private var main: SelectionMainAction {
        // A closed conversation on its own can only be reopened.
        if let single, let reopen = actionsForOne.first(where: { $0.id == "reopen" && $0.allowed }) {
            return .button(title: t(reopen.labelKey), systemImage: "arrow.uturn.backward") { run(reopen.id, nil, on: single) }
        }
        return .button(title: t("inbox.bulkClose"), systemImage: "checkmark") {
            controller.runBulk(
                action: "set_status",
                one: "inbox.bulkClosedOne",
                many: "inbox.bulkClosedMany",
                targetStatus: ConversationStatus.closed
            )
        }
    }

    /// One conversation picked has its own menu, the same list its thread has.
    private var actionsForOne: [RecordAction] {
        single.map { controller.actions(for: $0, viewer: viewer) } ?? []
    }

    private var actions: [RecordAction] {
        let own = single == nil ? actionsForMany : actionsForOne
        // What the bar's own button does is not said twice.
        return own.filter { $0.id != "close" && $0.id != "reopen" } + [
            RecordAction(
                id: "select-all", labelKey: "inbox.bulkSelectAllLoaded", group: .primary,
                allowed: pickedIds.map { picked in loadedIds.contains { !picked.contains($0) } } ?? false,
                count: loadedIds.count
            ),
            RecordAction(
                id: "select-matching", labelKey: "inbox.bulkSelectAllMatching", group: .primary,
                allowed: controller.bulkSelection.canEscalate(
                    loadedIds: loadedIds, hasMore: controller.hasMorePages
                )
            ),
        ]
    }

    private var actionsForMany: [RecordAction] {
        [
            RecordAction(id: "mark-read", labelKey: "inbox.bulkMarkRead", group: .state),
            RecordAction(
                id: "assign", labelKey: "recordMenu.assign", group: .state,
                allowed: viewer.canWrite && controller.members.hasTeammates,
                submenu: controller.assignChoices
            ),
            RecordAction(id: "spam", labelKey: "inbox.bulkSpam", group: .danger),
            RecordAction(
                id: "delete", labelKey: "common.delete", group: .danger,
                allowed: viewer.canDelete && pickedIds != nil, destructive: true
            ),
        ]
    }

    private func run(_ actionId: String, _ choiceId: String?) {
        switch actionId {
        case "select-all": controller.selectAllLoaded()
        case "select-matching": controller.selectAllMatchingFilter()
        default:
            if let single {
                run(actionId, choiceId, on: single)
            } else {
                runForMany(actionId, choiceId)
            }
        }
    }

    private func run(_ actionId: String, _ choiceId: String?, on row: ConversationListItem) {
        controller.runRowAction(row, actionId: actionId, subId: choiceId)
    }

    private func runForMany(_ actionId: String, _ choiceId: String?) {
        switch actionId {
        case "mark-read":
            controller.runBulk(
                action: "mark_read",
                one: "inbox.bulkMarkedReadOne",
                many: "inbox.bulkMarkedReadMany"
            )
        case "assign":
            if let choiceId { controller.assignSelected(choiceId) }
        case "spam":
            controller.runBulk(
                action: "set_spam",
                one: "inbox.bulkMarkedSpamOne",
                many: "inbox.bulkMarkedSpamMany",
                targetSpam: true
            )
        default:
            isConfirmingDelete = true
        }
    }

    private var menuLabel: String? {
        guard let single else { return nil }
        let name = single.contact.name ?? ""
        return t(
            "recordMenu.moreActionsFor",
            ["name": name.isBlank ? formatPhone(single.contact.phone_e164) : name]
        )
    }

    private func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    @ViewBuilder
    private var tagsMenu: some View {
        if viewer.canWrite, !controller.allTags.isEmpty {
            TagsMenu(
                tags: controller.allTags,
                selectedTagIds: pickedIds?.compactMap { id in
                    controller.row(id: id)?.tags.map(\.id)
                }
            ) { tag, isAdding in
                controller.runBulk(
                    action: isAdding ? "add_tag" : "remove_tag",
                    one: isAdding ? "inbox.bulkTaggedOne" : "inbox.bulkUntaggedOne",
                    many: isAdding ? "inbox.bulkTaggedMany" : "inbox.bulkUntaggedMany",
                    targetTagId: tag.id
                )
            }
        }
    }
}

// MARK: - #280 saved views

/// #711: the saved views and the applied-filter chips. Picking a view, and renaming,
/// sharing, defaulting and deleting one, live in the shared `ListShownPicker`.
extension InboxList {
    fileprivate func viewsModel(_ controller: InboxController) -> ListViewsModel {
        let selection = controller.currentSelection
        let views = controller.savedViews
        let matching = views.first { viewMatchesSelection($0.filters, selection) }
        let entries = views.map { view in
            ViewsMenuEntry(
                id: view.id,
                name: view.name,
                count: controller.viewCounts[view.id],
                shared: view.shared,
                isDefault: view.id == controller.defaultViewId
            )
        }
        return ListViewsModel(
            entries: entries,
            activeId: matching?.id,
            canSaveCurrent: controller.activeFilterCount > 0 && matching == nil,
            canShare: canShareSavedViews,
            hasTeammates: controller.members.hasTeammates,
            onApply: { id in
                if let view = views.first(where: { $0.id == id }) { controller.applyView(view) }
            },
            onSaveCurrent: { savedViewSheetOpen = true },
            onDefault: { controller.setDefaultView($0) },
            onRename: { controller.renameView(id: $0, name: $1) },
            onShare: { controller.shareView(id: $0, shared: $1) },
            onDelete: { controller.deleteView(id: $0) }
        )
    }

    fileprivate func activeFilterChips(_ controller: InboxController) -> [ActiveFilterChip] {
        var chips: [ActiveFilterChip] = []
        if controller.assignedToMe {
            let name = controller.members.first { $0.user_id == controller.meUserId }?.display_name ?? ""
            chips.append(ActiveFilterChip(
                id: "assignee",
                label: name.isBlank
                    ? AppStrings.translate(appLocale, "inbox.filterMe")
                    : name,
                memberId: controller.meUserId
            ) { controller.setAssigneeFilter(nil) })
        } else if let memberId = controller.assigneeUserId {
            let name = controller.assignee?.display_name ?? ""
            chips.append(ActiveFilterChip(
                id: "assignee",
                label: name.isBlank
                    ? AppStrings.translate(appLocale, "inbox.teammateFallback")
                    : name,
                memberId: memberId
            ) { controller.setAssigneeFilter(nil) })
        }
        if controller.unassignedOnly {
            chips.append(ActiveFilterChip(
                id: "unassigned",
                label: AppStrings.translate(appLocale, "inbox.forYouSectionUnassigned")
            ) { controller.setAssigneeFilter(nil) })
        }
        if let lineId = controller.activeLineFilter {
            chips.append(ActiveFilterChip(
                id: "line",
                label: lines.first { $0.id == lineId }?.label
                    ?? AppStrings.translate(appLocale, "inbox.filterGroupLine")
            ) { controller.setLineFilter(nil) })
        }
        if controller.tagId != nil {
            chips.append(ActiveFilterChip(
                id: "tag",
                label: controller.tag?.name ?? AppStrings.translate(appLocale, "inbox.chipTag")
            ) { controller.setTagFilter(nil) })
        }
        if controller.awaitingOnly {
            chips.append(ActiveFilterChip(
                id: "awaiting",
                label: AppStrings.translate(appLocale, "inbox.chipUnanswered")
            ) { controller.toggleAwaiting() })
        }
        if controller.unreadOnly {
            chips.append(ActiveFilterChip(
                id: "unread",
                label: AppStrings.translate(appLocale, "inbox.chipUnread")
            ) { controller.toggleUnread() })
        }
        if controller.spamOnly {
            chips.append(ActiveFilterChip(
                id: "spam",
                label: AppStrings.translate(appLocale, "inbox.chipSpam")
            ) { controller.toggleSpam() })
        }
        if controller.snoozedOnly {
            chips.append(ActiveFilterChip(
                id: "snoozed",
                label: AppStrings.translate(appLocale, "inbox.chipSnoozed")
            ) { controller.toggleSnoozed() })
        }
        return chips
    }

    /// Sharing a view is workspace configuration, so it rides the same
    /// capability the server gates it on rather than a fresh role comparison.
    fileprivate var canShareSavedViews: Bool {
        MemberRole.has(
            me.memberships.first { $0.company_id == companyId }?.role,
            Capability.settingsManage
        )
    }
}

/// The save sheet.
///
/// Smart Defaults: the name field is never empty. The person already said what
/// the view is by building it, and "Open · Unread" beats what most would type.
private struct SaveViewSheet: View {
    let controller: InboxController
    let canShare: Bool
    let onClose: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    @State private var name: String
    @State private var shared = false
    @State private var error: String?
    @State private var saving = false

    init(
        controller: InboxController,
        suggestedName: String,
        canShare: Bool,
        onClose: @escaping @MainActor () -> Void
    ) {
        self.controller = controller
        self.canShare = canShare
        self.onClose = onClose
        _name = State(initialValue: suggestedName)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(
                        AppStrings.translate(appLocale, "inbox.viewNameLabel"),
                        text: $name
                    )
                } header: {
                    FormHeading(AppStrings.translate(appLocale, "inbox.viewsSave"))
                } footer: {
                    Text(AppStrings.translate(appLocale, "inbox.viewSaveDescription"))
                }
                if canShare {
                    Section {
                        Toggle(
                            AppStrings.translate(appLocale, "inbox.viewShareToggle"),
                            isOn: $shared
                        )
                        .tint(BrandColor.accentMark)
                    } footer: {
                        Text(AppStrings.translate(appLocale, "inbox.viewShareNote"))
                    }
                }
                if let error {
                    Section { Text(error).foregroundStyle(.red) }
                }
            }
            .navigationTitle(AppStrings.translate(appLocale, "inbox.viewsSave"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                SheetDismissAction {
                    Button(AppStrings.translate(appLocale, "common.cancel")) { onClose() }
                }
                SheetMainAction {
                    Button(
                        saving
                            ? AppStrings.translate(appLocale, "inbox.viewSaving")
                            : AppStrings.translate(appLocale, "common.save")
                    ) {
                        saving = true
                        controller.saveCurrentView(name: name, shared: shared) { failure in
                            saving = false
                            if let failure { error = failure } else { onClose() }
                        }
                    }
                    .disabled(saving || name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }
}
