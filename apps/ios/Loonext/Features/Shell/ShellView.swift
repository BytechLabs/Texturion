import Combine
import SwiftUI

/// Destinations the shell can show. The pill nav exposes four slots
/// (For you · Inbox · Calls · Tasks); `contacts` is a nav-less destination
/// reached from the account sheet / router (Android MainShell parity).
enum ShellTab: Hashable {
    case forYou
    case conversations
    case tasks
    case lou
    case contacts
}

enum ConversationsSection: Hashable {
    case messages
    case calls
    case scheduled
}

/// Where in Inbox somebody is. The words are never cut: the row scrolls when they don't fit.
struct ConversationsSections: View {
    @Binding var selection: ConversationsSection

    @Environment(\.appLocale) private var appLocale

    var body: some View {
        ViewThatFits(in: .horizontal) {
            row
            ScrollView(.horizontal, showsIndicators: false) { row }
        }
    }

    private var row: some View {
        SegmentedControl(
            options: [
                SegmentedOption(.messages, title: AppStrings.translate(appLocale, "shell.navInboxTab")),
                SegmentedOption(.calls, title: AppStrings.translate(appLocale, "shell.navCalls")),
                SegmentedOption(.scheduled, title: AppStrings.translate(appLocale, "inbox.scheduledTitle")),
            ],
            selection: $selection,
            size: .compact,
            fill: false,
            label: AppStrings.translate(appLocale, "shell.navInbox")
        )
    }
}

/// A full-screen surface pushed ABOVE the tab shell (#186). The pill nav lives
/// only on the four tab roots; ANYTHING pushed (thread, task, contact) renders
/// through the root `NavigationStack` as one of these routes, so a pushed
/// surface with a visible pill is not constructible — the pushed route covers
/// the whole tab shell (pill included). The iOS twin of Android's `routeStack`.
enum ShellRoute: Hashable {
    /// A thread; `highlightMessageId` is the search-result jump target (scroll
    /// to + flash that message), and `askFor` the work whose money the payment form opens for.
    case thread(
        conversationId: String, highlightMessageId: String?, findQuery: String? = nil, askFor: PaymentPrefill? = nil
    )
    case task(taskId: String)
    /// `place` is what on their page the link was about.
    case contact(contactId: String, place: ContactPlace? = nil)
    /// #734: one call's own page, by carrier session id.
    case call(sessionId: String)
    /// Registering the business with US carriers.
    case registration
}

/// Live nav counts. The numeric counts feed screen headers and the app-icon
/// badge — no numeral badges in the nav (docs/MOBILE-DESIGN.md). The avatar's
/// coral dot is NOT here (#201): it reads the shared `CompanyReadState` the
/// notifications screen maintains, never a parallel count that a mark-read in
/// the feed can't reach.
struct ShellCounts: Equatable, Sendable {
    /// How long the list at the top of For you is.
    var forYou = 0
    var unreadConversations = 0
    var openTasks = 0

    mutating func apply(forYou: Int?, unread: Int?, openTasks: Int?) {
        self.forYou = forYou ?? self.forYou
        self.unreadConversations = unread ?? self.unreadConversations
        self.openTasks = openTasks ?? self.openTasks
    }
}

/// Surfaces the shell presents over the tabs — the Android ReadyShell
/// Overlay twin, hosted in one swappable sheet (account entries swap the
/// presented item in place instead of dismiss-then-present). These are modal
/// sheets (they cover the pill natively), distinct from the pushed
/// `ShellRoute` surfaces.
private enum ShellSheet: Identifiable {
    case account
    case notifications
    case settings
    case trash
    case compose(prefillContactId: String?, prefillPhone: String?)
    case share(SharedAttachments)

    var id: String {
        switch self {
        case .account: "account"
        case .notifications: "notifications"
        case .settings: "settings"
        case .trash: "trash"
        case .compose(let contactId, let phone):
            "compose:\(contactId ?? "")|\(phone ?? "")"
        case .share(let attachments): attachments.id.absoluteString
        }
    }
}

/// #186: the tab shell is the ROOT of a single `NavigationStack`. Thread /
/// task / contact opens push a `ShellRoute` onto that stack — the pushed
/// surface covers the whole shell (pill included), so the pill exists ONLY on
/// the tab roots and is structurally absent on every pushed page. The shell
/// also mounts the app-wide layers (call chip, inbound toast), consumes
/// `AppRouter` commands, and wires the session-scoped device plumbing (push
/// registration, deep-link router, call-wake hook) — the Android
/// MainActivity ReadyShell's twin.
@MainActor
struct ShellView: View {
    let graph: AppGraph
    let companyId: String
    let root: RootViewModel

    @ObservedObject private var router = AppRouter.shared
    @State private var hydratedMe: Me
    @State private var tab: ShellTab = .forYou
    @State private var conversationsSection: ConversationsSection = .messages
    @State private var rememberedLineId: String?
    private let linePreferenceKey: String
    @State private var path: [ShellRoute] = []
    @State private var activeSheet: ShellSheet?
    @State private var shareForThread: (conversationID: String, attachments: SharedAttachments)?
    /// The section the settings sheet opens at, set by a router command.
    @State private var pendingSettingsSection: SettingsSection?
    @State private var pendingSettingsAnchor: String?
    @State private var counts = ShellCounts()
    @State private var countsKey = 0
    /// #286: has this member been through the joining orientation. Nil until
    /// the read lands, which is what keeps four screens from flashing at
    /// somebody who has been here for months.
    @State private var oriented: Bool?
    /// #521: what the person who added them said, or nil for the ordinary case
    /// where nobody said anything.
    @State private var joiningNote: JoiningNote?
    @State private var notificationAsk = NotificationAsk()
    @State private var primerDismissed = false
    @State private var notificationsSettled = false
    @State private var contactNoticeId: Int64 = 0

