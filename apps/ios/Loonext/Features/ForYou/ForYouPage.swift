import SwiftUI

/// What the page shows. Whatever hasn't loaded, or never will, is nil or empty and draws nothing.
struct ForYouContent {
    let forYou: ForYou
    /// Times customers were texted for a visit (D277).
    var offers: [VisitOffer] = []
    var spamReview: [SpamReviewItem] = []
    var moneyOwed: MoneyOwed?
    var quotes: [Quote] = []
    var recentCalls: [Call] = []
    var blockedPhones: Set<String> = []
    var responseTime: ResponseTimeReport?
    var satisfaction: SatisfactionReport?
    var pipeline: PipelineReportResponse?
    var leadSources: LeadSourceReport?
    /// The days the first two reports cover, and whether this member picked them.
    var reportDays = 30
    var pickedReportDays = false
}

/// Where its rows go and what they do. No defaults: a way in nobody wired is a dead tap (#503).
struct ForYouActions {
    let openConversation: @MainActor (String) -> Void
    let openTask: @MainActor (String) -> Void
    /// The Tasks tab, showing one person's or nobody's.
    let openTasks: @MainActor (TaskWho) -> Void
    let openCalls: @MainActor () -> Void
    /// The inbox, showing customers nobody has answered.
    let openUnanswered: @MainActor () -> Void
    let openLeadSources: @MainActor () -> Void
    /// Nil for somebody who can only look.
    let completeTask: (@MainActor (ForYouTask) -> Void)?
    let finishReminder: @MainActor (ForYouFollowUp) -> Void
    let answerSpamReview: @MainActor (_ conversationId: String, _ notSpam: Bool) -> Void
    let pickReportDays: @MainActor (Int) -> Void
    let payments: PaymentChanger?
    let quotes: QuoteChaser?
}

/// One of the company's numbers, or every one of them for nil.
struct LineOption: Equatable {
    let id: String?
    let label: String
}

/// The title with what the page can do beside it. Stays put while everything under it loads or fails.
struct ForYouHeader: View {
    let unread: Bool
    let onOpenNotifications: @MainActor () -> Void
    /// Empty with a single number.
    let lines: [LineOption]
    let line: LineOption?
    let onLine: @MainActor (String?) -> Void
    /// There is a page to arrange.
    let canArrange: Bool
    let onArrange: @MainActor () -> Void

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                ScreenTitle(text: text("inbox.forYouTitle"))
                Spacer(minLength: 0)
                bell
                options
            }
            // The page is showing one number's work, and this takes that off again.
            if let line { lineChip(line) }
        }
    }

    private func text(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(appLocale, key, vars)
    }

    private var bell: some View {
        PaperIconButton(
            systemImage: "bell",
            label: text("inbox.forYouNotificationsAria"),
            action: onOpenNotifications
        )
        .overlay(alignment: .topTrailing) {
            if unread { AttentionDot().padding(9) }
        }
        .accessibilityValue(unread ? text("inbox.notifStateUnread") : "")
    }

    @ViewBuilder
    private var options: some View {
        if !lines.isEmpty {
            Menu {
                ForEach(lines, id: \.id) { option in
                    Button { onLine(option.id) } label: {
                        if option.id == line?.id {
                            Label(option.label, systemImage: "checkmark")
                        } else {
                            Text(option.label)
                        }
                    }
                }
                if canArrange {
                    Divider()
                    Button(text("inbox.forYouEditLayout")) { onArrange() }
                }
            } label: {
                PaperIconButton.icon(systemImage: "slider.horizontal.3", foreground: BrandColor.ink)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(text("inbox.forYouPageOptions"))
        } else if canArrange {
            PaperIconButton(systemImage: "slider.horizontal.3", label: text("inbox.forYouEditLayout")) { onArrange() }
        }
    }

    private func lineChip(_ line: LineOption) -> some View {
        Button { onLine(nil) } label: {
            HStack(spacing: 6) {
                Text(line.label).lineLimit(1)
                Image(systemName: "xmark").font(.scaled(IconSize.small, weight: .medium))
            }
        }
        .buttonStyle(.secondary)
        .controlSize(.small)
        .accessibilityLabel(text("inbox.forYouShowAllNumbers", ["number": line.label]))
    }
}

