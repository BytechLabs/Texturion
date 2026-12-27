import SwiftUI

/// /for-you — the default landing: Unassigned (every member since #416),
/// Waiting on you,
/// My tasks, Unread, and Recent calls (D43: the mobile entry point into the
/// Calls surface). Realtime events refetch the queue; every row routes its
/// conversation UP to the shell (#186), which pushes `ThreadView` ABOVE the
/// tab shell with no pill (task rows open their conversation — task detail
/// itself is the Tasks tab's surface, #160).
///
/// `onOpenCalls` is the shell's navigation to the full Calls surface — the
/// "View all" affordance hides until the shell wires it.
///
/// Visuals: "Paper & Olive" (docs/MOBILE-DESIGN.md, screen 19/29) — canvas
/// background, radius-22 paper cards with hairline dividers, small
/// headers with olive counts, Bricolage screen title.
@MainActor
struct ForYouTab: View {
    private struct QueueScope: Equatable {
        let companyId: String
        let lineId: String?
    }

    let graph: AppGraph
    let companyId: String
    let me: Me
    /// #556: the SHARED unread state, not a snapshot — the same instance the
    /// account sheet and the notifications screen read, so the dot on the bell
    /// clears the frame a mark-read lands rather than on the next refresh.
    let readState: CompanyReadState
    /// #556: Android has had this in the header since #201. On iOS it was two
    /// taps into the account sheet, which means you had to already suspect
    /// something was there to go looking for it.
    let onOpenNotifications: () -> Void
    var onOpenCalls: (() -> Void)? = nil

    @Environment(\.appLocale) private var appLocale
    @State private var state: LoadState<ForYou> = .loading
    @State private var loadedScope: QueueScope?
    @State private var lineSelection: QueueScope?
    @State private var showsScheduleDecisions = false
    @State private var recentCalls: LoadState<[Call]> = .loading
    /// #287: money asked for and not yet answered. Empty rather than a
    /// LoadState — the section is absent until it has rows either way, so a
    /// failure and an answered-everything workspace look the same, which is the
    /// right answer for a queue that is normally empty.
    @State private var outstandingQuotes: [Quote] = []
    @State private var outstandingQuoteTotal: Int?
    /// #287: which rows have been chased in this session.
    ///
    /// The queue returns QUOTES and a deferral lives on the CONVERSATION, so
    /// there is no field on a quote to read this back from. A second fetch per
    /// row to answer a question that only matters for the seconds after a tap
    /// would be a worse trade than forgetting it on the next cold start.
    @State private var chasedQuotes: Set<String> = []
    /// #342: spam marks that do not look like spam. Empty on nearly every day,
    /// and deliberately NOT a badge or a push — a signal you find, not one
    /// that finds you.
    @State private var spamReview: [SpamReviewItem] = []
    @State private var refreshKey = 0
    /// #239: the response-time report and its window. Its own load rather than a
    /// section of /v1/for-you — it answers a different question (how are we
    /// doing) from the queue (what needs doing), and it is windowed, so folding
    /// it in would make the queue refetch on every 7/30/90 switch.
    @State private var responseTime: ResponseTimeReport?
    @State private var responseDays = 30
    /// #313: shares the response-time window — "how fast did we answer" and
    /// "did it land" are one question asked over one period, and two window
    /// pickers on one screen is how a crew compares a fortnight to a quarter
    /// without noticing.
    @State private var satisfaction: SatisfactionReport?
    /// #354: the pipeline report. Fixed at 30 days — the pipeline question is
    /// "how did this month's quotes do", not a window somebody tunes.
    @State private var pipeline: PipelineReportResponse?
    /// #301: where this month's customers came from. Same fixed window as the
    /// pipeline above, and nil until it loads — the card says nothing either.
    @State private var leadSources: LeadSourceReport?
    /// #288: whether this crew has earned the referral ask, and the link it would
    /// share. Nil until both have loaded, so the card renders nothing.
    @State private var referralMoment: ReferralMoment?
    @State private var referrals: ReferralsView?
    @State private var referralAnswered = false

    /// #508: how many times the unanswered row has been tapped this session.
    /// It is the destination's token — a repeat tap has to re-apply the filter
    /// after the reader has wandered off it, and an unchanged command says
    /// nothing new to the inbox.
    @State private var unansweredTaps = 0
    /// #540: which panels this member has put away.
    ///
    /// Held here as well as read from `me` because the toggle is OPTIMISTIC — the
    /// switch has to move on the tap, not a round trip later, and `me` is owned by
    /// the shell and will not refresh until the next app load. `nil` means "not
    /// seeded yet", so the membership's value is used until somebody changes
    /// something; that distinction is why this is not simply `[]`.
    @State private var hiddenOverride: [String]?
    /// #736: the member's arrangement, optimistic like the hidden set. `nil` with
    /// `layoutSeeded` true means "reset to the default", which is why the flag
    /// exists: an optional alone cannot say "not chosen yet" and "chose nothing".
    @State private var layoutOverride: DashboardLayout?
    @State private var layoutSeeded = false
    @State private var editing = false
    @State private var layoutFailed = false

    private var lines: [PhoneNumberSummary] { accessiblePhoneLines(me.company?.numbers ?? []) }

    private var selectedLine: PhoneNumberSummary? {
        guard lines.count > 1, lineSelection?.companyId == companyId else { return nil }
        return lines.first { $0.id == lineSelection?.lineId }
    }

    private var queueScope: QueueScope { QueueScope(companyId: companyId, lineId: selectedLine?.id) }

    private var linePicker: PhoneLineMenu? {
        guard lines.count > 1 else { return nil }
        return PhoneLineMenu(
            lines: lines,
            selected: selectedLine,
            allowAll: true,
            labelKey: "inbox.forYouQueuePhoneLine",
            allowCopy: false,
            allNumbersKey: "inbox.forYouAllNumbers",
            onSelect: { lineSelection = QueueScope(companyId: companyId, lineId: $0) }
        )
    }

    /// The set to render from: whatever this session last chose, else the server's.
    private var hidden: [String] {
        hiddenOverride
            ?? me.memberships.first { $0.company_id == companyId }?.dashboard_hidden
            ?? []
    }

    /// The arrangement to render from, `nil` for the default.
    private var layout: DashboardLayout? {
        if layoutSeeded { return layoutOverride }
        let stored = me.memberships.first { $0.company_id == companyId }?.dashboard_layout
        return DashboardLayouts.normalise(stored)
    }

    /// #540: the whole set goes up, matching the route. On failure it goes back to
    /// exactly what it was, so a dropped connection never leaves the phone showing
    /// a preference the server has not got.
    private func saveHidden(_ next: [String]) {
        let before = hidden
        let clean = DashboardPanels.normalise(next).map(\.rawValue)
        if clean == before { return }
        hiddenOverride = clean
        Task {
            do {
                try await graph.meApi.setDashboardHidden(
                    companyId: companyId,
                    hidden: clean
                )
            } catch {
                hiddenOverride = before
                layoutFailed = true
            }
        }
    }

    /// #736: every change saves at once, and a failure puts the screen back.
    private func saveLayout(_ next: DashboardLayout?, _ message: String) {
        let before = layout
        layoutOverride = next
        layoutSeeded = true
        layoutFailed = false
        announce(message)
        Task {
            do {
                try await graph.meApi.setDashboardLayout(companyId: companyId, layout: next)
            } catch {
                layoutOverride = before
                layoutFailed = true
            }
        }
    }

    /// Spoken by VoiceOver without moving focus; nothing is drawn.
    private func announce(_ message: String) {
        if message.isEmpty { return }
        AccessibilityNotification.Announcement(message).post()
    }

