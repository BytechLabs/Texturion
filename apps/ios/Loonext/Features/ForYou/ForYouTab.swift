import SwiftUI

/// The first tab, which everybody lands on (D262). This half reads and writes;
/// `ForYouPage` is what it looks like.
@MainActor
struct ForYouTab: View {
    private struct QueueScope: Equatable {
        let companyId: String
        let lineId: String?
    }

    let graph: AppGraph
    let companyId: String
    let me: Me
    /// #556: the same instance the account sheet and the notifications screen read,
    /// so the dot on the bell clears the frame a mark-read lands.
    let readState: CompanyReadState
    let onOpenNotifications: @MainActor () -> Void
    /// Opens another workspace, once an invite to it was accepted here.
    let onSwitchWorkspace: @MainActor (String) -> Void
    /// Goes up when Settings closes: what was changed there shows here.
    var settingsClosed = 0

    @Environment(\.appLocale) private var appLocale
    @State private var state: LoadState<ForYou> = .loading
    @State private var loadedScope: QueueScope?
    @State private var lineSelection: QueueScope?
    @State private var refreshKey = 0
    /// D277: whoever answered with a time says so in their row.
    @State private var offers: [VisitOffer] = []
    @State private var invites: [Invite] = []
    @State private var decisions: ScheduleDecisions?
    @State private var recentCalls: [Call] = []
    @State private var blockedPhones: Set<String> = []
    /// D259: who still owes money, and what can be done about it.
    @State private var moneyOwed: MoneyOwed?
    @State private var paymentChanger: PaymentChanger?
    @State private var quotes: [Quote] = []
    /// D223: the quote whose reminder is on its way out.
    @State private var quoteChaser: QuoteChaser?
    /// #342: spam marks that do not look like spam. Empty on nearly every day, and
    /// not a badge or a push: a signal you find, not one that finds you.
    @State private var spamReview: [SpamReviewItem] = []
    /// #313: "how fast did we answer" and "did it land" are one question over one
    /// period, so the two reports share it. Nil until somebody picks.
    @State private var pickedDays: Int?
    @State private var responseTime: ResponseTimeReport?
    @State private var satisfaction: SatisfactionReport?
    /// #354 and #301: how this month's quotes did, and where its customers came from.
    @State private var pipeline: PipelineReportResponse?
    @State private var leadSources: LeadSourceReport?
    /// #288: whether this crew has earned the referral ask, and the link it would share.
    @State private var referralMoment: ReferralMoment?
    @State private var referrals: ReferralsView?
    @State private var referralAnswered = false
    /// D316: the workspace while nobody has said whether its emergency reply comes back.
    @State private var emergencyReplyOff: CompanyView?
    @State private var isSavingEmergencyReply = false
    /// #508: how many times the unanswered row was pressed. A repeat press has to put
    /// the inbox's filter back after they wandered off it, and an unchanged command
    /// says nothing new.
    @State private var unansweredTaps = 0
    /// #540: what they have put away, held here because a press shows at once and `me`
    /// won't refresh until the next app load. Nil until they change something.
    @State private var hiddenOverride: [String]?
    /// #736: their arrangement, the same way. Nil with `layoutSeeded` is a reset to
    /// the default, which an optional alone can't tell from not having chosen.
    @State private var layoutOverride: DashboardLayout?
    @State private var layoutSeeded = false
    @State private var arranging = false
    @State private var members: [Member] = []
    @State private var layoutFailed = false

    private var responseDays: Int { pickedDays ?? 30 }

    private var membership: Membership? { me.memberships.first { $0.company_id == companyId } }

    private var lines: [PhoneNumberSummary] { accessiblePhoneLines(me.company?.numbers ?? []) }

    private var selectedLine: PhoneNumberSummary? {
        guard lines.count > 1, lineSelection?.companyId == companyId else { return nil }
        return lines.first { $0.id == lineSelection?.lineId }
    }

    private var queueScope: QueueScope { QueueScope(companyId: companyId, lineId: selectedLine?.id) }

    /// The set to render from: whatever this session last chose, else the server's.
    private var hidden: [String] { hiddenOverride ?? membership?.dashboard_hidden ?? [] }

    /// The arrangement to render from, nil for the default.
    private var layout: DashboardLayout? {
        layoutSeeded ? layoutOverride : DashboardLayouts.normalise(membership?.dashboard_layout)
    }

