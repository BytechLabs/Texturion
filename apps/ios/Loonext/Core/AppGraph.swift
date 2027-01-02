import Foundation
import Observation

/// Small app-level preferences (UserDefaults): the active workspace (the web
/// keeps this in a cookie) and the theme choice. `@Observable` so the theme
/// picker and the App scene react live.
@MainActor
@Observable
final class AppPrefs {
    enum Theme {
        static let system = "system"
        static let light = "light"
        static let dark = "dark"
    }

    private enum Keys {
        static let activeCompany = "active_company_id"
        static let theme = "theme" // system | light | dark
        // #289: full-size photos wait for Wi-Fi on this phone.
        static let wifiOnlyOriginals = "wifi_only_originals"
        // #330: the app lock, device-scoped for the same reason as the line
        // above — it is about THIS phone, which is the tech's own and gets
        // handed to whoever is covering the weekend.
        static let appLockEnabled = "app_lock_enabled"
    }

    @ObservationIgnored private let defaults: UserDefaults

    private(set) var activeCompanyId: String?

    var theme: String {
        didSet { defaults.set(theme, forKey: Keys.theme) }
    }

    /**
     #289: wait for Wi-Fi before fetching a FULL-SIZE photo.

     Default off — most people will never open the setting, and putting a tap
     between every tradesperson and every photo would solve a problem most of
     them do not have. Threads and galleries load either way (#240 made them
     cheap). Device-scoped, not workspace-scoped: it is about THIS phone's data
     plan, and the same person on a laptop has a different answer.
     */
    var wifiOnlyOriginals: Bool {
        didSet { defaults.set(wifiOnlyOriginals, forKey: Keys.wifiOnlyOriginals) }
    }

    /**
     #330: ask for Face ID, Touch ID or the passcode before showing the inbox.

     Default OFF, and that is a decision rather than laziness. This product
     promises answering a customer inside the five minutes that decide the job,
     and a lock a sole operator never asked for is friction on the only thing we
     sell. A crew sharing one truck phone and a person working alone have
     opposite correct answers, so the phone asks rather than assuming.
     */
    var appLockEnabled: Bool {
        didSet { defaults.set(appLockEnabled, forKey: Keys.appLockEnabled) }
    }

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        activeCompanyId = defaults.string(forKey: Keys.activeCompany)
        theme = defaults.string(forKey: Keys.theme) ?? Theme.system
        wifiOnlyOriginals = defaults.bool(forKey: Keys.wifiOnlyOriginals)
        appLockEnabled = defaults.bool(forKey: Keys.appLockEnabled)
    }

    func setActiveCompany(_ companyId: String?) {
        activeCompanyId = companyId
        if let companyId {
            defaults.set(companyId, forKey: Keys.activeCompany)
        } else {
            defaults.removeObject(forKey: Keys.activeCompany)
        }
    }
}

/// Sign-in/out orchestration over `SupabaseAuth` + `SessionStore`: the auth
/// screens call this, never the raw pieces.
@MainActor
@Observable
final class AuthManager {
    /// Signed in by a reset code, with the new password still to come.
    private(set) var isChoosingPassword = false

    private let auth: SupabaseAuth
    private let sessionStore: SessionStore
    private let prefs: AppPrefs
    /// For the Apple first-auth display_name backfill (#166).
    private let meApi: MeApi
    /// The last sign-in with Google, which can still end in another browser.
    private var google: GoogleSignInFlow?

    init(auth: SupabaseAuth, sessionStore: SessionStore, prefs: AppPrefs, meApi: MeApi) {
        self.auth = auth
        self.sessionStore = sessionStore
        self.prefs = prefs
        self.meApi = meApi
    }

    func signIn(email: String, password: String, captchaToken: String? = nil) async throws {
        let session = try await auth.signInWithPassword(
            email: email,
            password: password,
            captchaToken: captchaToken
        ).session
        sessionStore.save(session)
    }

    /// Returns true when a session exists now; false = confirmation email sent.
    func signUp(
        email: String,
        password: String,
        displayName: String,
        captchaToken: String? = nil,
        locale: String = MessageLocale.en
    ) async throws -> Bool {
        switch try await auth.signUp(
            email: email,
            password: password,
            displayName: displayName,
            captchaToken: captchaToken,
            locale: locale
        ) {
        case .signedIn(let authSession):
            sessionStore.save(authSession.session)
            return true
        case .confirmationEmailSent:
            return false
        }
    }