/// Lines that share a card, or one panel that stays open.
private struct PanelCard: Identifiable {
    var panels: [String]
    let isLines: Bool

    var id: String { panels[0] }
}

/// The page everybody lands on (D262): one list of what needs this member today,
/// then a line for each thing worth a look, which opens where it stands. Mirrors
/// `apps/web/src/components/for-you/for-you-view.tsx`.
struct ForYouPage<Banner: View, Referral: View>: View {
    private static var gap: CGFloat { 14 }

    let content: ForYouContent
    let actions: ForYouActions
    let arrangement: PageArrangement
    /// Showing one phone number's work.
    let oneLine: Bool
    let header: ForYouHeader
    /// Visits whose event a calendar changed, for somebody to decide on.
    var decisions: ScheduleDecisions?
    let onRefresh: @MainActor () async -> Void
    /// Above everything while it lasts: an invitation, or the wait for the number.
    @ViewBuilder let banner: Banner
    @ViewBuilder let referral: Referral

    @Environment(\.appLocale) private var appLocale
    @Environment(\.workspaceZone) private var workspaceZone

    var body: some View {
        ScrollViewReader { proxy in
            page { id in proxy.scrollTo(id) }
        }
    }

    private func page(bringIntoView: @escaping @MainActor (String) -> Void) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Self.gap) {
                header
                banner
                panels(TaskClock(in: workspaceZone), bringIntoView: bringIntoView)
                // #288: after the work, so the ask lands as earned.
                referral
            }
            .padding(.horizontal, 18)
            .padding(.top, 8)
            .padding(.bottom, 28)
            .contentMaxWidth()
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .refreshable { await onRefresh() }
        .background(BrandColor.canvas)
    }

    @ViewBuilder
    private func panels(_ clock: TaskClock, bringIntoView: @escaping @MainActor (String) -> Void) -> some View {
        if let decisions, decisions.loadFailed {
            LoadError(message: AppStrings.translate(appLocale, "calendarFeed.attentionLoadFailed"), variant: .inline) {
                Task { await decisions.load() }
            }
        }
        NeedsYouList(
            needs: content.forYou.needsYou(clock),
            picked: content.offers.pickedByConversation,
            notSent: content.forYou.waitingNotSent,
            emptyTitle: oneLine
                ? AppStrings.translate(appLocale, "inbox.forYouLineEmpty")
                : AppStrings.translate(appLocale, "inbox.forYouAllCaughtUp"),
            actions: actions
        )
        ForEach(cards(clock: clock)) { card in
            if card.isLines {
                PanelLines(ids: card.panels, bringIntoView: bringIntoView) { id in panel(id, clock: clock) }
            } else {
                panel(card.id, clock: clock)
            }
        }
    }

    /// The page's own order: lines that follow one another share a card, and one kept open
    /// stands alone. What can't be arranged comes first, whatever this member did with the rest.
    private func cards(clock: TaskClock) -> [PanelCard] {
        var lines: [String] = []
        if decisions?.open.isEmpty == false { lines.append("schedule_decisions") }
        if !content.spamReview.isEmpty { lines.append("spam_review") }
        var cards: [PanelCard] = lines.isEmpty ? [] : [PanelCard(panels: lines, isLines: true)]
        for entry in arrangement.shown where saysSomething(entry.id, clock: clock) {
            let isLine = entry.size == DashboardLayouts.line
            if isLine, let last = cards.last, last.isLines {
                cards[cards.count - 1].panels.append(entry.id)
            } else {
                cards.append(PanelCard(panels: [entry.id], isLines: isLine))
            }
        }
        return cards
    }

    private func laterTasks(_ clock: TaskClock) -> [ForYouTask] {
        content.forYou.my_tasks.filter { !$0.isForToday(clock) }
    }

    private func laterTasksTotal(_ clock: TaskClock) -> Int {
        let notSent = (content.forYou.totals?.my_tasks ?? 0) - content.forYou.my_tasks.count
        return laterTasks(clock).count + max(0, notSent)
    }

    private var unassignedTotal: Int {
        content.forYou.totals?.triage_tasks ?? content.forYou.triage?.tasks.count ?? 0
    }

    /// A panel with nothing in it isn't on the page.
    private func saysSomething(_ id: String, clock: TaskClock) -> Bool {
        switch id {
        case "unassigned": return unassignedTotal > 0
        case "tasks": return laterTasksTotal(clock) > 0
        case "money_owed": return content.moneyOwed.map { !$0.data.isEmpty || !$0.to_bill.isEmpty } == true
        case "outstanding_quotes": return !content.quotes.isEmpty
        case "recent_calls": return !content.recentCalls.isEmpty
        // Once somebody picks a range these two stay, or an empty week would take the choice away with it.
        case "response_time": return content.pickedReportDays || content.responseTime?.hasLeads == true
        case "satisfaction": return content.pickedReportDays || (content.satisfaction?.answered ?? 0) > 0
        case "pipeline": return (content.pipeline?.current.quoted ?? 0) > 0
        case "lead_sources": return content.leadSources?.hasCustomers == true
        default: return false
        }
    }

    @ViewBuilder
    private func panel(_ id: String, clock: TaskClock) -> some View {
        switch id {
        case "schedule_decisions":
            if let decisions { ScheduleDecisionsPanel(decisions: decisions) }
        case "spam_review":
            SpamReviewPanel(
                items: content.spamReview,
                onOpenConversation: actions.openConversation,
                onAnswer: actions.answerSpamReview
            )
        case "unassigned", "tasks": workPanel(id, clock: clock)
        case "money_owed", "outstanding_quotes": moneyPanel(id)
        case "recent_calls":
            RecentCallsPanel(
                calls: content.callsToShow,
                blockedPhones: content.blockedPhones,
                onOpenConversation: actions.openConversation,
                onOpenCalls: actions.openCalls
            )
        default: report(id)
        }
    }

    @ViewBuilder
    private func workPanel(_ id: String, clock: TaskClock) -> some View {
        if id == "unassigned" {
            UnassignedTasksPanel(
                tasks: content.forYou.triage?.tasks ?? [],
                total: unassignedTotal,
                onOpenTask: actions.openTask,
                onSeeAll: { actions.openTasks(.unassigned) }
            )
        } else {
            OtherTasksPanel(
                tasks: laterTasks(clock),
                total: laterTasksTotal(clock),
                onOpenTask: actions.openTask,
                onDone: actions.completeTask,
                onSeeAll: { actions.openTasks(.me) }
            )
        }
    }

    @ViewBuilder
    private func moneyPanel(_ id: String) -> some View {
        if id == "outstanding_quotes" {
            OutstandingQuotesPanel(
                quotes: content.quotes,
                chaser: actions.quotes,
                onOpenConversation: actions.openConversation
            )
        } else if let owed = content.moneyOwed {
            MoneyOwedPanel(owed: owed, changer: actions.payments, onOpenConversation: actions.openConversation)
        }
    }

    @ViewBuilder
    private func report(_ id: String) -> some View {
        switch id {
        case "response_time":
            ResponseTimeCard(
                report: content.responseTime,
                days: content.reportDays,
                onWindow: actions.pickReportDays,
                onOpenConversation: actions.openConversation,
                onOpenUnanswered: actions.openUnanswered
            )
        case "satisfaction":
            SatisfactionCard(
                report: content.satisfaction,
                days: content.reportDays,
                onWindow: actions.pickReportDays,
                onOpenTask: actions.openTask
            )
        case "pipeline":
            if let report = content.pipeline {
                PipelineCard(report: report, onOpenConversation: actions.openConversation)
            }
        case "lead_sources":
            if let report = content.leadSources {
                LeadSourcesCard(report: report, onSetUpSources: actions.openLeadSources)
            }
        default: EmptyView()
        }
    }
}
