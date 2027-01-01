import SwiftUI

/// The root router: one screen per `RootState`.
@MainActor
struct RootView: View {
    let graph: AppGraph
    @State private var model: RootViewModel
    /// #339: owned here rather than in the shell, because the update gate
    /// outranks every routed state including signed-out.
    @State private var updates: UpdateRepository
    /// The workspace that was being paid for.
    @State private var unpaidCompanyId: String?
    @Environment(\.scenePhase) private var scenePhase

    /// #228: the language this app draws itself in, resolved once here and
    /// published to every screen below.
    ///
    /// From the store rather than from `me`: signed out and the two-factor wall
    /// have no `me`. It answers with the member's own setting once `/v1/me` has
    /// landed, and the phone's own language before that.
    private var appLocale: String { UiLocaleStore.shared.resolved }

    private var isChoosingPassword: Bool { graph.authManager.isChoosingPassword }

    init(graph: AppGraph) {
        self.graph = graph
        _model = State(initialValue: RootViewModel(graph: graph))
        _updates = State(initialValue: graph.updates)
    }

    var body: some View {
        Group {
            switch model.state {
            case .needsSetup where isChoosingPassword, .ready where isChoosingPassword:
                NewPasswordView(
                    graph: graph,
                    onDone: graph.authManager.doneChoosingPassword,
                    onSignOut: model.signOut
                )

            case .loading:
                CenteredLoading()

            case .signedOut:
                AuthFlow(authManager: graph.authManager)
                    .onAppear { AskToText.shared.close() }

            // #496/#314: the two-factor wall. The whole screen rather than an
            // overlay on the shell — there is no shell yet, because every
            // company-scoped read behind it is being refused.
            case .needsMfa(let enrolmentRequired):
                MfaGateView(
                    graph: graph,
                    enrolmentRequired: enrolmentRequired,
                    onSatisfied: model.retry,
                    onSignOut: model.signOut
                )

            case .needsSetup(let setup):
                SetupView(
                    repo: SettingsRepository(api: graph.api, sessionStore: graph.sessionStore),
                    setup: setup,
                    onWorkspaceMade: model.openNewWorkspace,
                    onJoin: model.join,
                    onReopen: model.reopen,
                    onRecheck: model.recheck,
                    onSignOut: model.signOut
                )
                .onChange(of: setup.companyId, initial: true) { _, companyId in
                    if let companyId { unpaidCompanyId = companyId }
                }

            case .failed(let message):
                LoadError(message: message, onRetry: model.retry)

            case .ready(let me, let companyId):
                ShellView(
                    graph: graph, me: me, companyId: companyId, root: model,
                    justPaid: unpaidCompanyId == companyId
                )
                .id(companyId) // workspace switch = fresh shell state
            }
        }
        .modifier(ProofPromptHost(graph: graph))
        // #218: the adaptive Paper & Olive canvas sits behind EVERY gate state,
        // so the loading spinner and the error retry (which draw no surface of
        // their own) are legible in both themes instead of falling back to the
        // bare system background. AuthFlow / SetupPage paint their own
        // canvas; the ready shell draws edge-to-edge over this.
        .background(BrandColor.canvas.ignoresSafeArea())
        // #228: the one place the app's language is published. Everything below
        // this line — the auth screens, the gates, the whole shell — reads it
        // out of the environment rather than resolving it again.
        //
        // NOT the whole app: `AppLockGate` and the app-switcher cover are
        // MOUNTED ABOVE this view (a locked app must not build the inbox at
        // all), so they read `UiLocaleStore` directly. Same store, same answer.
        .environment(\.appLocale, appLocale)
        .tint(BrandColor.olive)
        // #339: ambient when an update is merely available; a full stop only
        // below the server-set floor (D71). An overlay on the ROUTER, not on
        // the shell, so the block also covers the signed-out and interstitial
        // states — a build below the floor is below it before anyone signs in.
        .overlay { UpdatePrompt(state: updates.state) }
        .task { model.start() }
        .task { await updates.refresh() }
        .onChange(of: ConnectionWatch.shared.offline) { _, offline in
            if !offline { model.reconnectCachedWorkspace() }
        }
        // #289: the realtime socket follows the app, not the session.
        //
        // Both apps connected on sign-in and disconnected on sign-out, so a
        // phone in a pocket held a WebSocket and sent a heartbeat every 25
        // seconds all day. iOS suspends a backgrounded process within seconds
        // anyway, which sounds like it makes this moot and does the opposite:
        // the socket dies without the app ever saying so, and it resumes into a
        // reconnect it did not schedule. Saying it out loud is what makes the
        // behaviour a decision rather than a side effect.
        //
        // On the ROUTER rather than the shell so it also covers the states that
        // hold a session without a shell — the MFA gate, checkout — where a
        // socket is just as connected and just as unwatched.
        .onChange(of: scenePhase) { _, phase in
            switch phase {
            case .active:
                model.appDidBecomeActive()
                model.reconnectCachedWorkspace()
            case .background: model.appDidEnterBackground()
            // .inactive is a transition — the app switcher, a notification
            // shade, an incoming call banner. Acting on it would drop the
            // socket every time somebody pulled down Control Centre.
            default: break
            }
        }
    }
}