    private var loaded: ForYou? {
        guard loadedScope == queueScope, case .ready(let forYou) = state else { return nil }
        return forYou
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
            if let loaded {
                page(loaded)
            } else {
                VStack(alignment: .leading, spacing: 14) {
                    header
                    if loadedScope == queueScope, case .failed(let message) = state {
                        LoadError(message: message) { refreshKey += 1 }
                    } else {
                        PaperCard { ListSkeleton(rows: 5, avatar: true, lines: 2, inset: 16) }
                            .fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 0)
                    }
                }
                .padding(.horizontal, 18)
                .padding(.top, 8)
                .contentMaxWidth()
                .background(BrandColor.canvas)
            }
        }
        .task(id: "\(companyId)#\(selectedLine?.id ?? "")#\(refreshKey)") { await reload() }
        .task(id: "\(companyId)#\(refreshKey)") { await reloadOffers() }
        .task(id: "\(companyId)#\(refreshKey)") { await reloadSpamReview() }
        .task(id: "\(companyId)#\(refreshKey)") {
            if let mine = try? await graph.meApi.myInvites() { invites = mine }
        }
        .task(id: "\(companyId)#\(refreshKey)") { await reloadRecentCalls() }
        .task(id: "\(companyId)#\(refreshKey)") { await reloadPipeline() }
        .task(id: "\(companyId)#\(refreshKey)") { await reloadDecisions() }
        .task(id: "\(companyId)#\(refreshKey)") { await reloadMoney() }
        .task(id: "\(companyId)#\(refreshKey)") { await reloadReferralMoment() }
        .task(id: "\(companyId)#\(refreshKey)") { await reloadEmergencyReplyOff() }
        .task(id: "\(companyId)#\(refreshKey)#\(responseDays)") {
            await reloadResponseTime()
        }
        .task(id: "\(companyId)#\(refreshKey)#\(responseDays)") {
            await reloadSatisfaction()
        }
        .task(id: companyId) {
            // Any conversation/task/call movement can change the queue —
            // refetch quietly.
            for await event in await graph.realtime.events() {
                if event.event.hasPrefix("message.") ||
                    event.event.hasPrefix("conversation.") ||
                    event.event.hasPrefix("task.") ||
                    event.event == "payment.updated" || event.event == "quote.updated" ||
                    event.event == "contact.changed" ||
                    event.event.hasPrefix("call.") || event.isReadBy(me.user_id) {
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
        .onChange(of: AskToText.shared.answers) { refreshKey += 1 }
        .onChange(of: settingsClosed) { refreshKey += 1 }
    }

    private var header: ForYouHeader {
        var options: [LineOption] = []
        if lines.count > 1 {
            options.append(LineOption(id: nil, label: AppStrings.translate(appLocale, "inbox.forYouAllNumbers")))
            options += lines.map { LineOption(id: $0.id, label: phoneLineName($0)) }
        }
        let showsPage = loaded != nil
        return ForYouHeader(
            unread: readState.unreadCount > 0,
            onOpenNotifications: onOpenNotifications,
            lines: options,
            line: selectedLine.map { LineOption(id: $0.id, label: phoneLineName($0)) },
            onLine: { lineSelection = QueueScope(companyId: companyId, lineId: $0) },
            canArrange: showsPage,
            onArrange: { arranging = true }
        )
    }

    private var arrangement: PageArrangement {
        PageArrangement(
            stored: layout, hidden: hidden, locale: appLocale, hasTeammates: members.hasTeammates,
            saveLayout: saveLayout, saveHidden: saveHidden
        )
    }

    private func page(_ forYou: ForYou) -> some View {
        ForYouPage(
            content: content(forYou),
            actions: actions,
            arrangement: arrangement,
            oneLine: selectedLine != nil,
            header: header,
            decisions: decisions,
            onRefresh: refresh,
            banner: {
                WorkspaceInvitesCard(invites: invites, onJoin: join)
                // #310: only while the carriers have the number, when nothing else can happen.
                WhileYouWait(
                    company: me.company,
                    onOpenContacts: { AppRouter.shared.openContacts = true },
                    onOpenSettings: { AppRouter.shared.openSettingsSection = $0 }
                )
                EmergencyReplyOffCard(
                    company: emergencyReplyOff,
                    role: membership?.role,
                    isSaving: isSavingEmergencyReply,
                    onAnswer: { on in Task { await answerEmergencyReply(on) } }
                )
            },
            referral: {
                ReferralAskCard(
                    moment: referralAnswered ? nil : referralMoment,
                    referrals: referrals,
                    onAnswered: { Task { await answerReferralAsk() } }
                )
            }
        )
        .sheet(isPresented: $arranging) { ArrangeSheet(page: arrangement, failed: layoutFailed) }
        .task(id: arranging) {
            // Kept by the lists that show who has what.
            let kept: Page<Member>? = await graph.api.cachedGet("/v1/members", companyId: companyId)
            members = kept?.data ?? []
        }
    }

    private func content(_ forYou: ForYou) -> ForYouContent {
        ForYouContent(
            forYou: forYou,
            offers: offers,
            spamReview: spamReview,
            moneyOwed: moneyOwed,
            quotes: quotes,
            recentCalls: recentCalls,
            blockedPhones: blockedPhones,
            responseTime: responseTime,
            satisfaction: satisfaction,
            pipeline: pipeline,
            leadSources: leadSources,
            reportDays: responseDays,
            pickedReportDays: pickedDays != nil
        )
    }

    private var actions: ForYouActions {
        ForYouActions(
            openConversation: { AppRouter.shared.openConversationId = $0 },
            openTask: { AppRouter.shared.openTaskId = $0 },
            openTasks: { AppRouter.shared.openTasksFor = $0 },
            openCalls: { AppRouter.shared.openCalls = true },
            openUnanswered: openUnanswered,
            openLeadSources: {
                AppRouter.shared.openSettingsAnchor = leadSourcesAnchor
                AppRouter.shared.openSettingsSection = .numbers
            },
            completeTask: completeTask,
            finishReminder: { finishReminder($0, true) },
            answerSpamReview: answerSpamReview,
            pickReportDays: { pickedDays = $0 },
            payments: paymentChanger,
            quotes: quoteChaser
        )
    }

    /// #508: the destination goes first, so the inbox reads it whether it is already
    /// on screen or gets composed by the switch.
    private func openUnanswered() {
        unansweredTaps += 1
        AppRouter.shared.inboxDestination = InboxDestination(filter: .awaiting, token: unansweredTaps)
        AppRouter.shared.openInbox = true
    }

    private func answerSpamReview(_ conversationId: String, _ notSpam: Bool) {
        Task {
            do {
                try await graph.forYouApi.answerSpamReview(
                    companyId: companyId, conversationId: conversationId, notSpam: notSpam
                )
            } catch {
                AppRouter.shared.say(error.userMessage)
            }
            refreshKey += 1
        }
    }

    private func join(_ invite: Invite) async throws {
        let joined = try await graph.meApi.acceptInvite(invite.id).company_id
        invites.removeAll { $0.id == invite.id }
        onSwitchWorkspace(joined)
    }

    /// Awaited together, so the pull-to-refresh spinner settles when the page is current.
    private func refresh() async {
        await reload()
        await reloadOffers()
        await reloadDecisions()
        await reloadRecentCalls()
        await reloadPipeline()
        await reloadMoneyOwed()
        await reloadQuotes()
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
            // The pass that replaced this one is already running.
        } catch {
            guard !Task.isCancelled, loadedScope == scope else { return }
            // Only a first load has nothing better to show than the failure.
            if case .ready = state, (error as? ApiError)?.invalidatesOfflineReads != true { return }
            state = .failed(error.userMessage)
        }
    }

    private func setDone(_ task: ForYouTask, _ done: Bool) {
        let before = state
        if done, case .ready(let queue) = state { state = .ready(queue.withoutMyTask(task.task_id)) }
        tick(before: before, said: done ? "contactsTasks.markedDone" : nil) {
            try await graph.outbox.setTaskDone(
                companyId: companyId, taskId: task.task_id, messageId: task.message_id, done: done
            )
        } undo: {
            setDone(task, false)
        }
    }

    private func finishReminder(_ reminder: ForYouFollowUp, _ done: Bool) {
        let before = state
        if done, case .ready(let queue) = state { state = .ready(queue.withoutReminder(reminder.conversation_id)) }
        let conversations = MessagingRepository(api: graph.api)
        let id = reminder.conversation_id
        tick(before: before, said: done ? "inbox.forYouReminderDone" : nil) {
            if done {
                try await conversations.unsnooze(companyId: companyId, conversationId: id)
            } else {
                try await conversations.snooze(
                    companyId: companyId, conversationId: id,
                    untilISO: reminder.due_at, note: reminder.note, kind: .followUp
                )
            }
        } undo: {
            finishReminder(reminder, false)
        }
    }

    /// A cancelled job was marked done with its answer, so only the way back is here.
    private func reopen(_ taskId: String) {
        tick(before: state, said: nil) {
            try await graph.outbox.setTaskDone(companyId: companyId, taskId: taskId, messageId: nil, done: false)
        } undo: {}
    }

    private func offerUndo(_ said: String, undo: @escaping @MainActor () -> Void) {
        AppRouter.shared.notice = Toast.undoable(
            id: AppRouter.newNoticeId(),
            text: AppStrings.translate(appLocale, said),
            locale: appLocale,
            undo: undo
        )
    }

    /// Saves a row that was ticked off, or put back. `said` is nil when putting it back.
    private func tick(
        before: LoadState<ForYou>,
        said: String?,
        change: @escaping @MainActor () async throws -> Void,
        undo: @escaping @MainActor () -> Void
    ) {
        if said != nil { Haptics.confirm() }
        Task {
            do {
                try await change()
                if let said { offerUndo(said, undo: undo) }
            } catch {
                state = before
                AppRouter.shared.say(error.userMessage)
            }
            refreshKey += 1
        }
    }

    // MARK: - The rest of the page
    //
    // Each of these is quiet when it fails and leaves what was on screen: they are
    // panels to look at, and an error about one would be louder than what it reports.

    /// Visits whose event a calendar changed. This one says so when it can't load,
    /// because somebody has to answer it.
    private func reloadDecisions() async {
        if decisions?.companyId != companyId {
            decisions = ScheduleDecisions(api: graph.forYouApi, companyId: companyId) { decision, action in
                refreshKey += 1
                if action == "cancelled" { offerUndo("calendarFeed.jobCancelled") { reopen(decision.task.id) } }
            }
        }
        await decisions?.load()
    }

    private var completeTask: (@MainActor (ForYouTask) -> Void)? {
        guard canWrite else { return nil }
        return { setDone($0, true) }
    }

    private var canWrite: Bool { MemberRole.has(membership?.role, Capability.conversationsNote) }

    private func reloadOffers() async {
        if let fresh = try? await VisitOffersApi(api: graph.api, companyId: companyId).offers() { offers = fresh }
    }

    /// Only for somebody who may unmark one.
    private func reloadSpamReview() async {
        if canWrite, let page = try? await graph.forYouApi.spamReview(companyId: companyId) {
            spamReview = page.data
        }
    }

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
            membership?.role,
            Capability.billingManage
        )
    }

    /// #288: the link is a second read, and only for a crew about to be asked: reading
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

    /// Settings answers the same question, and `me` is as old as the last start of the app. So
    /// only a workspace that was told asks again.
    private func reloadEmergencyReplyOff() async {
        guard me.company?.emergency_reply_went_off == true else {
            emergencyReplyOff = nil
            return
        }
        let repo = SettingsRepository(api: graph.api, sessionStore: graph.sessionStore)
        if let fresh = try? await repo.company(companyId) { emergencyReplyOff = fresh }
    }

    private func answerEmergencyReply(_ on: Bool) async {
        isSavingEmergencyReply = true
        defer { isSavingEmergencyReply = false }
        do {
            let repo = SettingsRepository(api: graph.api, sessionStore: graph.sessionStore)
            emergencyReplyOff = try await repo.updateCompany(
                companyId, patch: .object(["emergency_reply_enabled": .bool(on)])
            )
            Haptics.confirm()
            AppRouter.shared.say(AppStrings.translate(
                appLocale, on ? "inbox.emergencyReplyIsOn" : "inbox.emergencyReplyStaysOff"
            ))
        } catch {
            AppRouter.shared.say(error.userMessage)
        }
    }

    private func reloadSatisfaction() async {
        if let fresh = try? await graph.forYouApi.satisfaction(
            companyId: companyId,
            days: responseDays
        ) {
            satisfaction = fresh
        }
    }

    private func reloadPipeline() async {
        if let fresh = try? await graph.forYouApi.pipeline(companyId: companyId) {
            pipeline = fresh
        }
        if let fresh = try? await graph.forYouApi.leadSources(companyId: companyId) {
            leadSources = fresh
        }
    }

    private func reloadMoney() async {
        let canText = MemberRole.has(membership?.role, Capability.conversationsSend)
        if paymentChanger?.companyId != companyId || paymentChanger?.canText != canText {
            paymentChanger = PaymentChanger(
                payments: PaymentsApi(api: graph.api), companyId: companyId, canText: canText,
                onChanged: {
                    await reloadMoneyOwed()
                    await reload()
                }
            )
            quoteChaser = QuoteChaser(
                quotes: QuotesApi(api: graph.api), companyId: companyId, canText: canText,
                onChanged: {
                    await reloadQuotes()
                    await reloadPipeline()
                    await reload()
                }
            )
        }
        await reloadMoneyOwed()
        await reloadQuotes()
    }

    private func reloadMoneyOwed() async {
        if let fresh = try? await PaymentsApi(api: graph.api).owed(companyId: companyId) {
            moneyOwed = fresh
        }
    }

    private func reloadQuotes() async {
        if let page = try? await QuotesApi(api: graph.api).outstanding(companyId: companyId) {
            quotes = page.data
        }
    }

    private func reloadRecentCalls() async {
        if let page = try? await CallsService(api: graph.api).calls(companyId: companyId, limit: recentCallsLoaded) {
            recentCalls = page.data
        }
        if let blocked = try? await MessagingRepository(api: graph.api).blockedSenders(companyId: companyId) {
            blockedPhones = Set(blocked.map(\.phone_e164))
        }
    }
}