    func sendPasswordReset(email: String, captchaToken: String? = nil) async throws {
        try await auth.sendPasswordReset(email: email, captchaToken: captchaToken)
    }

    func resendSignupConfirmation(email: String, captchaToken: String? = nil) async throws {
        try await auth.resendSignupConfirmation(email: email, captchaToken: captchaToken)
    }

    func verifyEmailCode(_ type: EmailCodeType, email: String, code: String) async throws {
        let verified = try await auth.verifyEmailCode(type, email: email, code: code)
        isChoosingPassword = type == .recovery || verified.user.hasPassword == false
        sessionStore.save(verified.session)
    }

    func doneChoosingPassword() {
        isChoosingPassword = false
    }

    /// Native Google via the PKCE browser flow (#166). Returns false when the
    /// user closed the sheet (calm no-op); on success the saved session
    /// routes upstream (Root observes the store).
    func signInWithGoogle() async throws -> Bool {
        let flow = GoogleSignInFlow(auth: auth)
        google = flow
        guard let authSession = try await flow.signIn() else { return false }
        google = nil
        sessionStore.save(authSession.session)
        return true
    }

    /// Google finished in a browser of its own, such as Chrome, and that opened the app.
    /// Returns what is still being done, for a test to wait on.
    @discardableResult
    func cameBack(to url: URL) -> Task<Void, Never>? {
        guard GoogleOAuth.isWayBack(url), let flow = google, sessionStore.current() == nil else { return nil }
        if flow.cameBack(url) { return nil }
        return Task {
            guard let authSession = try? await flow.finish(url), sessionStore.current() == nil else { return }
            google = nil
            sessionStore.save(authSession.session)
        }
    }

    /// Native Sign in with Apple (#166): exchange the identity token, then
    /// backfill an EMPTY profile display_name with the one-shot name Apple
    /// only sends on first authorization. The backfill is best-effort — a
    /// name-write failure never blocks the sign-in.
    func signInWithApple(idToken: String, rawNonce: String, fullName: String?) async throws {
        let authSession: AuthSession
        do {
            authSession = try await auth.signInWithIdToken(
                provider: "apple",
                idToken: idToken,
                nonce: rawNonce
            )
        } catch let error as ApiError where SupabaseAuth.isProviderSetupError(error) {
            // FOUNDER STEP (PRODUCTION.md §8): enable the Apple provider in
            // Supabase with bundle id com.loonext.ios as a client id.
            throw ApiError(
                code: "provider_not_configured",
                message: "Apple sign-in isn't set up for this app yet.",
                httpStatus: error.httpStatus,
                messageKey: "shell.authAppleNotConfigured"
            )
        }
        sessionStore.save(authSession.session)
        if let fullName, !fullName.isBlank,
           let me = try? await meApi.me(), me.display_name.isBlank {
            try? await meApi.updateDisplayName(fullName)
        }
    }

    func signOut() async {
        google = nil
        if let session = sessionStore.current() {
            await auth.signOut(accessToken: session.accessToken)
        }
        // #330: the per-company unread bookkeeping outlives the session otherwise.
        // `NotificationsReadState.clear()` was written for exactly this — its own
        // comment calls it "sign-out parity with the Android cache clear" — and
        // nothing had ever called it.
        //
        // It matters because of who owns the phone. D12's customer is a crew texting
        // from personal handsets, and a spare phone in the truck gets handed to
        // whoever is covering the weekend. Signing out and passing it over left the
        // next person holding the previous member's unread counts for every workspace
        // they had open.
        //
        // The call now lives on `SessionEnded`, registered by the composition root,
        // because a session the SERVER ended never came through here at all.
        prefs.setActiveCompany(nil)
        sessionStore.clear()
    }
}

/// Hand-rolled object graph — the app is one process with one composition
/// root; a DI framework would be ceremony without payoff at this size.
@MainActor
final class AppGraph {
    let sessionStore: SessionStore
    let prefs: AppPrefs
    let supabaseAuth: SupabaseAuth
    let api: ApiClient
    let authManager: AuthManager
    let realtime: RealtimeClient
    /// #339: the public update policy. Its own session-free repository on
    /// purpose — see UpdateRepository for why it must not ride ApiClient.
    let updates: UpdateRepository