    var body: some View {
        Group {
            switch loadedScope == queueScope ? state : .loading {
            case .loading:
                queuePlaceholder { CenteredLoading() }
            case .failed(let message):
                queuePlaceholder { LoadError(message: message) { refreshKey += 1 } }
            case .ready(let forYou):
                ForYouList(
                    forYou: forYou,
                    spamReview: spamReview,
                    onAnswerSpamReview: { conversationId, notSpam in
                        Task {
                            do {
                                try await graph.forYouApi.answerSpamReview(
                                    companyId: companyId,
                                    conversationId: conversationId,
                                    notSpam: notSpam
                                )
                            } catch {
                                AppRouter.shared.say(error.userMessage)
                            }
                            refreshKey += 1
                        }
                    },
                    recentCalls: recentCalls,
                    // #287: already server-filtered to unanswered.
                    outstandingQuotes: outstandingQuotes,
                    outstandingQuoteTotal: outstandingQuoteTotal,
                    // Chasing writes a note on a thread, which read_only cannot
                    // do. The queue itself stays — the list is the report, and
                    // an observer who can see every thread should be able to
                    // see the money in them.
                    chasedQuotes: MemberRole.has(
                        me.memberships.first { $0.company_id == companyId }?.role,
                        Capability.conversationsNote
                    ) ? chasedQuotes : nil,
                    onChaseQuote: { quote, note in chase(quote, note: note) },
                    // #239: nil while it loads — the card says so rather than
                    // showing a zero.
                    responseTime: responseTime,
                    responseDays: responseDays,
                    onResponseWindow: { responseDays = $0 },
                    // #354: nil while it loads, and the card says nothing.
                    satisfaction: satisfaction,
                    referralMoment: referralAnswered ? nil : referralMoment,
                    referrals: referrals,
                    onReferralAnswered: { Task { await answerReferralAsk() } },
                    pipeline: pipeline,
                    leadSources: leadSources,
                    onOpenConversation: { AppRouter.shared.openConversationId = $0 },
                    onTaskDone: { setDone($0, true) },
                    readState: readState,
                    onOpenNotifications: onOpenNotifications,
                    onOpenCalls: onOpenCalls,
                    onRefresh: {
                        await reload()
                        await reloadRecentCalls()
                        await reloadPipeline()
                        await reloadOutstandingQuotes()
                    },
                    company: me.company,
                    onOpenContacts: { AppRouter.shared.openContacts = true },
                    onOpenSettings: { AppRouter.shared.openSettingsSection = $0 },
                    onOpenLeadSources: {
                        AppRouter.shared.openSettingsAnchor = leadSourcesAnchor
                        AppRouter.shared.openSettingsSection = .numbers
                    },
                    // #508: arm the destination BEFORE the tab switch, so the
                    // inbox reads it whether it is already on screen or gets
                    // composed by the switch. The token makes a second tap
                    // re-apply the filter.
                    onOpenUnanswered: {
                        unansweredTaps += 1
                        AppRouter.shared.inboxDestination = InboxDestination(
                            filter: .awaiting,
                            token: unansweredTaps
                        )
                        AppRouter.shared.openInbox = true
                    },
                    // #540/#736: what this member has put away, how the page is
                    // arranged, and the door to change it.
                    hidden: hidden,
                    layout: layout,
                    editing: editing,
                    layoutFailed: layoutFailed,
                    onToggleEditing: { editing.toggle() },
                    onSaveLayout: { next, message in saveLayout(next, message) },
                    onSaveHidden: { next in saveHidden(next) },
                    onAnnounce: { message in announce(message) },
                    scheduleDecisions: ScheduleDecisionsSection(
                        api: graph.forYouApi,
                        companyId: companyId,
                        refreshKey: refreshKey,
                        onChanged: { refreshKey += 1 },
                        onShown: { showsScheduleDecisions = $0 }
                    ),
                    showsScheduleDecisions: showsScheduleDecisions,
                    linePicker: linePicker,
                    lineFiltered: selectedLine != nil
                )
            }
        }
        .task(id: "\(companyId)#\(selectedLine?.id ?? "")#\(refreshKey)") { await reload() }
        .task(id: "\(companyId)#\(refreshKey)") { await reloadSpamReview() }
        .task(id: "\(companyId)#\(refreshKey)") { await reloadRecentCalls() }
        .task(id: "\(companyId)#\(refreshKey)") { await reloadPipeline() }
        .task(id: "\(companyId)#\(refreshKey)") { await reloadOutstandingQuotes() }
        .task(id: "\(companyId)#\(refreshKey)") { await reloadReferralMoment() }
        .task(id: "\(companyId)#\(refreshKey)#\(responseDays)") {
            await reloadResponseTime()
        }
        // #313: keyed on the same window, so switching 7/30/90 refetches both
        // panels rather than leaving one describing a different period.
        .task(id: "\(companyId)#\(refreshKey)#\(responseDays)") {
            await reloadSatisfaction()
        }
        .task(id: companyId) {
            // Any conversation/task/call movement can change the queue —
            // refetch quietly.
            for await event in await graph.realtime.events() {
                let ownRead = event.event == "read.conversation" &&
                    event.payload["user_id"]?.stringValue == me.user_id
                if event.event.hasPrefix("message.") ||
                    event.event.hasPrefix("conversation.") ||
                    event.event.hasPrefix("task.") ||
                    event.event.hasPrefix("call.") || ownRead {
                    refreshKey += 1
                }
            }
        }
        .task(id: companyId) {
            for await _ in await graph.realtime.reconnected() {
                refreshKey += 1
            }
        }
        // #215 Part A: rebuild the queue on foreground so movement missed while
        // backgrounded (a new unread, a task change) shows on return.
        .resyncOnForeground { refreshKey += 1 }
    }