    /// #180: the shell is where the window's horizontal size class is known.
    /// Regular width (iPad, or an iPad-style split) caps the floating pill so it
    /// reads as a centered control instead of stretching the full width; the
    /// tab roots and the sheets they present read their own vertical size class
    /// (AccountSheet, InCallView) for compact-height rhythm.
    @Environment(\.horizontalSizeClass) private var hSizeClass
    @Environment(\.appLocale) private var appLocale
    @Environment(\.scenePhase) private var scenePhase

    /// The pill's max width — capped and centered on a regular-width window,
    /// full-bleed (minus its inset) on a compact phone.
    private var pillMaxWidth: CGFloat { hSizeClass == .regular ? 460 : .infinity }

    /// The shared unread state (#201) — the SAME instance the notifications
    /// screen and the account sheet read, so the avatar dot clears the frame a
    /// mark-read lands, and an in-flight server count can't resurrect it.
    private let notifReadState: CompanyReadState

    /// `justPaid`: setup ended a moment ago, so what US carriers still need comes first.
    init(graph: AppGraph, me: Me, companyId: String, root: RootViewModel, justPaid: Bool) {
        self.graph = graph
        self.companyId = companyId
        let lineKey = "phone-line/\(me.user_id)/\(companyId)"
        self.linePreferenceKey = lineKey
        _rememberedLineId = State(initialValue: UserDefaults.standard.string(forKey: lineKey))
        self.root = root
        self.notifReadState = NotificationsReadState.shared.forCompany(companyId)
        _hydratedMe = State(initialValue: me)
        let owesRegistration = me.company?.registration.completion_step != nil
        _path = State(initialValue: justPaid && owesRegistration ? [.registration] : [])
    }