    let meApi: MeApi
    let forYouApi: ForYouApi
    let inboxApi: InboxApi
    let tasksApi: TasksApi
    let contactsApi: ContactsApi
    let notificationsApi: NotificationsApi
    let searchApi: SearchApi
    let myDay: MyDay
    let outbox: OutboxCoordinator

    /// - Parameter sessionStore: #593 — injectable, defaulting to the one this graph
    ///   would have built. Production passes nothing and is unchanged; a test passes a
    ///   store backed by memory, because the simulator host has no keychain (#599) and
    ///   because the handover funnel SAVES a refreshed session through `graph.sessionStore`
    ///   — so a test whose repository used a different store would look signed out and
    ///   never reach the code under test.
    /// - Parameter transport: the audit host's canned `/v1` answers (`A11yAuditFixtures`);
    ///   production passes nothing and keeps `URLSession`.
    init(
        sessionStore: SessionStore = SessionStore(),
        transport: HTTPClient = URLSessionHTTPClient(),
        outboxStore: Outbox? = nil
    ) {
        let prefs = AppPrefs()
        let supabaseAuth = SupabaseAuth(transport: transport)
        let offlineReads = transport is URLSessionHTTPClient ? StoreCache() : nil
        let outboxStore = outboxStore ?? Outbox()
        let api = ApiClient(
            sessionStore: sessionStore, auth: supabaseAuth, transport: transport, offlineReads: offlineReads,
            savedTicks: { await outboxStore.savedTicks(of: sessionStore.current()?.userId) }
        )
        let realtime = RealtimeClient()
        let meApi = MeApi(api: api)
        let outbox = OutboxCoordinator(
            store: outboxStore,
            repository: MessagingRepository(api: api),
            tasks: TaskMutations(api: api),
            files: MultipartClient(api: api, sessionStore: sessionStore, transport: transport),
            sessionStore: sessionStore
        )

        self.sessionStore = sessionStore
        self.prefs = prefs
        self.supabaseAuth = supabaseAuth
        self.api = api
        self.realtime = realtime
        self.updates = UpdateRepository(baseURL: AppConfig.apiURL.absoluteString)
        self.authManager = AuthManager(
            auth: supabaseAuth,
            sessionStore: sessionStore,
            prefs: prefs,
            meApi: meApi
        )

        self.meApi = meApi
        self.forYouApi = ForYouApi(api: api)
        self.inboxApi = InboxApi(api: api)
        self.tasksApi = TasksApi(api: api)
        self.contactsApi = ContactsApi(api: api)
        self.notificationsApi = NotificationsApi(api: api)
        self.searchApi = SearchApi(api: api)
        self.myDay = MyDay(api: api)
        self.outbox = outbox

        // #330: registered on SessionEnded rather than on the Sign out button, so a
        // session the SERVER ended clears the same things. An owner signing a departed
        // tech's phone out (#236) used to drop only the token, leaving the previous
        // member's unread counts on a phone the company cannot ask back — which is the
        // case that matters once somebody has actually left.
        SessionEnded.onEnded { [weak outbox] in
            URLCache.shared.removeAllCachedResponses()
            Task { @MainActor in
                NotificationsReadState.shared.clear()
                CallsManager.peek()?.endSession()
                outbox?.clear()
                ComposerDrafts.forgetAll()
                DraftSuggestionsCache.clear()
                SharedAttachments.discardAll()
                discardStagedNoteFiles()
                PushCoordinator.endSession()
                ProofPromptWindow.shared.close()
                ProofDesk.shared.answer(false)
                await realtime.endSession()
            }
            if let offlineReads {
                StoreCache.discardDiskKey()
                Task { await offlineReads.clear() }
            }
        }

        // Realtime channels authorize with the Supabase JWT — keep it fresh.
        Task {
            await api.setProofHandler { await ProofDesk.shared.ask($0) }
            await api.setTokenRefreshedHandler { token in
                Task { await realtime.setAuth(token) }
            }
        }
    }
}