    private func queuePlaceholder<Content: View>(@ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            if let linePicker {
                VStack(alignment: .leading, spacing: 5) {
                    ForYouTitle()
                    linePicker
                }
                .padding(.horizontal, 18)
                .padding(.top, 8)
            }
            content()
        }
        .background(BrandColor.canvas)
    }

    private func reload() async {
        let scope = queueScope
        if loadedScope != scope {
            state = .loading
            loadedScope = scope
        }
        if scope.lineId == nil, case .loading = state,
           let cached: ForYou = await graph.api.cachedGet("/v1/for-you", companyId: companyId),
           !Task.isCancelled, loadedScope == scope {
            state = .ready(cached)
        }
        do {
            let data = try await graph.forYouApi.forYou(companyId: companyId, lineId: scope.lineId)
            guard !Task.isCancelled, loadedScope == scope else { return }
            state = .ready(data)
        } catch is CancellationError {
            // A re-key (realtime tick, foreground resync) cancelled this pass;
            // the replacement is already running. Never a user-visible failure.
        } catch {
            guard !Task.isCancelled, loadedScope == scope else { return }
            // A BACKGROUND refetch failure must not replace a loaded queue with
            // a full-screen error — the landing screen would blank out because a
            // single revalidation blipped, even though good data was on screen.
            // Only the true first load has nothing better to show. Mirrors
            // reloadRecentCalls' quiet-refetch handling.
            if case .ready = state, (error as? ApiError)?.invalidatesOfflineReads != true { return }
            state = .failed(error.userMessage)
        }
    }

    private func setDone(_ task: ForYouTask, _ done: Bool) {
        let before = state
        if done {
            Haptics.confirm()
            if case .ready(let queue) = state { state = .ready(queue.withoutMyTask(task.task_id)) }
        }
        Task {
            do {
                try await graph.outbox.setTaskDone(
                    companyId: companyId, taskId: task.task_id, messageId: task.message_id, done: done
                )
                if done {
                    AppRouter.shared.notice = Toast.undoable(
                        id: AppRouter.newNoticeId(),
                        text: AppStrings.translate(appLocale, "contactsTasks.markedDone"),
                        locale: appLocale
                    ) {
                        setDone(task, false)
                    }
                }
            } catch {
                state = before
                AppRouter.shared.say(error.userMessage)
            }
            refreshKey += 1
        }
    }

    /// Recent calls (#161/D43): the 3 newest sessions from the calls list
    /// endpoint (never invented /v1/home fields), refetched on the same
    /// realtime ticks as the queue ('call.' is already in the filter above).
    /// #342. A failure leaves the strip as it was rather than surfacing an
    /// error: this is ambient evidence, and an error banner for it would be
    /// louder than the thing it reports.
    private func reloadSpamReview() async {
        if let page = try? await graph.forYouApi.spamReview(companyId: companyId) {
            spamReview = page.data
        }
    }

    /// #239. A failure leaves whatever was on screen: this panel is a result to
    /// read, not an action to take, so an error flash costs more than the stale
    /// number does. It stays nil until the first success, and the card says it is
    /// working the number out.
    private func reloadResponseTime() async {
        if let fresh = try? await graph.forYouApi.responseTime(
            companyId: companyId,
            days: responseDays
        ) {
            responseTime = fresh
        }
    }

    /// #288: could this member ever collect the reward?
    ///
    /// The whole referrals router is behind `billing.manage`, so asking on a
    /// tech's phone would be a 403 on every trip through the home screen, for a
    /// card they were never going to be shown. And the offer itself would be one
    /// we have no way to keep: the reward is a month off an invoice they cannot
    /// see.
    private var canCollectReferral: Bool {
        MemberRole.has(
            me.memberships.first { $0.company_id == companyId }?.role,
            Capability.billingManage
        )
    }

    /// #288. Same failure posture as the reports above: a failure leaves whatever
    /// was on screen, because an ask nobody has earned yet shows nothing anyway.
    ///
    /// The link is a second read, and only for a crew we are about to ask: reading
    /// it mints a code.
    private func reloadReferralMoment() async {
        guard canCollectReferral,
              let moment = try? await graph.forYouApi.referralMoment(companyId: companyId)
        else { return }
        if moment.ask {
            referrals = try? await graph.forYouApi.referrals(companyId: companyId)
        }
        referralMoment = moment
    }

    /// #288: they shared the link or said "Not now".
    ///
    /// OPTIMISTIC — the card goes on the tap, not a round trip later. A refusal
    /// that feels slower than acceptance is a refusal somebody stops making, and
    /// an answer the server misses costs one repeated prompt in a quarter.
    private func answerReferralAsk() async {
        referralAnswered = true
        try? await graph.forYouApi.dismissReferralAsk(companyId: companyId)
    }

    /// #313. Same failure posture as the response time above.
    private func reloadSatisfaction() async {
        if let fresh = try? await graph.forYouApi.satisfaction(
            companyId: companyId,
            days: responseDays
        ) {
            satisfaction = fresh
        }
    }

    /// #354. Same failure posture as the response time above: a failure leaves
    /// whatever was on screen, because this panel is a result to read rather
    /// than an action to take.
    private func reloadPipeline() async {
        if let fresh = try? await graph.forYouApi.pipeline(companyId: companyId) {
            pipeline = fresh
        }
        if let fresh = try? await graph.forYouApi.leadSources(companyId: companyId) {
            leadSources = fresh
        }
    }

    /// Quiet on failure, and that is the choice this queue wants: it is empty
    /// on most days, so an error row would be indistinguishable from the normal
    /// state to everybody except the person who has quotes out.
    /// #287 — chase an unanswered quote.
    ///
    /// #293's ladder, not a fourth clock: its own comment says "this afternoon"
    /// is a meaningless time to chase a quote, which is why that ladder exists
    /// — and the soonest rung on it is three days out.
    ///
    /// ONE TAP, no picker. The thread's own menu re-times it for the member who
    /// wants Friday.
    private func chase(_ quote: Quote, note: String) {
        guard let soonest = followUpPresets().first else { return }
        chasedQuotes.insert(quote.id)
        Task {
            do {
                try await MessagingRepository(api: graph.api).snooze(
                    companyId: companyId,
                    conversationId: quote.conversation_id,
                    untilISO: snoozeInstantISO(soonest.at),
                    note: note,
                    kind: DeferralKind.followUp
                )
            } catch {
                // Put the button back. A row saying "Chasing" with nothing
                // scheduled is worse than one that never claimed to.
                chasedQuotes.remove(quote.id)
            }
        }
    }

    private func reloadOutstandingQuotes() async {
        if let page = try? await QuotesApi(api: graph.api)
            .outstanding(companyId: companyId) {
            outstandingQuotes = page.data
            outstandingQuoteTotal = page.total
        }
    }

    private func reloadRecentCalls() async {
        do {
            recentCalls = .ready(
                try await CallsService(api: graph.api)
                    .calls(companyId: companyId, limit: 3).data
            )
        } catch {
            if case .ready = recentCalls {
                // Keep stale rows over an error flash on a refetch hiccup.
            } else {
                recentCalls = .failed(error.userMessage)
            }
        }
    }
}

private struct ForYouTitle: View {
    @Environment(\.appLocale) private var appLocale

    var body: some View {
        ScreenTitle(text: AppStrings.translate(appLocale, "inbox.forYouTitle"))
    }
}

struct ForYouList: View {
    private static let sectionGap: CGFloat = 14

    let forYou: ForYou
    let spamReview: [SpamReviewItem]
    let onAnswerSpamReview: @MainActor (String, Bool) -> Void
    let recentCalls: LoadState<[Call]>
    /// #287: already server-filtered to unanswered — see QuotesApi.outstanding.
    let outstandingQuotes: [Quote]
    var outstandingQuoteTotal: Int? = nil
    /// #287: chased this session. NIL when this member cannot write a note.
    let chasedQuotes: Set<String>?
    /// #287: the quote, and the note to file against its thread.
    let onChaseQuote: @MainActor (Quote, String) -> Void
    /// #239: nil while it loads — the card says so rather than showing a zero.
    let responseTime: ResponseTimeReport?
    let responseDays: Int
    let onResponseWindow: @MainActor (Int) -> Void
    /// #354: nil while it loads — the card renders nothing rather than zeroes.
    let satisfaction: SatisfactionReport?
    /// #288: nil while it loads, when this member could never collect the reward,
    /// or once they have answered — and the card renders nothing for all three.
    let referralMoment: ReferralMoment?
    let referrals: ReferralsView?
    let onReferralAnswered: () -> Void
    let pipeline: PipelineReportResponse?
    /// #301: nil while it loads, and the card renders nothing.
    let leadSources: LeadSourceReport?
    let onOpenConversation: @MainActor (String) -> Void
    let onTaskDone: @MainActor (ForYouTask) -> Void
    /// #556: the SHARED unread state, not a snapshot — the same instance the
    /// account sheet and the notifications screen read, so the dot on the bell
    /// clears the frame a mark-read lands rather than on the next refresh.
    let readState: CompanyReadState
    /// #556: Android has put this in the header since #201. On iOS it was two
    /// taps into the account sheet, which means you had to already suspect
    /// something was there to go looking for it.
    let onOpenNotifications: () -> Void
    let onOpenCalls: (() -> Void)?
    /// Both loaders, awaited together, so the pull-to-refresh spinner settles
    /// when the screen is actually current rather than when the gesture ends.
    let onRefresh: @MainActor () async -> Void
    /// #310: the workspace, for the waiting-room card. Nil until /me lands.
    let company: CompanyView?
    /// #310/#503: the waiting-room card's doors. Required — see WhileYouWait.
    let onOpenContacts: @MainActor () -> Void
    let onOpenSettings: @MainActor (SettingsSection) -> Void
    let onOpenLeadSources: @MainActor () -> Void
    /// #508: the response-time card's unanswered row. Required — see the card.
    let onOpenUnanswered: @MainActor () -> Void
    /// #540: the panels this member has put away. Empty for almost everybody.
    let hidden: [String]
    /// #736: the stored arrangement, nil for the default.
    let layout: DashboardLayout?
    /// #736: the member is arranging the page.
    let editing: Bool
    let layoutFailed: Bool
    let onToggleEditing: @MainActor () -> Void
    /// #736: saves at once; the string is what VoiceOver hears.
    let onSaveLayout: @MainActor (DashboardLayout?, String) -> Void
    let onSaveHidden: @MainActor ([String]) -> Void
    /// #736: a spoken confirmation with nothing to save.
    let onAnnounce: @MainActor (String) -> Void
    var scheduleDecisions: ScheduleDecisionsSection? = nil
    var showsScheduleDecisions = false
    var linePicker: PhoneLineMenu? = nil
    var lineFiltered = false

    @Environment(\.appLocale) private var appLocale

    /// #306: the work, not the page. Counting the rows meant a member 60
    /// conversations behind read "20 things need you", and the queue looked
    /// finished after twenty items.
    private var total: Int { forYouHeadlineWork(forYou) }

    private var waitingTotal: Int { forYou.totals?.waiting_on_you ?? forYou.waiting_on_you.count }
    private var followUpTotal: Int { forYou.totals?.follow_ups ?? forYou.follow_ups.count }
    private var tasksTotal: Int { forYou.totals?.my_tasks ?? forYou.my_tasks.count }
    private var triageConvTotal: Int {
        forYou.totals?.triage_conversations ?? forYou.triage?.conversations.count ?? 0
    }
    private var triageTaskTotal: Int {
        forYou.totals?.triage_tasks ?? forYou.triage?.tasks.count ?? 0
    }