    var body: some View {
        // #315: every one of the four tabs is a conversation surface, so a role
        // without `conversations.read` — the bookkeeper preset, which holds
        // billing and nothing else — would find a pager where each page answers
        // 403. They get the one screen they can work instead, as the ROOT
        // rather than a sheet: a sheet can be swiped away, and there is nothing
        // underneath it for them.
        //
        // Replacing the whole NavigationStack, not its content: SettingsHome
        // brings its own, and nesting two would break its back button. The
        // router's push commands below are still consumed — they simply have
        // nothing to push onto, which is correct, because every route they name
        // is a conversation surface.
        Group {
            if hasInbox {
                NavigationStack(path: $path) {
                    tabShell
                        .safeAreaInset(edge: .top, spacing: 0) {
                            VStack(spacing: 0) {
                                twoFactorDeadlineBanner
                                registrationSetupBanner
                                numberNeedsYouBanner
                            }
                        }
                        .navigationBarBackButtonHidden(true)
                        .toolbar(.hidden, for: .navigationBar)
                        .navigationDestination(for: ShellRoute.self) { route in
                            routeView(route)
                        }
                }
            } else {
                billingOnlyRoot
                    .safeAreaInset(edge: .top, spacing: 0) { twoFactorDeadlineBanner }
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            if ConnectionWatch.shared.offline || root.usingCachedWorkspace {
                ConnectionNotice(message: AppStrings.translate(appLocale, connectionNotice))
            }
        }
        .tint(BrandColor.olive)
        // Clear of the tab bar and its main button, or of a composer.
        .appNotices(bottom: path.isEmpty ? 74 + MainAction.size + MainAction.bottom * 2 : 90)
        .onChange(of: AskToText.shared.answers) { countsKey &+= 1 }
        .sheet(item: $activeSheet, onDismiss: refreshTwoFactorDeadline) { sheet in
            sheetContent(sheet)
        }
        .onChange(of: scenePhase, initial: true) { _, phase in
            guard phase == .active, activeSheet == nil, shareForThread == nil,
                  MemberRole.has(role, Capability.conversationsSend),
                  let attachments = SharedAttachments.next()
            else { return }
            activeSheet = .share(attachments)
        }
        // AppRouter commands: an open pushes the matching route ABOVE the tab
        // shell (the pill is covered — structurally absent on pushed pages).
        // Each command is consumed then cleared (deferred — never republish
        // inside the publish). A live account/notifications sheet is dismissed
        // so the pushed surface is revealed beneath it.
        .onReceive(router.$openConversationId) { id in
            guard let id else { return }
            let highlight = router.pendingHighlightMessageId
            let findQuery = router.pendingFindQuery
            router.pendingFindQuery = nil
            let askFor = router.pendingAskFor
            router.pendingAskFor = nil
            activeSheet = nil
            path.append(.thread(
                conversationId: id, highlightMessageId: highlight, findQuery: findQuery, askFor: askFor
            ))
            Task { @MainActor in
                router.openConversationId = nil
                router.pendingHighlightMessageId = nil
            }
        }
        .onReceive(router.$openTaskId) { id in
            guard let id else { return }
            activeSheet = nil
            path.append(.task(taskId: id))
            Task { @MainActor in router.openTaskId = nil }
        }
        .onReceive(router.$openContactId) { id in
            guard let id else { return }
            activeSheet = nil
            path.append(.contact(contactId: id, place: router.openContactPlace))
            Task { @MainActor in
                router.openContactId = nil
                router.openContactPlace = nil
            }
        }
        .onReceive(router.$openCallSessionId) { id in
            guard let id else { return }
            activeSheet = nil
            path.append(.call(sessionId: id))
            Task { @MainActor in router.openCallSessionId = nil }
        }
        .onReceive(router.$openSettingsSection) { section in
            guard let section else { return }
            pendingSettingsSection = section
            pendingSettingsAnchor = router.openSettingsAnchor
            activeSheet = .settings
            router.openSettingsSection = nil
            router.openSettingsAnchor = nil
        }
        .onReceive(router.$openSettings) { open in
            guard open else { return }
            router.openSettings = false
            pendingSettingsSection = nil
            activeSheet = .settings
        }
        .onReceive(router.$openCalls) { open in
            guard open else { return }
            router.openCalls = false
            activeSheet = nil
            path.removeAll()
            conversationsSection = .calls
            tab = .conversations
        }
        .onReceive(router.$openForYou) { open in
            guard open else { return }
            router.openForYou = false
            activeSheet = nil
            path.removeAll()
            tab = .forYou
        }
        // #459: the dialer's Text action. Opens compose seeded with the number
        // rather than pushing a thread, because a number we have never texted
        // has no thread to push.
        .onReceive(router.$composeTo) { number in
            guard let number else { return }
            router.composeTo = nil
            activeSheet = .compose(prefillContactId: nil, prefillPhone: number)
        }
        // #735: the native Trash, from the account sheet, a thread and a delete toast.
        .onReceive(router.$openTrash) { open in
            guard open else { return }
            router.openTrash = false
            activeSheet = .trash
        }
        .onReceive(router.$openContacts) { open in
            guard open else { return }
            router.openContacts = false
            activeSheet = nil
            path.removeAll()
            tab = .contacts
        }
        // #508: the response-time card's unanswered row. The SHELL switches the
        // tab; the inbox applies `router.inboxDestination` itself, so neither
        // one clears the other's half.
        .onReceive(router.$openInbox) { open in
            guard open else { return }
            router.openInbox = false
            activeSheet = nil
            path.removeAll()
            conversationsSection = .messages
            tab = .conversations
        }
        .onReceive(router.$openTasksFor) { who in
            guard who != nil else { return }
            activeSheet = nil
            path.removeAll()
            tab = .tasks
        }
        .onReceive(router.$openPlanner) { opening in
            guard opening != nil else { return }
            activeSheet = nil
            path.removeAll()
            tab = .tasks
        }
        // The viewed thread (#165) is always the TOP route when it is a thread —
        // the Android `routeStack.lastOrNull() as Thread` twin. Global surfaces
        // (inbound toast, foreground push banners) stay quiet for it.
        .onChange(of: path) { _, next in
            if case .thread(let id, _, _, _)? = next.last {
                router.viewedConversationId = id
                PushCoordinator.clearConversationNotifications(id)
            } else {
                router.viewedConversationId = nil
            }
        }
        .task(id: countsKey) {
            if countsKey > 0 { try? await Task.sleep(for: .milliseconds(750)) }
            guard !Task.isCancelled else { return }
            await reloadCounts()
        }
        .task(id: companyId) {
            for await event in await graph.realtime.events() {
                if event.event == "call.updated",
                   event.payload["state"]?.stringValue?.hasPrefix("ended_") == true,
                   let sessionId = event.payload["call_session_id"]?.stringValue {
                    CallsManager.peek()?.onCallSessionEnded(sessionId, companyId: companyId)
                }
                let myRead = event.event.hasPrefix("read.") &&
                    event.payload["user_id"]?.stringValue == hydratedMe.user_id
                if myRead || ["message.", "conversation.", "task.", "call.", "registration.", "port."].contains(where: {
                    event.event.hasPrefix($0)
                }) {
                    countsKey &+= 1
                }
                // D352: a customer kept for no signal is read again, and goes when they were deleted.
                if event.event == "contact.changed" {
                    let id = event.payload["contact_id"]?.stringValue
                    Task {
                        if await graph.api.renewKeptContact(companyId: companyId, contactId: id) { await graph.myDay.keepAgain() }
                    }
                }
                if myRead, event.event == "read.conversation",
                   event.payload["is_read"]?.boolValue == true,
                   let id = event.payload["conversation_id"]?.stringValue {
                    PushCoordinator.clearConversationNotifications(id)
                }
            }
        }
        // #215: reload the nav counts + avatar dot on a socket re-JOIN and on
        // foreground return, so a badge derived from a missed frame corrects.
        .task(id: companyId) {
            for await _ in await graph.realtime.reconnected() {
                countsKey &+= 1
            }
        }
        .resyncOnForeground { countsKey &+= 1 }
        .task(id: companyId) {
            if AskToText.shared.question?.companyId != companyId { AskToText.shared.close() }
        }
        .task(id: companyId) { await wireSessionDevice() }
        .task(id: companyId) { await warmDefaultReads() }
        // #289: one process-wide path observation, started once. NWPathMonitor
        // is a system resource with a real cost to start and stop, and the
        // answer is the same for every screen.
        .task { ConnectionWatch.shared.start() }
        // #286: asked only of roles the joining flow could ever be for, so
        // nobody else pays a round trip on app start. A failure leaves it nil,
        // i.e. shows nothing.
        .task(id: companyId) {
            // #521: a joining note belongs to ONE membership, and this view's
            // state survives a workspace switch. Cleared FIRST, ahead of the
            // guard, because every path out of this block that does not reach
            // the read below would otherwise leave the previous workspace's
            // private sentence sitting on this workspace's screen.
            joiningNote = nil
            guard shouldShowOrientation(role, false) else { return }
            // Both reads start together. Awaited one after the other they cost
            // the SUM of two round trips before the sheet may open, which every
            // member about to be oriented pays, including the majority whose
            // answer is "nobody wrote one"; started together they cost the
            // slower of the two. `ApiClient` sets no timeout, so the serial
            // form could hold the sheet off screen for twice URLSession's
            // default minute.
            //
            // The note read is therefore speculative: it is issued before we
            // know whether the sheet will open at all, which costs one extra
            // row read on the launches where it does not. That buys the sheet
            // opening whole, which is the alternative to it resizing under a
            // thumb when a late note arrives and changes its detents.
            //
            // Hoisted into locals because the graph is main-actor state: the
            // API values are Sendable, the object holding them is not, and a
            // child task cannot reach through it.
            let meApi = graph.meApi
            let company = companyId
            async let firsts = meApi.firsts(companyId: company)
            async let note = meApi.joiningNote(companyId: company)
            let answer = (try? await firsts)?.oriented
            // #521: assigned BEFORE `oriented` opens the sheet, so it arrives
            // with the note on it. A failure leaves it nil, i.e. no note.
            joiningNote = try? await note
            oriented = answer
        }
        // #286: what a new tech gets on their first sign-in. Presented from the
        // shell because it belongs to the SESSION rather than to whichever tab
        // happens to be selected.
        .sheet(
            isPresented: Binding(
                get: { shouldShowOrientation(role, oriented) },
                // A swipe down IS the skip. #286 promises a skippable flow,
                // and a gesture that closes the sheet without recording the
                // skip would re-present it on the next sign-in — which is the
                // definition of a skip that did not work.
                set: { if !$0 { finishOrientation() } }
            )
        ) {
            MemberOrientationSheet(
                workspace: membership?.name ?? "",
                joining: joiningNote,
                ask: notificationAsk,
                onFinished: finishOrientation
            )
        }
        // #286: and for everybody the orientation is not for — the owner who
        // just finished setup, anybody already here when it shipped. One
        // screen saying what we will buzz about, then the real prompt.
        // Not after the orientation either: that carries the same ask.
        .sheet(
            isPresented: Binding(
                get: {
                    notificationAsk.askable
                        && !primerDismissed
                        && path.isEmpty
                        && !shouldShowOrientation(role, oriented)
                },
                // Closing without answering is NOT a refusal, so nothing is
                // recorded and the sheet is simply gone for this launch. The
                // next one asks again — unlike the system prompt, this is ours
                // to repeat, and repeating it is cheaper than losing the
                // permission for good.
                set: { if !$0 { primerDismissed = true } }
            )
        ) {
            NotificationPrimerSheet(ask: notificationAsk) { primerDismissed = true }
        }
        .task(id: companyId) {
            await notificationAsk.refresh()
            notificationsSettled = true
        }
        .task(id: microphoneAskDue) {
            guard microphoneAskDue else { return }
            _ = await CallsManager.get(graph: graph).requestMicPermission()
        }
        .environment(\.workspaceZone, workspaceZone)
    }

    /// A call answered from the lock screen can't stop to ask for the
    /// microphone, and the caller then hears nothing. So iOS asks once, as soon
    /// as this phone can ring and nothing else is being asked.
    private var microphoneAskDue: Bool {
        notificationsSettled && scenePhase == .active
            && (!notificationAsk.askable || primerDismissed)
            && (oriented == true || !shouldShowOrientation(role, false))
            && activeSheet == nil && path.isEmpty
            && canBeRung(role: role, me: hydratedMe, companyId: companyId)
            && CallsManager.get(graph: graph).canAskForMicrophone
    }

    private var workspaceZone: TimeZone {
        workspaceCalendar(timeZoneId: hydratedMe.company?.timezone).timeZone
    }

    /// #286: finished, or skipped — the same call either way, because a skip
    /// that comes back tomorrow is not a skip.
    ///
    /// Marked locally first so closing the sheet cannot re-present it on the
    /// next body evaluation while the write is still in flight; a failed write
    /// costs somebody a repeat on their next sign-in rather than the app.
    private func finishOrientation() {
        oriented = true
        primerDismissed = true
        Task { try? await graph.meApi.markOriented(companyId: companyId) }
    }

    /// This viewer's role in the company the shell was hydrated for.
    private var role: String? { membership?.role }

    private var membership: Membership? {
        hydratedMe.memberships.first { $0.company_id == companyId }
    }

    // MARK: - Roles with no inbox (#315)

    /// Whether this viewer can open a conversation surface at all, read off the
    /// membership the shell was hydrated with. Fails closed: an unknown role,
    /// or a hydration that no longer contains this company, reads as NO.
    private var hasInbox: Bool {
        MemberRole.canReadConversations(role)
    }

    /// The whole app for a bookkeeper: billing, and the settings sections their
    /// role can actually open (SettingsHome does that filtering itself, from
    /// the same shared table the sidebar uses on web). No pill, no FAB, no
    /// call chip — none of them lead anywhere they may go.
    private var billingOnlyRoot: some View {
        SettingsHome(
            graph: graph,
            companyId: companyId,
            me: hydratedMe,
            onSignOut: { root.signOut() },
            initialSection: .billing,
            onSwitchWorkspace: { root.switchWorkspace($0) },
            reloadMe: { await reloadMe() }
        )
    }

    @ViewBuilder
    private var registrationSetupBanner: some View {
        if let step = hydratedMe.company?.registration.completion_step,
           step == "business" || step == "texting" {
            VStack(alignment: .leading, spacing: 4) {
                Text(AppStrings.translate(appLocale, step == "business"
                    ? "shell.regBusinessDetailsNeeded"
                    : "shell.regTextingDetailsNeeded"))
                    .font(.golos(13))
                if MemberRole.has(role, Capability.numbersManage) {
                    Button(AppStrings.translate(appLocale, "shell.regFinishRegistration")) {
                        path.append(.registration)
                    }
                    .buttonStyle(.secondary)
                    .controlSize(.small)
                    .frame(minHeight: 32)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(BrandColor.canvas)
        }
    }

    @ViewBuilder
    private var numberNeedsYouBanner: some View {
        if let need = whatNeedsYou(hydratedMe.company, role: role) {
            NumberNeedsYouBanner(need: need) {
                if need.kind == paymentFailed {
                    pendingSettingsSection = .billing
                    pendingSettingsAnchor = nil
                    activeSheet = .settings
                } else if need.kind.hasPrefix("registration_") {
                    path.append(.registration)
                } else {
                    pendingSettingsSection = .numbers
                    pendingSettingsAnchor = needsYouAnchor
                    activeSheet = .settings
                }
            }
        }
    }

    private var connectionNotice: String {
        guard ConnectionWatch.shared.offline else { return "shell.serverUnreachable" }
        return graph.outbox.isHoldingWork ? "shell.offlineKept" : "shell.offline"
    }

    @ViewBuilder
    private var twoFactorDeadlineBanner: some View {
        if let company = hydratedMe.company, let setup = company.mfa_setup,
           let graceUntil = setup.grace_until, !setup.enrolled {
            let deadline = TimestampFormat.exact(
                graceUntil, locale: appLocale, timeZone: TimeZone(identifier: company.timezone) ?? .current
            )
            VStack(alignment: .leading, spacing: 4) {
                Text(AppStrings.translate(appLocale, "shell.mfaSetupDeadline", ["when": deadline]))
                    .font(.golos(13))
                Button(AppStrings.translate(appLocale, "shell.mfaSetupAction")) {
                    pendingSettingsSection = .account
                    pendingSettingsAnchor = nil
                    activeSheet = .settings
                }
                .buttonStyle(.secondary)
                .controlSize(.small)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(BrandColor.canvas)
        }
    }

    private func refreshTwoFactorDeadline() {
        guard hydratedMe.company?.mfa_setup?.enrolled == false else { return }
        Task { await reloadMe() }
    }

    private func reloadMe() async {
        guard let me = try? await graph.meApi.me(companyId: companyId) else { return }
        hydratedMe = me
    }

    // MARK: - The tab shell (root of the navigation stack)

    /// The four tab roots + the floating pill and the app-wide overlays. This
    /// is the NavigationStack root; a pushed `ShellRoute` renders over ALL of
    /// it (pill, FAB, call chip, toast included) — the Android `Box` where the
    /// route host draws above the shell.
    private var tabShell: some View {
        // The system tab bar never draws, so the tabs carry no title. The names people see and hear
        // are the pill's.
        TabView(selection: $tab) {
            ForYouTab(
                graph: graph,
                companyId: companyId,
                me: hydratedMe,
                readState: notifReadState,
                onOpenNotifications: { activeSheet = .notifications },
                onSwitchWorkspace: { root.switchWorkspace($0) }
            )
            .safeAreaInset(edge: .bottom, spacing: 0) { navClearance }
            .toolbar(.hidden, for: .tabBar)
            .tag(ShellTab.forYou)
            conversations
                .safeAreaInset(edge: .bottom, spacing: 0) { navClearance }
                .toolbar(.hidden, for: .tabBar)
                .tag(ShellTab.conversations)
            TasksTab(graph: graph, companyId: companyId, me: hydratedMe)
                .safeAreaInset(edge: .bottom, spacing: 0) { navClearance }
                .toolbar(.hidden, for: .tabBar)
                .tag(ShellTab.tasks)
            LouTab(graph: graph, companyId: companyId, me: hydratedMe)
                .safeAreaInset(edge: .bottom, spacing: 0) { navClearance }
                .toolbar(.hidden, for: .tabBar)
                .tag(ShellTab.lou)
            ContactsTab(graph: graph, companyId: companyId, me: hydratedMe, onContactDeleted: showContactDeletion)
                .safeAreaInset(edge: .bottom, spacing: 0) { navClearance }
                .toolbar(.hidden, for: .tabBar)
                .tag(ShellTab.contacts)
        }
        .tint(BrandColor.olive)
        .overlay { bottomFade }
        .overlay(alignment: .bottom) { pillNav.ignoresSafeArea(.keyboard, edges: .bottom) }
        .overlay(alignment: .bottomTrailing) {
            // #732: Inbox, Calls, Tasks and Contacts each carry their own main
            // action (the shared button, in this corner) — the shell's compose
            // entry is For you's alone, so two ink circles never stack.
            if tab == .forYou {
                composeButton.ignoresSafeArea(.keyboard, edges: .bottom)
            }
        }
        .overlay(alignment: .bottom) { globalLayers }
    }

    private var conversations: some View {
        let lines = accessiblePhoneLines(hydratedMe.company?.numbers ?? [])
        let selected = lines.first { $0.id == rememberedLineId } ?? lines.first
        return VStack(spacing: 4) {
            VStack(alignment: .leading, spacing: 4) {
                if lines.count > 1 {
                    PhoneLineMenu(lines: lines, selected: selected, onSelect: selectPhoneLine)
                }
                ConversationsSections(selection: $conversationsSection)
            }
            .padding(.horizontal, 18)

            switch conversationsSection {
            case .messages, .scheduled:
                InboxTab(
                    graph: graph, companyId: companyId, me: hydratedMe,
                    phoneLineId: selected?.id, onlyLine: lines.count == 1 ? lines.first : nil,
                    showsScheduled: conversationsSection == .scheduled
                )
            case .calls:
                CallsView(
                    graph: graph, companyId: companyId, me: hydratedMe, phoneLineId: selected?.id,
                    reloadMe: { await reloadMe() },
                    openConversation: { AppRouter.shared.openConversationId = $0 }
                )
            }
        }
    }

    private func openInbox(_ filter: InboxDestination.Filter) {
        // For You counts its own from 1, and the inbox only asks whether it is another one.
        AppRouter.shared.inboxDestination = InboxDestination(filter: filter, token: -AppRouter.shared.linksOpened)
        AppRouter.shared.openInbox = true
    }

    private func selectPhoneLine(_ id: String?) {
        rememberedLineId = id
        UserDefaults.standard.set(id, forKey: linePreferenceKey)
    }

    // MARK: - Pushed routes (above the shell — no pill)

    @ViewBuilder
    private func routeView(_ route: ShellRoute) -> some View {
        switch route {
        case .thread(let conversationId, let highlightMessageId, let findQuery, let askFor):
            ThreadView(
                graph: graph,
                companyId: companyId,
                me: hydratedMe,
                conversationId: conversationId,
                highlightMessageId: highlightMessageId,
                findQuery: findQuery,
                incomingShare: shareForThread.flatMap { $0.conversationID == conversationId ? $0.attachments : nil },
                onShareConsumed: { shareForThread = nil },
                askFor: askFor,
                onBack: { popRoute() }
            )
        case .task(let taskId):
            TaskDetailView(
                graph: graph,
                companyId: companyId,
                me: hydratedMe,
                taskId: taskId,
                // #217: "View in conversation" opens the source thread anchored
                // to the promoted message — set the highlight before the open so
                // the shell scrolls to + flashes it (the search-hit idiom).
                onOpenConversation: { conversationId, messageId in
                    AppRouter.shared.pendingHighlightMessageId = messageId
                    AppRouter.shared.openConversationId = conversationId
                }
            )
        case .contact(let contactId, let place):
            ContactDetailView(
                graph: graph,
                companyId: companyId,
                contactId: contactId,
                onOpenConversation: { AppRouter.shared.openConversationId = $0 },
                onComposeNew: {
                    activeSheet = .compose(prefillContactId: $0, prefillPhone: nil)
                },
                onMergedContact: { survivorId in
                    guard path.last == route else { return }
                    path[path.count - 1] = .contact(contactId: survivorId, place: place)
                },
                callerIdName: hydratedMe.display_name,
                // #695: Unmerge is gated like merge, which the server holds to
                // settings.manage (owner and admin).
                canUnmerge: MemberRole.atLeast(role, required: MemberRole.admin),
                canDelete: RecordDeletion.canDelete(role: role),
                canWrite: MemberRole.has(role, Capability.conversationsNote),
                role: role,
                place: place,
                onContactDeleted: showContactDeletion,
                onComposeNumber: { contactId, number in
                    activeSheet = .compose(prefillContactId: contactId, prefillPhone: number)
                }
            )
            // Edits/opt-outs/deletes made in the detail show on return to the
            // contacts list (no realtime for contact mutations on iOS).
            .onDisappear { AppRouter.shared.contactsRevision &+= 1 }
        case .call(let sessionId):
            CallDetailView(
                graph: graph,
                companyId: companyId,
                me: hydratedMe,
                sessionId: sessionId,
                onOpenConversation: { AppRouter.shared.openConversationId = $0 },
                onOpenContact: { AppRouter.shared.openContactId = $0 }
            )
        case .registration:
            RegistrationView(graph: graph, companyId: companyId, me: hydratedMe)
                .onDisappear { countsKey &+= 1 }
        }
    }

    private func showContactDeletion(_ contactId: String) {
        contactNoticeId += 1
        router.notice = Toast.undoable(
            id: contactNoticeId,
            text: AppStrings.translate(appLocale, "trash.contactDeleted"),
            locale: appLocale,
            trashLabel: AppStrings.translate(appLocale, "trash.viewTrash")
        ) {
            Task {
                do {
                    try await RecordDeletionRepository(api: graph.api).restore(
                        companyId: companyId, kind: .contact, id: contactId
                    )
                    router.contactsRevision &+= 1
                } catch {
                    contactNoticeId += 1
                    router.notice = ThreadNotice(id: contactNoticeId, text: error.userMessage)
                }
            }
        }
    }

    /// Pop the top pushed route. The thread's custom header calls this (it
    /// hides the system bar); task/contact use the system back button, which
    /// keeps `path` in sync on its own.
    private func popRoute() {
        if !path.isEmpty { path.removeLast() }
    }

    // MARK: - The floating ink pill nav (the signature element)

    /// Clear spacer that keeps scrollable content reachable above the
    /// floating pill (content still draws edge-to-edge underneath it).
    private var navClearance: some View {
        Color.clear
            .frame(height: 88)
            .allowsHitTesting(false)
    }

    /// Canvas gradient that fades content out behind the pill
    /// (spec: 130pt tall, opaque from 72%). It starts where a tab's `selectionBar` ends,
    /// which on a phone with a home button is lower down.
    private var bottomFade: some View {
        GeometryReader { proxy in
            VStack(spacing: 0) {
                Spacer(minLength: 0)
                LinearGradient(
                    stops: [
                        .init(color: BrandColor.canvas.opacity(0), location: 0),
                        .init(color: BrandColor.canvas, location: 0.72),
                    ],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .frame(height: 96 + proxy.safeAreaInsets.bottom)
            }
            .ignoresSafeArea(edges: .bottom)
        }
        .ignoresSafeArea(.keyboard, edges: .bottom)
        .allowsHitTesting(false)
    }

    private var pillNav: some View {
        HStack(spacing: 0) {
            navSlot(
                .forYou,
                icon: "bolt",
                label: AppStrings.translate(appLocale, "shell.navForYou")
            )
            navSlot(
                .conversations,
                icon: "tray",
                label: AppStrings.translate(appLocale, "shell.navInboxTab")
            )
            navSlot(
                .tasks,
                icon: "checklist",
                label: AppStrings.translate(appLocale, "shell.navTasks")
            )
            navSlot(.lou, icon: "circle.dotted", label: AppStrings.translate(appLocale, "shell.navLou"))
            moreButton
        }
        .padding(.horizontal, 8)
        .frame(height: 66)
        // #556: the capsule needs an EDGE in either theme — see `navPill`.
        .background(BrandColor.navPill, in: Capsule())
        .overlay(Capsule().strokeBorder(BrandColor.navPillEdge, lineWidth: 1))
        .shadow(color: BrandColor.inkFixed.opacity(0.28), radius: 20, x: 0, y: 9)
        // Cap + center on regular width (iPad); full-bleed on a phone (#180).
        .frame(maxWidth: pillMaxWidth)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 14)
        .padding(.bottom, 14)
    }

    /// One 46pt nav slot: active = paper circle with ink icon, idle = paper
    /// glyph at 52%.
    private func navSlot(_ value: ShellTab, icon: String, label: String) -> some View {
        Button {
            // Only on an actual MOVE. A tap on the tab you are already on
            // scrolls to top and changes nothing else; buzzing for it would
            // teach the hand that the buzz means nothing.
            if tab != value { Haptics.tap() }
            tab = value
        } label: {
            ZStack {
                if tab == value {
                    Circle().fill(BrandColor.paperFixed)
                }
                Image(systemName: icon)
                    .font(.scaled(IconSize.large, weight: .regular))
                    .foregroundStyle(
                        tab == value
                            ? BrandColor.inkFixed
                            : BrandColor.paperFixed.opacity(0.52)
                    )
                if value == .forYou && counts.forYou > 0 {
                    Circle().fill(BrandColor.coral)
                        .frame(width: 8, height: 8)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
                        .padding(4)
                }
            }
            .frame(width: 46, height: 46)
            .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .frame(maxWidth: .infinity)
        .accessibilityLabel(label)
        .accessibilityAddTraits(tab == value ? .isSelected : [])
    }

    private var moreButton: some View {
        Button {
            Haptics.tap()
            activeSheet = .account
        } label: {
            ZStack(alignment: .topTrailing) {
                if tab == .contacts {
                    Circle().fill(BrandColor.paperFixed)
                }
                Image(systemName: "ellipsis")
                    .font(.scaled(IconSize.large, weight: .regular))
                    .foregroundStyle(tab == .contacts ? BrandColor.inkFixed : BrandColor.paperFixed.opacity(0.52))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                if notifReadState.unreadCount > 0 {
                    Circle().fill(BrandColor.coral).frame(width: 8, height: 8).padding(4)
                }
            }
            .frame(width: 46, height: 46)
            .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .frame(maxWidth: .infinity)
        .accessibilityLabel(AppStrings.translate(appLocale, "shell.navMore"))
        .accessibilityAddTraits(tab == .contacts ? .isSelected : [])
    }

    // MARK: - Overlays above the nav

    /// The persistent call chip + global inbound toast ride ABOVE the pill
    /// nav (Android MainActivity parity). Mounting `CallsOverlay` is what
    /// registers the softphone on app open — the member is ring-eligible even
    /// before ever visiting the calls surface.
    private var globalLayers: some View {
        VStack(spacing: 10) {
            CallsOverlay(
                graph: graph,
                companyId: companyId,
                me: hydratedMe,
                openConversation: { AppRouter.shared.openConversationId = $0 }
            )
            InboundToastHost(
                graph: graph,
                companyId: companyId,
                onView: { AppRouter.shared.openConversationId = $0 }
            )
        }
        .padding(.bottom, 94)
    }

    /// The single app-wide compose entry (#100/G11) — a 54pt ink circle FAB
    /// with the pencil glyph, riding 18pt from the trailing edge above the
    /// pill nav.
    private var composeButton: some View {
        MainActionButton(
            systemImage: "pencil",
            label: AppStrings.translate(appLocale, "shell.newMessage")
        ) {
            activeSheet = .compose(prefillContactId: nil, prefillPhone: nil)
        }
        .padding(.trailing, MainAction.trailing)
        .padding(.bottom, 96)
    }

    @ViewBuilder
    private func sheetContent(_ sheet: ShellSheet) -> some View {
        switch sheet {
        case .account:
            AccountSheet(
                prefs: graph.prefs,
                me: hydratedMe,
                companyId: companyId,
                readState: notifReadState,
                onOpenContacts: {
                    activeSheet = nil
                    tab = .contacts
                },
                onOpenNotifications: { activeSheet = .notifications },
                onOpenSettings: {
                    // Cleared so the hub opens at the index, not wherever a
                    // previous router command sent it.
                    pendingSettingsSection = nil
                    activeSheet = .settings
                },
                onSwitchWorkspace: { root.switchWorkspace($0) },
                onOpenClosedWorkspace: { root.showClosedWorkspaces() },
                onSignOut: { root.signOut() }
            )
        case .notifications:
            NotificationsView(
                graph: graph,
                companyId: companyId,
                meUserId: hydratedMe.user_id,
                onOpenConversation: { conversationId, messageId in
                    AppRouter.shared.pendingHighlightMessageId = messageId
                    AppRouter.shared.openConversationId = conversationId
                },
                onOpenTask: { AppRouter.shared.openTaskId = $0 },
                onOpenWebhooks: {
                    pendingSettingsSection = .webhooks
                    pendingSettingsAnchor = nil
                    activeSheet = .settings
                }
            )
        case .settings:
            SettingsHome(
                graph: graph,
                companyId: companyId,
                me: hydratedMe,
                onSignOut: { root.signOut() },
                initialSection: pendingSettingsSection,
                initialAnchor: pendingSettingsAnchor,
                reloadMe: { await reloadMe() }
            )
            // What was changed there shows on the screens under it.
            .onDisappear { Task { await reloadMe() } }
        case .trash:
            TrashView(
                graph: graph,
                companyId: companyId,
                meUserId: hydratedMe.user_id
            )
        case .compose(let prefillContactId, let prefillPhone):
            NewConversationView(
                graph: graph,
                companyId: companyId,
                me: hydratedMe,
                prefillContactId: prefillContactId,
                prefillPhone: prefillPhone,
                onCreated: { AppRouter.shared.openConversationId = $0 },
                onBack: { activeSheet = nil }
            )
        case .share(let attachments):
            ShareTargetSheet(
                repository: MessagingRepository(api: graph.api),
                companyId: companyId,
                onSelect: { id in
                    shareForThread = (id, attachments)
                    activeSheet = nil
                    if case .thread(let current, _, _, _)? = path.last, current == id { return }
                    path.append(.thread(conversationId: id, highlightMessageId: nil))
                },
                onCancel: {
                    attachments.discard()
                    activeSheet = nil
                }
            )
        }
    }

    /// Session-scoped device wiring — the Android ReadyShell LaunchedEffect
    /// twin: push activation + token registration (a quiet no-op without
    /// Firebase config), the notification/universal-link router, and the
    /// degraded foreground call-wake hook.
    private func wireSessionDevice() async {
        PushCoordinator.shared.activate(api: graph.api)
        PushHooks.router = { route in
            AppRouter.shared.linksOpened += 1
            switch route {
            case .thread(let conversationId, let taskId, let messageId):
                AppRouter.shared.pendingHighlightMessageId = messageId
                AppRouter.shared.openConversationId = conversationId
                if let taskId { AppRouter.shared.openTaskId = taskId }
            case .task(let taskId):
                AppRouter.shared.openTaskId = taskId
            case .tasks:
                activeSheet = nil
                path.removeAll()
                tab = .tasks
            case .myTasks:
                AppRouter.shared.openTasksFor = .me
            case .planner(let day):
                // It covers the screen, and can't come up while a sheet is still going down.
                let waits = activeSheet != nil
                activeSheet = nil
                Task { @MainActor in
                    if waits { try? await Task.sleep(for: .milliseconds(600)) }
                    AppRouter.shared.openPlanner = PlannerOpening(day: day)
                }
            case .calls(let sessionId, let transferId):
                AppRouter.shared.openCalls = true
                if let sessionId {
                    // Push-to-wake part 2 (#135): the softphone ensures its
                    // registration, then POSTs ring-me exactly once
                    // (conflict/not_found swallowed by contract; best-effort
                    // like the Android twin).
                    let manager = CallsManager.get(graph: graph)
                    Task { try? await manager.onIncomingCallPush(sessionId: sessionId, transferId: transferId) }
                }
            case .callback(let number, let workspace, let member):
                guard workspace == companyId, member == hydratedMe.user_id else { return }
                AppRouter.shared.openCalls = true
                AppRouter.shared.dialTo = number
            case .settings(let section, let anchor):
                if let section {
                    AppRouter.shared.openSettingsAnchor = anchor
                    AppRouter.shared.openSettingsSection = section
                } else {
                    AppRouter.shared.openSettings = true
                }
            case .inbox:
                openInbox(.open)
            case .myInbox(let line):
                if let line, hydratedMe.company?.numbers.contains(where: { $0.id == line }) == true { selectPhoneLine(line) }
                openInbox(.mine)
            case .forYou:
                AppRouter.shared.openForYou = true
            }
        }
        PushHooks.callWakeHandler = { content in
            guard let sessionId = content.callSessionId else { return }
            let manager = CallsManager.get(graph: graph)
            Task { try? await manager.onIncomingCallPush(sessionId: sessionId, transferId: content.transferId) }
        }
        await PushCoordinator.shared.ensureRegistrar(api: graph.api).register()
    }

    private func warmDefaultReads() async {
        let inbox = graph.inboxApi
        let tasks = graph.tasksApi
        let contacts = graph.contactsApi
        let calls = CallsService(api: graph.api)
        let settings = SettingsRepository(api: graph.api, sessionStore: graph.sessionStore)
        let workspace = companyId
        let locale = appLocale
        let filters = TaskNarrowing().filters(status: TaskStatusFilter.open)
        let openOnly = ConversationFilter(status: ConversationStatus.open)
        async let rows = try? await inbox.conversations(companyId: workspace, filter: openOnly, pinned: "exclude")
        async let pins = try? await inbox.conversations(companyId: workspace, filter: openOnly, pinned: "only", limit: 100)
        async let openTasks = try? await tasks.list(companyId: workspace, filters: filters, limit: taskPageLimit)
        async let contactList = try? await contacts.contacts(companyId: workspace, limit: 50, sort: ContactsApi.defaultSort)
        async let callLog = try? await calls.calls(companyId: workspace)
        async let company = try? await settings.company(workspace)
        async let usage = try? await settings.usage(workspace, locale: locale)
        _ = await (rows, pins, openTasks, contactList, callLog, company, usage)
    }

    /// Hydrate the company view (numbers etc.) + live nav counts. The numeric
    /// counts feed screen headers; the avatar dot reads the shared
    /// `CompanyReadState` (#201), primed here through its guard. Each read is
    /// quiet — a failure leaves the previous value rather than an error state.
    private func reloadCounts() async {
        let me = try? await graph.meApi.me(companyId: companyId)
        let forYou = try? await graph.forYouApi.forYou(companyId: companyId)
        let openTasks = try? await graph.tasksApi.list(
            companyId: companyId, limit: 100
        ).data.count
        let badges = try? await graph.notificationsApi.unreadCount(companyId: companyId)
        guard !Task.isCancelled else { return }
        if let me { hydratedMe = me }
        // The avatar dot reads the shared CompanyReadState, not `counts`: route
        // the server count through the guard so a fetch landing mid-mark can't
        // resurrect a just-cleared dot (#201).
        if let badges { notifReadState.offerServerCount(badges.count) }
        counts.apply(
            forYou: forYou.map { $0.needsYou(TaskClock(in: workspaceZone)).count },
            unread: badges?.unread_conversations,
            openTasks: openTasks
        )
        if let unread = badges?.unread_conversations { PushCoordinator.setAppBadge(unread) }
        // D352: not part of this task, which starts again at every change.
        if hasInbox {
            let today = taskDateKey(Date(), calendar: workspaceCalendar(timeZoneId: hydratedMe.company?.timezone, base: Calendar(identifier: .gregorian)))
            Task { await graph.myDay.keep(companyId: companyId, userId: hydratedMe.user_id, today: today) }
        }
    }
}

func accessiblePhoneLines(_ numbers: [PhoneNumberSummary]) -> [PhoneNumberSummary] {
    numbers.filter { $0.status == NumberStatus.active && $0.number_e164 != nil }
}

/// "Main office, (415) 556-0100", or only the number until somebody names it.
func phoneLineName(_ line: PhoneNumberSummary) -> String {
    let number = formatPhone(line.number_e164)
    guard let label = line.label, !label.isBlank else { return number }
    return "\(label), \(number)"
}

struct PhoneLineMenu: View {
    let lines: [PhoneNumberSummary]
    let selected: PhoneNumberSummary?
    let onSelect: @MainActor (String?) -> Void

    @Environment(\.appLocale) private var appLocale

    private var options: [SelectOption<String?>] {
        lines.map { SelectOption($0.id, title: phoneLineName($0), copyValue: $0.number_e164) }
    }

    var body: some View {
        if !lines.isEmpty {
            SelectField(
                options: options, selected: selected?.id,
                label: AppStrings.translate(appLocale, "shell.phoneLine"), onSelect: onSelect
            )
        }
    }
}

/// Says over a whole screen that there is no connection.
struct ConnectionNotice: View {
    let message: String

    var body: some View {
        Text(message)
            .font(.golos(13))
            .foregroundStyle(BrandColor.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(BrandColor.amberBg)
    }
}