    // Extracted with explicit types — the interpolated nested ternary and the
    // Optional.map closure-of-closure below made swiftc's type checker give
    // up on the whole body (CI run 7).
    private var subtitle: String {
        if total == 0 {
            return AppStrings.translate(appLocale, lineFiltered ? "inbox.forYouLineEmpty" : "inbox.forYouAllCaughtUp")
        }
        if total == 1 {
            return AppStrings.translate(appLocale, lineFiltered ? "inbox.forYouLineWorkOne" : "inbox.forYouWorkOne")
        }
        return AppStrings.translate(
            appLocale,
            lineFiltered ? "inbox.forYouLineWorkMany" : "inbox.forYouWorkMany",
            ["count": String(total)]
        )
    }

    /// #718: a task row opens the task, not the thread it came from.
    private func openTask(_ taskId: String) {
        AppRouter.shared.openTaskId = taskId
    }

    private func callTap(_ call: Call) -> (@MainActor () -> Void)? {
        guard let id = call.conversation_id else { return nil }
        return { onOpenConversation(id) }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Self.sectionGap) {
                heading
                if let linePicker {
                    linePicker
                }
                // #310: only while the carriers have it. Above the queue
                // because during the wait the queue is empty by definition —
                // texting is what fills it, and that has not started yet.
                WhileYouWait(
                    company: company,
                    onOpenContacts: onOpenContacts,
                    onOpenSettings: onOpenSettings
                )
                if let scheduleDecisions {
                    // With nothing to decide it still loads, so it takes back its gap.
                    scheduleDecisions
                        .id(scheduleDecisions.companyId)
                        .padding(.bottom, showsScheduleDecisions ? 0 : -Self.sectionGap)
                }
                // #342: above the queue, because "you're all caught up" is not
                // true if somebody has been texting a thread nobody can see.
                spamReviewSection
                textAlertsSection
                // #736: work the member took off the page is still said out loud.
                offPageLines
                if editing {
                    layoutToolbar
                }
                // #736: the panels, in the member's order, or the default's. A
                // panel with nothing to show contributes nothing here, so it
                // leaves no gap; while arranging it shows a stub so it can still
                // be moved or taken off.
                ForEach(shownPanels, id: \.id) { entry in
                    panelView(entry)
                }
                // #288: after the work and the measures, so the ask lands as
                // earned rather than as an interruption. NOT one of the panels: it
                // already has its own "Not now", and a prompt with two ways to put
                // it away is a prompt where one of them stops being honoured.
                ReferralAskCard(
                    moment: referralMoment,
                    referrals: referrals,
                    onAnswered: onReferralAnswered
                )
            }
            .padding(.horizontal, 18)
            .padding(.top, 8)
            .padding(.bottom, 28)
            // #556: CAPPED AND CENTRED, not stretched. Measured on an Android
            // render at 840dp — an unfolded foldable, or a tablet — where the
            // proportion bars ran past 1200px and stopped being comparable at a
            // glance, the insight sentence ran past any readable measure, and
            // the three quote figures scattered far enough apart to read as
            // three unrelated numbers. Web has capped this container since the
            // overhaul; both phones filled whatever they were given.
            //
            // 640 is Material's "medium" window and roughly web's own base cap,
            // and `maxWidth` with a centred frame leaves every phone untouched
            // — a 393pt iPhone is already narrower than the cap.
            .contentMaxWidth()
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        // Pull to refresh, matching Android.
        .refreshable { await onRefresh() }
        .background(BrandColor.canvas)
    }

    private var heading: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 5) {
                ForYouTitle()
                if total > 0 || lineFiltered || !showsScheduleDecisions {
                    Text(subtitle)
                        .font(.golos(13))
                        .foregroundStyle(BrandColor.muted600)
                }
            }
            Spacer(minLength: 0)
            // #540: quiet, and to the side. THE DOT MATTERS MORE THAN IT LOOKS
            // LIKE IT DOES — somebody who put two panels away in April has no
            // other way to find out why their screen is shorter than a
            // colleague's, and "the app is missing the pipeline card" is a
            // support conversation nobody can win.
            // #556: the notifications bell, matching Android's header.
            //
            // BEFORE customise, because it is the one people press: it is
            // what happened while they were away, and customise is a thing
            // somebody does once. *Applying: Prioritise Intent.*
            //
            // The dot carries the same weight it does on the Android twin —
            // somebody with no dot never opens the sheet to find out there was
            // nothing in it.
            Button(action: onOpenNotifications) {
                Image(systemName: "bell")
                    .font(.scaled(IconSize.standard, weight: .medium))
                    .foregroundStyle(BrandColor.muted700)
                    .frame(width: 40, height: 40)
                    .background(BrandColor.paper, in: Circle())
                    .overlay(alignment: .topTrailing) {
                        if readState.unreadCount > 0 {
                            Circle()
                                .fill(BrandColor.lime)
                                .frame(width: 8, height: 8)
                                .overlay(Circle().stroke(BrandColor.canvas, lineWidth: 2))
                        }
                    }
            }
            .accessibilityLabel(
                AppStrings.translate(appLocale, "inbox.forYouNotificationsAria")
            )
            editLayoutButton
        }
        .padding(.bottom, 2)
    }

    /// #736: the one quiet door to arranging the page, which says "Done" in the
    /// same place while arranging. 44pt either way.
    @ViewBuilder
    private var editLayoutButton: some View {
        if editing {
            Button(
                AppStrings.translate(appLocale, "inbox.forYouDoneEditing"),
                action: onToggleEditing
            )
            .buttonStyle(.secondary)
            .controlSize(.small)
            .frame(minWidth: 44, minHeight: 44)
        } else {
            PaperIconButton(
                systemImage: "slider.horizontal.3",
                label: AppStrings.translate(appLocale, "inbox.forYouEditLayout"),
                foreground: BrandColor.muted700,
                action: onToggleEditing
            )
        }
    }

    // MARK: - #736 the arranged page

    /// The stored layout, else the default that follows the urgency order.
    private var effectiveLayout: DashboardLayout {
        layout ?? DashboardLayouts.defaultLayout(queueOrder: queueOrder)
    }

    /// What the #540 hidden set takes off the layout.
    private var shownPanels: [DashboardLayoutEntry] {
        effectiveLayout.panels.filter { !DashboardLayouts.isHidden(hidden, $0.id) }
    }

    private func panelName(_ id: String) -> String {
        DashboardLayouts.label(id, locale: appLocale)
    }

    /// What each queue holds, for the line that says so when its panel is off.
    private func queueCount(_ id: String) -> Int {
        switch id {
        case "follow_ups": return forYou.follow_ups.isEmpty ? 0 : followUpTotal
        case "unassigned": return triageConvTotal + triageTaskTotal
        case "waiting": return forYou.waiting_on_you.isEmpty ? 0 : waitingTotal
        case "tasks": return forYou.my_tasks.isEmpty ? 0 : tasksTotal
        default: return 0
        }
    }

    /// Queue panels not on the page that still have work in them.
    private var offPageQueueIds: [String] {
        let onPage = Set(shownPanels.map(\.id))
        return DashboardLayouts.queueIds.filter { !onPage.contains($0) && queueCount($0) > 0 }
    }

    private func hasContent(_ id: String) -> Bool {
        switch id {
        case "follow_ups": return !forYou.follow_ups.isEmpty
        case "unassigned": return hasTriage
        case "waiting": return !forYou.waiting_on_you.isEmpty
        case "tasks": return !forYou.my_tasks.isEmpty
        case "outstanding_quotes": return !waitingQuotes.isEmpty
        case "recent_calls": return hasRecentCalls
        default: return true
        }
    }

    private var hasTriage: Bool {
        guard let triage = forYou.triage else { return false }
        return !triage.conversations.isEmpty || !triage.tasks.isEmpty
    }

    private var hasRecentCalls: Bool {
        switch recentCalls {
        case .failed: return true
        case .ready(let calls): return !calls.isEmpty
        default: return false
        }
    }

    @ViewBuilder
    private func panelView(_ entry: DashboardLayoutEntry) -> some View {
        if editing {
            VStack(alignment: .leading, spacing: 6) {
                PanelEditBar(
                    label: panelName(entry.id),
                    sizeLabel: DashboardLayouts.sizeLabel(entry.size, locale: appLocale),
                    onEarlier: { moveBy(entry.id, -1) },
                    onLater: { moveBy(entry.id, 1) },
                    onResize: { cycleSize(entry.id) },
                    onRemove: { takeOff(entry.id) },
                    showsName: !hasContent(entry.id)
                )
                if hasContent(entry.id) {
                    panelContent(entry.id)
                } else {
                    PaperCard {
                        EmptyState(
                            title: AppStrings.translate(appLocale, "inbox.forYouPanelEmpty"),
                            size: .panel
                        )
                    }
                }
            }
        } else {
            panelContent(entry.id)
        }
    }

    /// One panel's own content; each of these is empty when it has nothing.
    @ViewBuilder
    private func panelContent(_ id: String) -> some View {
        switch id {
        case "follow_ups": followUpsSection
        case "unassigned": triageSection
        case "waiting": waitingSection
        case "tasks": tasksSection
        case "outstanding_quotes": outstandingQuotesSection
        case "recent_calls": recentCallsBody
        case "response_time":
            ResponseTimeCard(
                report: responseTime,
                days: responseDays,
                onWindow: onResponseWindow,
                onOpenUnanswered: onOpenUnanswered
            )
        case "pipeline":
            PipelineCard(report: pipeline, onOpenConversation: onOpenConversation)
        case "satisfaction":
            SatisfactionCard(
                report: satisfaction,
                days: responseDays,
                onWindow: onResponseWindow,
                onOpenTask: openTask
            )
        case "lead_sources":
            LeadSourcesCard(
                report: leadSources,
                onSetUpSources: onOpenLeadSources
            )
        default:
            EmptyView()
        }
    }

    @ViewBuilder
    private var offPageLines: some View {
        ForEach(offPageQueueIds, id: \.self) { id in
            OffPageLine(
                text: AppStrings.translate(
                    appLocale,
                    "inbox.forYouHiddenQueue",
                    ["panel": panelName(id), "count": String(queueCount(id))]
                ),
                action: { putBack(id) }
            )
        }
    }

    private var layoutToolbar: some View {
        let onPage = Set(shownPanels.map(\.id))
        let addable = DashboardLayouts.panelIds.filter { !onPage.contains($0) }
        return LayoutToolbar(
            addable: addable,
            failed: layoutFailed,
            onAdd: { id in putBack(id) },
            onReset: { resetLayout() }
        )
    }

    private func moveBy(_ id: String, _ delta: Int) {
        let current = effectiveLayout
        let next = DashboardLayouts.move(current, id: id, delta: delta)
        if next == current { return }
        let position = (next.panels.firstIndex { $0.id == id } ?? 0) + 1
        onSaveLayout(
            next,
            AppStrings.translate(
                appLocale,
                "inbox.forYouPanelMoved",
                [
                    "panel": panelName(id),
                    "position": String(position),
                    "count": String(next.panels.count),
                ]
            )
        )
    }

    private func cycleSize(_ id: String) {
        let current = effectiveLayout
        guard let entry = current.panels.first(where: { $0.id == id }) else { return }
        let size = DashboardLayouts.nextSize(entry.size)
        onSaveLayout(
            DashboardLayouts.resize(current, id: id, size: size),
            AppStrings.translate(
                appLocale,
                "inbox.forYouPanelResized",
                [
                    "panel": panelName(id),
                    "size": DashboardLayouts.sizeLabel(size, locale: appLocale),
                ]
            )
        )
    }

    private func takeOff(_ id: String) {
        onSaveLayout(
            DashboardLayouts.remove(effectiveLayout, id: id),
            AppStrings.translate(appLocale, "inbox.forYouPanelRemoved", ["panel": panelName(id)])
        )
        // The #540 set stays in step, so a client that only reads it agrees.
        if DashboardLayouts.isHideable(id) && !hidden.contains(id) {
            onSaveHidden(hidden + [id])
        }
    }

    private func putBack(_ id: String) {
        let message = AppStrings.translate(
            appLocale,
            "inbox.forYouPanelAdded",
            ["panel": panelName(id)]
        )
        let current = effectiveLayout
        if current.panels.contains(where: { $0.id == id }) {
            onAnnounce(message)
        } else {
            onSaveLayout(DashboardLayouts.add(current, id: id), message)
        }
        if DashboardLayouts.isHidden(hidden, id) {
            onSaveHidden(hidden.filter { $0 != id })
        }
    }

    private func resetLayout() {
        onSaveLayout(nil, "")
        if !hidden.isEmpty { onSaveHidden([]) }
    }

    /// #342 — the spam marks that do not look like spam, and the two answers.
    ///
    /// The line says WHICH signal raised it: "4 messages since" reads as a
    /// counter, "you texted them before marking this" reads as the mistake it
    /// probably is.
    @ViewBuilder
    private var spamReviewSection: some View {
        if !spamReview.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                SectionHeader(
                    label: AppStrings.translate(
                        appLocale, "inbox.forYouSectionSpamReview"
                    ),
                    count: spamReview.count
                )
                PaperCard {
                    ForEach(
                        Array(spamReview.enumerated()),
                        id: \.element.conversation_id
                    ) { index, row in
                        if index > 0 { RowDivider() }
                        SpamReviewRow(
                            item: row,
                            onOpen: { onOpenConversation(row.conversation_id) },
                            onAnswer: { notSpam in
                                onAnswerSpamReview(row.conversation_id, notSpam)
                            }
                        )
                    }
                }
            }
        }
    }

    /// #540 — the order the four queues are read in, from the shared rule.
    ///
    /// Ages come from the rows we were sent, which is the honest limit: the oldest
    /// row on this page is not necessarily the oldest in the section, so the age can
    /// be younger than the truth and never older. That is the safe direction for a
    /// number deciding what somebody looks at first.
    private var queueOrder: [QueueOrder.Queue] {
        let now = Date().timeIntervalSince1970
        func age(_ iso: String?) -> TimeInterval? {
            guard let iso, let parsed = parseWireTimestamp(iso) else { return nil }
            return max(0, now - parsed.timeIntervalSince1970)
        }
        return QueueOrder.order(
            QueueOrder.Input(
                unassignedAges:
                    (forYou.triage?.conversations.map { age($0.last_message_at) ?? 0 } ?? [])
                    // A triage task carries no timestamp on this payload, so it
                    // counts towards the number without claiming an age.
                    + (forYou.triage?.tasks.map { _ in TimeInterval(0) } ?? []),
                waiting: forYou.waiting_on_you.map {
                    QueueOrder.Row(ageSeconds: age($0.last_message_at), overdue: $0.has_overdue_task)
                },
                tasks: forYou.my_tasks.map {
                    QueueOrder.Row(ageSeconds: age($0.due_at), overdue: $0.overdue)
                }
            )
        )
    }

    @ViewBuilder
    private var triageSection: some View {
        if let triage = forYou.triage,
           !triage.conversations.isEmpty || !triage.tasks.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                SectionHeader(
                    // #416/D53: renamed from "Triage" — dispatcher language
                    // for a section only owners could see. It is the whole
                    // crew's queue now, and "unassigned" is the word the rest
                    // of the product already uses.
                    label: AppStrings.translate(
                        appLocale, "inbox.forYouSectionUnassigned"
                    ),
                    count: triageConvTotal + triageTaskTotal
                )
                PaperCard {
                    ForEach(
                        Array(triage.conversations.enumerated()),
                        id: \.element.conversation_id
                    ) { index, row in
                        if index > 0 { RowDivider() }
                        PersonRow(
                            name: row.contact?.name ?? formatPhone(row.contact?.phone_e164),
                            phoneNumber: row.contact?.name == nil ? row.contact?.phone_e164 : nil,
                            lastMessageAt: row.last_message_at,
                            preview: messagePreview(row.last_message, locale: appLocale),
                            unread: row.unread,
                            chipLabel: row.status == "new"
                                ? AppStrings.translate(appLocale, "inbox.forYouNewLead") : nil
                        ) { onOpenConversation(row.conversation_id) }
                    }
                    ForEach(
                        Array(triage.tasks.enumerated()),
                        id: \.element.task_id
                    ) { index, row in
                        if index > 0 || !triage.conversations.isEmpty { RowDivider() }
                        TaskLineRow(task: row, onTap: { openTask(row.task_id) })
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var textAlertsSection: some View {
        if !forYou.text_alerts.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                SectionHeader(
                    label: AppStrings.translate(appLocale, "inbox.forYouTextAlerts"),
                    count: forYou.text_alerts.count
                )
                PaperCard {
                    ForEach(Array(forYou.text_alerts.enumerated()), id: \.element.id) { index, row in
                        if index > 0 { RowDivider() }
                        let reason = AppStrings.translate(
                            appLocale,
                            row.kind == "opt_out_hint" ? "inbox.forYouOptOutHint" : "inbox.forYouTextFailed"
                        )
                        PersonRow(
                            name: row.contact.name ?? formatPhone(row.contact.phone_e164),
                            phoneNumber: row.contact.name == nil ? row.contact.phone_e164 : nil,
                            reason: TimedText(visible: reason, spoken: reason)
                        ) { onOpenConversation(row.conversation_id) }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var followUpsSection: some View {
        if !forYou.follow_ups.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                SectionHeader(
                    label: AppStrings.translate(
                        appLocale, "inbox.forYouSectionChaseThese"
                    ),
                    count: followUpTotal
                )
                PaperCard {
                    ForEach(
                        Array(forYou.follow_ups.enumerated()),
                        id: \.element.conversation_id
                    ) { index, row in
                        if index > 0 { RowDivider() }
                        PersonRow(
                            name: row.contact?.name
                                ?? formatPhone(row.contact?.phone_e164),
                            phoneNumber: row.contact?.name == nil ? row.contact?.phone_e164 : nil,
                            lastMessageAt: row.last_message_at,
                            preview: messagePreview(row.last_message, locale: appLocale),
                            // The REASON, not the last-message time: it is what
                            // the member wrote down, and the only thing that
                            // makes the card actionable three days later.
                            // "Chase the quote" is a job; "Chase this" is a
                            // chore.
                            reason: (row.note?.isBlank == false)
                                ? TimedText(visible: row.note!, spoken: row.note!)
                                : timedText(locale: appLocale) { time in
                                    AppStrings.translate(
                                        appLocale,
                                        "inbox.forYouWhyNoReply",
                                        ["when": time(row.last_message_at)]
                                    )
                                },
                            unread: row.unread
                        ) { onOpenConversation(row.conversation_id) }
                    }
                }
            }
        }
    }

    private var lateTaskReason: TimedText {
        let text = AppStrings.translate(appLocale, "inbox.forYouWhyOverdueTask")
        return TimedText(visible: text, spoken: text)
    }

    @ViewBuilder
    private var waitingSection: some View {
        if !forYou.waiting_on_you.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                SectionHeader(
                    label: AppStrings.translate(appLocale, "inbox.forYouSectionWaiting"),
                    count: waitingTotal
                )
                PaperCard {
                    ForEach(
                        Array(forYou.waiting_on_you.enumerated()),
                        id: \.element.conversation_id
                    ) { index, row in
                        if index > 0 { RowDivider() }
                        PersonRow(
                            name: row.contact?.name ?? formatPhone(row.contact?.phone_e164),
                            phoneNumber: row.contact?.name == nil ? row.contact?.phone_e164 : nil,
                            lastMessageAt: row.last_message_at,
                            preview: messagePreview(row.last_message, locale: appLocale),
                            reason: row.has_overdue_task ? lateTaskReason : nil,
                            late: true,
                            unread: row.unread
                        ) { onOpenConversation(row.conversation_id) }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var tasksSection: some View {
        if !forYou.my_tasks.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                SectionHeader(
                    label: AppStrings.translate(appLocale, "inbox.forYouSectionTasks"),
                    count: tasksTotal
                )
                PaperCard {
                    ForEach(
                        Array(forYou.my_tasks.enumerated()),
                        id: \.element.task_id
                    ) { index, row in
                        if index > 0 { RowDivider() }
                        TaskLineRow(
                            task: row,
                            onDone: { onTaskDone(row) },
                            onTap: { openTask(row.task_id) }
                        )
                    }
                }
            }
        }
    }

    /// #287: a morning's worth. The rest is the thread list's job.
    private var waitingQuotes: [Quote] {
        Array(
            outstandingQuotes
                .sorted { ($0.sent_at ?? "\u{FFFF}") < ($1.sent_at ?? "\u{FFFF}") }
                .prefix(6)
        )
    }

    /// #287 — the quotes nobody has answered yet, above the call history.
    ///
    /// Money a customer was asked for and has not answered outranks a list of
    /// calls that already happened. OLDEST FIRST, the opposite of every other
    /// list on this screen and deliberately: a quote sent this morning needs
    /// nothing, and one sent nine days ago is the one going cold.
    ///
    /// Not hideable, which follows the line DashboardPanels already draws — the
    /// measures come off, the queues do not, because hiding a queue is a way to
    /// stop seeing work.
    @ViewBuilder
    private var outstandingQuotesSection: some View {
        if !waitingQuotes.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                SectionHeader(
                    label: AppStrings.translate(appLocale, "quotes.outstandingTitle"),
                    count: outstandingQuoteTotal ?? outstandingQuotes.count
                )
                PaperCard {
                    ForEach(Array(waitingQuotes.enumerated()), id: \.element.id) {
                        index, quote in
                        if index > 0 { RowDivider() }
                        let amount = quote.amountLabel(locale: appLocale)
                        OutstandingQuoteRow(
                            quote: quote,
                            amount: amount,
                            onTap: { onOpenConversation(quote.conversation_id) },
                            chased: chasedQuotes?.contains(quote.id),
                            onChase: {
                                // The note is what makes the reminder actionable
                                // three days later: "Chase this" is a chore, and
                                // "Chase the $450 quote — replace the water
                                // heater" is a job.
                                onChaseQuote(
                                    quote,
                                    String(
                                        AppStrings.translate(
                                            appLocale,
                                            "quotes.chaseNote",
                                            [
                                                "amount": amount,
                                                "description": quote.description,
                                            ]
                                        ).prefix(SnoozeTiming.noteMax)
                                    )
                                )
                            },
                            chaseLabel: AppStrings.translate(appLocale, "quotes.chase"),
                            chasingLabel: AppStrings.translate(appLocale, "quotes.chasing")
                        )
                    }
                }
            }
        }
    }

    // Recent calls (#161/D43) — the mobile doorway into the Calls surface.
    // Hidden entirely while loading or empty; an honest error line when the
    // log couldn't load (Android twin parity). #736: a panel like any other,
    // and the #540 hidden set takes it off through `shownPanels`.

    @ViewBuilder
    private var recentCallsBody: some View {
        switch recentCalls {
        case .loading:
            EmptyView()
        case .failed:
            VStack(alignment: .leading, spacing: 0) {
                recentCallsHeader
                PaperCard {
                    Text(AppStrings.translate(appLocale, "inbox.forYouCallsLoadFailed"))
                        .font(.golos(12))
                        .foregroundStyle(BrandColor.muted500)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 12)
                }
            }
        case .ready(let calls):
            if !calls.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    recentCallsHeader
                    PaperCard {
                        ForEach(Array(calls.enumerated()), id: \.element.id) { index, call in
                            if index > 0 { RowDivider() }
                            RecentCallRow(call: call, onTap: callTap(call))
                        }
                    }
                }
            }
        }
    }

    /// "Recent calls" + the shell-wired "View all" doorway (hidden until wired).
    private var recentCallsHeader: some View {
        HStack(alignment: .firstTextBaseline) {
            SectionHeader(
                label: AppStrings.translate(appLocale, "inbox.forYouRecentCalls")
            )
            Spacer()
            if let onOpenCalls {
                Button(
                    AppStrings.translate(appLocale, "inbox.forYouViewAllCalls"),
                    action: onOpenCalls
                )
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .fixedSize()
                    .padding(.trailing, 6)
            }
        }
    }
}

/// One recent call: direction/outcome glyph, contact-or-number, relative
/// time. Amber only for the actionable inbound miss (calm system); tappable
/// into the conversation only when one exists.
/// One unanswered quote: what it is worth, what it is for, and how long it has
/// been waiting.
///
/// The AGE, not the deadline. "Sent 9 days ago" is the fact that decides whether
/// to chase; the deadline is only the reason the row will vanish on its own.
private struct OutstandingQuoteRow: View {
    let quote: Quote
    let amount: String
    let onTap: @MainActor () -> Void
    /// True once chased; NIL when this member cannot chase at all.
    let chased: Bool?
    let onChase: @MainActor () -> Void
    let chaseLabel: String
    let chasingLabel: String

    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        // Past large text one line is wider than the phone.
        let largeText = textSize.isAccessibilitySize
        let layout = largeText
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 8))
        layout {
            Text(amount)
                .font(.golos(13, weight: .semibold))
                .monospacedDigit()
                .foregroundStyle(BrandColor.ink)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
            Text(quote.description)
                .font(.golos(13))
                .foregroundStyle(BrandColor.muted500)
                .lineLimit(largeText ? nil : 1)
                .truncationMode(.tail)
            if !largeText { Spacer(minLength: 4) }
            if let sent = quote.sent_at {
                Text(relativeTime(sent))
                    .exactTime(sent)
                    .font(.golos(11))
                    .monospacedDigit()
                    .foregroundStyle(BrandColor.muted300)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
            }
            if let chased {
                if chased {
                    Text(chasingLabel)
                        .font(.golos(11.5, weight: .semibold))
                        .foregroundStyle(BrandColor.muted400)
                        .fixedSize(horizontal: true, vertical: false)
                } else {
                    Button(chaseLabel, action: onChase)
                        .buttonStyle(.secondary)
                        .controlSize(.small)
                        .fixedSize(horizontal: true, vertical: false)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .contentShape(Rectangle())
        .onTapGesture { onTap() }
    }
}

private struct RecentCallRow: View {
    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize
    let call: Call
    let onTap: (@MainActor () -> Void)?

    private var name: String { callerDisplayName(call, locale: appLocale) }

    private var directionIcon: String {
        if call.direction == "outbound" { return "phone.arrow.up.right" }
        if call.outcome == CallOutcome.missed { return "phone.arrow.down.left" }
        return "phone.arrow.down.left.fill"
    }

    private var metaColor: Color {
        isActionableMiss(call) ? BrandColor.overdueAmber : BrandColor.muted400
    }

    private var when: some View {
        Text(relativeTime(call.started_at))
            .exactTime(call.started_at)
            .font(.golos(11))
            .monospacedDigit()
            .foregroundStyle(BrandColor.muted300)
            // #566: `relativeTime` reaches "Jul 16 2025" past a week — a
            // multi-word string that wraps when squeezed. Kept whole so the
            // name beside it is what gives way.
            .lineLimit(1)
            .fixedSize(horizontal: true, vertical: false)
    }

    var body: some View {
        // Past large text the time drops under the call, so neither is cut.
        let largeText = textSize.isAccessibilitySize
        HStack(spacing: 11) {
            InitialsAvatar(name: knownCaller(call), size: 34)
            VStack(alignment: .leading, spacing: 1) {
                Text(name)
                    .font(.golos(13, weight: .semibold))
                    .foregroundStyle(BrandColor.ink)
                    .lineLimit(largeText ? nil : 1)
                HStack(spacing: 5) {
                    Image(systemName: directionIcon)
                        .font(.scaled(IconSize.small, weight: .medium))
                        .foregroundStyle(metaColor)
                    // #566: the same unbounded label as the /calls row —
                    // "Answered by <display_name> · 4m 32s", with display_name
                    // capped at 80 characters (routes/me.ts). Android's twin has
                    // had maxLines = 1 since it shipped; this was the last of the
                    // three clients left to wrap.
                    Text(callOutcomeLabel(call, locale: appLocale))
                        .font(.golos(11.5, weight: isActionableMiss(call) ? .semibold : .regular))
                        .foregroundStyle(metaColor)
                        .lineLimit(largeText ? nil : 1)
                        .truncationMode(.tail)
                }
                if largeText { when }
            }
            Spacer(minLength: 8)
            if !largeText { when }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .contentShape(Rectangle())
        .onTapGesture { onTap?() }
        .phoneNumberCopyOnHold(call.caller_e164.flatMap { name == formatPhone($0) ? $0 : nil })
    }
}

/// One person in a queue: who, when, what they said, and a `reason` only where
/// the heading does not give it.
private struct PersonRow: View {
    let name: String?
    let phoneNumber: String?
    var lastMessageAt: String? = nil
    var preview = ""
    var reason: TimedText? = nil
    var late = false
    var unread = false
    var chipLabel: String? = nil
    let onTap: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    private var displayName: String {
        let trimmed = name ?? ""
        return trimmed.isEmpty
            ? AppStrings.translate(appLocale, "inbox.forYouUnknownCaller")
            : trimmed
    }

    var body: some View {
        // Past large text the time drops under the name, so neither is cut.
        let largeText = textSize.isAccessibilitySize
        let titleLayout = largeText
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2))
            : AnyLayout(HStackLayout(spacing: 7))
        Button(action: onTap) {
            HStack(spacing: 11) {
                InitialsAvatar(name: name, size: 38)
                VStack(alignment: .leading, spacing: 2) {
                    titleLayout {
                        Text(displayName)
                            .font(.golos(13.5, weight: .semibold))
                            .foregroundStyle(BrandColor.ink)
                            .lineLimit(largeText ? nil : 1)
                        if let chipLabel {
                            DsChip(text: chipLabel)
                        }
                        if !largeText {
                            Spacer(minLength: 0)
                        }
                        whenAndUnread
                    }
                    if !preview.isEmpty {
                        Text(preview)
                            .font(.golos(12))
                            .foregroundStyle(BrandColor.muted600)
                            .lineLimit(2)
                            .multilineTextAlignment(.leading)
                    }
                    if let reason {
                        Text(reason.visible)
                            .spokenAs(reason)
                            .font(.golos(11.5, weight: late ? .semibold : .regular))
                            .foregroundStyle(late ? BrandColor.overdueAmber : BrandColor.muted400)
                            .multilineTextAlignment(.leading)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 11)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .phoneNumberCopyOnHold(phoneNumber)
        // Same as the inbox + notification rows: the AttentionDot is the only
        // unread signal, and it is invisible to VoiceOver.
        .accessibilityValue(
            unread ? AppStrings.translate(appLocale, "inbox.rowStateUnread") : ""
        )
    }

    private var whenAndUnread: some View {
        HStack(spacing: 6) {
            if unread {
                AttentionDot()
            }
            if let lastMessageAt {
                Text(relativeTime(lastMessageAt))
                    .exactTime(lastMessageAt)
                    .font(.golos(11))
                    .monospacedDigit()
                    .foregroundStyle(BrandColor.muted300)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
            }
        }
    }
}

/// When a task happens, who for and where. `onDone` ticks it off, and is nil where that isn't offered.
private struct TaskLineRow<Row: QueuedTask>: View {
    let task: Row
    var onDone: (@MainActor () -> Void)?
    let onTap: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        HStack(spacing: 0) {
            if let onDone {
                Button(action: onDone) { TaskDoneRing(isDone: false) }
                    .buttonStyle(.plain)
                    .accessibilityLabel(AppStrings.translate(appLocale, "contactsTasks.markDone"))
                    .accessibilityValue(task.title)
            }
            Button(action: onTap) { details }
                .buttonStyle(.plain)
        }
        // The ring sits inside its 44 points, so this puts it level with the avatars.
        .padding(.leading, onDone == nil ? 16 : 5)
        .padding(.trailing, 16)
    }

    private var details: some View {
        let timing = queuedTaskTiming(task, now: Date(), locale: appLocale)
        let place = queuedTaskPlace(task)
        let lines = textSize.isAccessibilitySize ? nil : 1
        return VStack(alignment: .leading, spacing: 0) {
            Text(task.title)
                .font(.golos(13.5, weight: .semibold))
                .foregroundStyle(BrandColor.ink)
                .lineLimit(lines)
            WrappingRows(spacing: 10, lineSpacing: 0) {
                if let timing {
                    Text(timing.text.visible)
                        .spokenAs(timing.text)
                        .font(.golos(11.5, weight: timing.late ? .bold : .regular))
                        // Overdue = amber, never red (calm system).
                        .foregroundStyle(timing.late ? BrandColor.overdueAmber : BrandColor.muted400)
                        .padding(.top, 2)
                }
                if !place.isEmpty {
                    Text(place)
                        .font(.golos(11.5))
                        .foregroundStyle(BrandColor.muted400)
                        .lineLimit(lines)
                        .padding(.top, 2)
                }
            }
        }
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .contentShape(Rectangle())
    }
}

// MARK: - Previews (inline mock data — nothing fetches)

private func previewCall(
    id: String,
    outcome: String?,
    direction: String,
    contactName: String? = nil,
    callerE164: String? = nil,
    forwardSeconds: Int = 0,
    startedAt: String = "2026-07-16T09:05:00Z"
) -> Call {
    Call(
        id: id,
        call_session_id: "sess-\(id)",
        caller_e164: callerE164,
        contact_id: nil,
        contact_name: contactName,
        caller_name: nil,
        phone_number_id: nil,
        conversation_id: "conv-\(id)",
        outcome: outcome,
        direction: direction,
        forward_seconds: forwardSeconds,
        screening_result: nil,
        stir_attestation: nil,
        voicemail_seconds: nil,
        answered_by_user_id: nil,
        answered_by_name: nil,
        started_at: startedAt
    )
}

#Preview("Recent calls section") {
    ForYouList(
        forYou: ForYou(waiting_on_you: [], my_tasks: [], triage: nil),
        spamReview: [],
        onAnswerSpamReview: { _, _ in },
        recentCalls: .ready([
            previewCall(
                id: "c1",
                outcome: CallOutcome.missed,
                direction: "inbound",
                contactName: "Dana Whitcomb"
            ),
            previewCall(
                id: "c2",
                outcome: CallOutcome.answered,
                direction: "inbound",
                callerE164: "+14155550188",
                forwardSeconds: 272
            ),
            previewCall(
                id: "c3",
                outcome: CallOutcome.answered,
                direction: "outbound",
                contactName: "Ari Benson",
                forwardSeconds: 58
            ),
        ]),
        outstandingQuotes: [],
        chasedQuotes: [],
        onChaseQuote: { _, _ in },
        // #239: nil report — the preview shows the "working it out" state.
        responseTime: nil,
        responseDays: 30,
        onResponseWindow: { _ in },
        // #313: nil report — the preview shows the "reading your ratings" state.
        satisfaction: nil,
        referralMoment: nil,
        referrals: nil,
        onReferralAnswered: {},
        // #354: nil report — the preview shows the card's absent state, which
        // is what a workspace with no quotes actually sees.
        pipeline: nil,
        leadSources: nil,
        onOpenConversation: { _ in },
        onTaskDone: { _ in },
        readState: CompanyReadState(),
        onOpenNotifications: {},
        onOpenCalls: {},
        onRefresh: {},
        company: nil,
        onOpenContacts: {},
        onOpenSettings: { _ in },
        onOpenLeadSources: {},
        onOpenUnanswered: {},
        // #540: previews render the whole screen — nothing put away.
        hidden: [],
        layout: nil,
        editing: false,
        layoutFailed: false,
        onToggleEditing: {},
        onSaveLayout: { _, _ in },
        onSaveHidden: { _ in },
        onAnnounce: { _ in }
    )
}

#Preview("Recent calls · load failure") {
    ForYouList(
        forYou: ForYou(waiting_on_you: [], my_tasks: [], triage: nil),
        spamReview: [],
        onAnswerSpamReview: { _, _ in },
        recentCalls: .failed("Something went wrong."),
        outstandingQuotes: [],
        chasedQuotes: [],
        onChaseQuote: { _, _ in },
        // #239: nil report — the preview shows the "working it out" state.
        responseTime: nil,
        responseDays: 30,
        onResponseWindow: { _ in },
        // #313: nil report — the preview shows the "reading your ratings" state.
        satisfaction: nil,
        referralMoment: nil,
        referrals: nil,
        onReferralAnswered: {},
        // #354: nil report — the preview shows the card's absent state, which
        // is what a workspace with no quotes actually sees.
        pipeline: nil,
        leadSources: nil,
        onOpenConversation: { _ in },
        onTaskDone: { _ in },
        readState: CompanyReadState(),
        onOpenNotifications: {},
        onOpenCalls: {},
        onRefresh: {},
        company: nil,
        onOpenContacts: {},
        onOpenSettings: { _ in },
        onOpenLeadSources: {},
        onOpenUnanswered: {},
        // #540: previews render the whole screen — nothing put away.
        hidden: [],
        layout: nil,
        editing: false,
        layoutFailed: false,
        onToggleEditing: {},
        onSaveLayout: { _, _ in },
        onSaveHidden: { _ in },
        onAnnounce: { _ in }
    )
}

/// #342 — the strip that says a spam mark may have been a mistake. Previewed
/// on its own because it renders on almost no real day, which is exactly the
/// kind of surface that rots unseen.
#Preview("Marked spam, still texting") {
    ForYouList(
        forYou: ForYou(waiting_on_you: [], my_tasks: [], triage: nil),
        spamReview: [
            SpamReviewItem(
                conversation_id: "conv-1",
                contact: ContactSummary(
                    id: "c1",
                    name: "Maria Alvarez",
                    phone_e164: "+14155551000"
                ),
                marked_at: "2026-06-26T12:00:00Z",
                marked_by_user_id: "u1",
                inbound_since: 4,
                last_inbound_at: "2026-07-25T09:00:00Z",
                we_texted_them: true,
                sustained: false,
                high_volume: false
            )
        ],
        onAnswerSpamReview: { _, _ in },
        recentCalls: .ready([]),
        outstandingQuotes: [],
        chasedQuotes: [],
        onChaseQuote: { _, _ in },
        // #239: nil report — the preview shows the "working it out" state.
        responseTime: nil,
        responseDays: 30,
        onResponseWindow: { _ in },
        // #313: nil report — the preview shows the "reading your ratings" state.
        satisfaction: nil,
        referralMoment: nil,
        referrals: nil,
        onReferralAnswered: {},
        // #354: nil report — the preview shows the card's absent state, which
        // is what a workspace with no quotes actually sees.
        pipeline: nil,
        leadSources: nil,
        onOpenConversation: { _ in },
        onTaskDone: { _ in },
        readState: CompanyReadState(),
        onOpenNotifications: {},
        onOpenCalls: {},
        onRefresh: {},
        company: nil,
        onOpenContacts: {},
        onOpenSettings: { _ in },
        onOpenLeadSources: {},
        onOpenUnanswered: {},
        // #540: previews render the whole screen — nothing put away.
        hidden: [],
        layout: nil,
        editing: false,
        layoutFailed: false,
        onToggleEditing: {},
        onSaveLayout: { _, _ in },
        onSaveHidden: { _ in },
        onAnnounce: { _ in }
    )
}

/// #342 — one spam mark that does not look like spam, and the two answers.
/// Both end the prompt: one lifts the mark, the other confirms it without
/// making the decision permanent again.
private struct SpamReviewRow: View {
    let item: SpamReviewItem
    let onOpen: @MainActor () -> Void
    let onAnswer: @MainActor (Bool) -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button(action: onOpen) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.contact?.name ?? formatPhone(item.contact?.phone_e164))
                        .font(.golos(14.5, weight: .semibold))
                        .foregroundStyle(BrandColor.ink)
                    Text(spamReviewReason(item, locale: appLocale))
                        .font(.golos(11.5))
                        .foregroundStyle(
                            item.we_texted_them ? BrandColor.coral : BrandColor.muted500
                        )
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .buttonStyle(.plain)
            .phoneNumberCopyOnHold(item.contact?.name == nil ? item.contact?.phone_e164 : nil)

            HStack(spacing: 10) {
                Button(AppStrings.translate(appLocale, "inbox.forYouNotSpam")) {
                    onAnswer(true)
                }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                Button(AppStrings.translate(appLocale, "inbox.forYouStillSpam")) {
                    onAnswer(false)
                }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 11)
    }
}
