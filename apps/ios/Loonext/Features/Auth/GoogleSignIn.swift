import AuthenticationServices
import Foundation
import UIKit

/// Pure pieces of the native Google PKCE flow (#166) — authorize-URL
/// building, callback parsing, and honest error mapping. Nonisolated so unit
/// tests exercise them directly; `GoogleSignInFlow` below owns the browser
/// session.
enum GoogleOAuth {
    /// Issue #166 scheme contract: `com.loonext.ios://auth-callback`.
    static let callbackScheme = "com.loonext.ios"
    static let redirectTo = "com.loonext.ios://auth-callback"

    /// Honest copy for the unprovisioned founder-step paths (PRODUCTION.md §8:
    /// enable the Google provider + allow-list the native redirect URLs).
    ///
    /// #228: a function taking the reader's language rather than a `static let`,
    /// because this enum is NONISOLATED — it is exercised straight from the unit
    /// tests — and `UiLocaleStore` is main-actor. The flow below is on the main
    /// actor and passes the language in; a caller with none gets English, which
    /// is what `AuthFlowsTests` reads.
    static func notConfiguredMessage(_ locale: String? = nil) -> String {
        AppStrings.translate(locale, "shell.authGoogleNotConfigured")
    }

    /// GoTrue's browser entry point. `state` is sent for defense in depth and
    /// validated when echoed (`parseCallback`); GoTrue signs its OWN state
    /// across the Google leg and does not round-trip ours today — the PKCE
    /// verifier (which never leaves the app) is what binds the code exchange
    /// to this attempt.
    static func authorizeURL(challenge: String, state: String) -> URL {
        // Static base URL — the components always reassemble.
        var components = URLComponents(
            url: AppConfig.supabaseURL.appending(path: "auth/v1/authorize"),
            resolvingAgainstBaseURL: false
        )!
        components.queryItems = [
            URLQueryItem(name: "provider", value: "google"),
            URLQueryItem(name: "redirect_to", value: redirectTo),
            URLQueryItem(name: "code_challenge", value: challenge),
            URLQueryItem(name: "code_challenge_method", value: "s256"),
            URLQueryItem(name: "state", value: state),
        ]
        return components.url!
    }

    /// Outcome of the custom-scheme redirect.
    enum Callback: Equatable {
        case code(String)
        /// The user backed out at Google's consent screen — treat as cancel.
        case denied
        case failed(String)
    }

    static func parseCallback(
        _ url: URL,
        expectedState: String,
        _ locale: String? = nil
    ) -> Callback {
        guard url.scheme?.lowercased() == callbackScheme,
              let components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        else {
            return .failed(AppStrings.translate(locale, "shell.authSignInInterrupted"))
        }
        let items = components.queryItems ?? []
        func value(_ name: String) -> String? {
            items.first { $0.name == name }?.value
        }
        if let error = value("error") {
            if error == "access_denied" { return .denied }
            if let description = value("error_description"), !description.isEmpty {
                // GoTrue form-encodes the description (spaces become "+").
                return .failed(description.replacingOccurrences(of: "+", with: " "))
            }
            return .failed(
                AppStrings.translate(locale, "shell.authGoogleFailed", ["error": error])
            )
        }
        if let state = value("state"), state != expectedState {
            return .failed(AppStrings.translate(locale, "shell.authSignInInterrupted"))
        }
        guard let code = value("code"), !code.isEmpty else {
            return .failed(AppStrings.translate(locale, "shell.authGoogleNoCode"))
        }
        return .code(code)
    }

    /// Whether a link that opened the app is somebody coming back from Google with a
    /// sign-in. Any website can open such a link, so one that says what went wrong is
    /// left alone: its words would end up on the sign-in page.
    static func isWayBack(_ url: URL) -> Bool {
        guard url.scheme?.lowercased() == callbackScheme, url.host() == "auth-callback" else { return false }
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        return items.contains { $0.name == "code" && $0.value?.isEmpty == false }
            && !items.contains { $0.name == "error" }
    }

    /// Classifies the /authorize preflight: GoTrue answers with a redirect
    /// (302 → Google) when the provider is configured and a JSON error when
    /// it is not. nil = proceed to the browser.
    static func preflightError(
        status: Int,
        data: Data,
        _ locale: String? = nil
    ) -> ApiError? {
        if (300 ..< 400).contains(status) { return nil }
        let parsed = SupabaseAuth.parseAuthError(data, status: status)
        if SupabaseAuth.isProviderSetupError(parsed) || status == 400 {
            // The founder-step copy — never a browser sheet full of raw JSON.
            return ApiError(
                code: "provider_not_configured",
                message: notConfiguredMessage(locale),
                httpStatus: status
            )
        }
        return parsed
    }
}

/// Runs the browser leg of Google sign-in: preflight (an honest sentence
/// instead of raw GoTrue JSON when the provider isn't configured), an
/// ASWebAuthenticationSession on the authorize URL, callback parsing, and
/// the PKCE exchange. `prefersEphemeralWebBrowserSession` stays false ON
/// PURPOSE — existing Google SSO cookies turn the sheet into a one-tap
/// account pick.
///
/// KNOWN LIMIT (documented in PRODUCTION.md §8): when the founder hasn't
/// allow-listed the native redirect URL yet, GoTrue silently falls back to
/// the site URL, so the sheet lands on the web app and never fires our
/// scheme — the user's only exit is Cancel, which reads as a calm no-op.
@MainActor
final class GoogleSignInFlow: NSObject {
    /// What only this app knows about the sign-in it started.
    private struct Attempt {
        let verifier = Pkce.generateVerifier()
        let state = Pkce.generateVerifier(length: 43)
    }

    private let auth: SupabaseAuth
    private let attempt = Attempt()
    /// Strong hold — the session dies if released mid-flow.
    private var webSession: ASWebAuthenticationSession?
    /// Whoever waits for the browser. Two ways lead back, and only the first counts.
    private var waiting: CheckedContinuation<URL?, Error>?

    init(auth: SupabaseAuth) {
        self.auth = auth
        super.init()
    }

    /// #228 — the reader's language, read where a sentence is needed rather
    /// than captured, so a setting changed mid-session lands. This flow is on
    /// the main actor, so it can ask the store the router publishes from; the
    /// nonisolated helpers above take it as a parameter instead.
    private var locale: String { UiLocaleStore.shared.resolved }

    /// nil = the user closed the sheet (or backed out at Google's consent
    /// screen) — the caller treats it as a calm no-op.
    func signIn() async throws -> AuthSession? {
        let url = GoogleOAuth.authorizeURL(
            challenge: Pkce.challenge(for: attempt.verifier),
            state: attempt.state
        )
        try await preflight(url)
        guard let callback = try await wayBack({ startSession(url) }) else { return nil }
        return try await finish(callback)
    }

    /// Somebody can take Google's page from our sheet to another browser, where they are
    /// signed in to Google already. That browser opens the app instead of telling the
    /// sheet. False when nobody waits any more, because the sheet was closed first.
    func cameBack(_ url: URL) -> Bool {
        guard waiting != nil else { return false }
        webSession?.cancel()
        settle(.success(url))
        return true
    }

    /// The code is good for one try, and only with the verifier that never left the app.
    func finish(_ callback: URL) async throws -> AuthSession? {
        switch GoogleOAuth.parseCallback(callback, expectedState: attempt.state, locale) {
        case .denied:
            return nil
        case .failed(let message):
            throw ApiError(code: "oauth_callback", message: message, httpStatus: 0)
        case .code(let code):
            return try await auth.exchangePkce(authCode: code, codeVerifier: attempt.verifier)
        }
    }

    // MARK: - Browser leg

    func wayBack(_ open: () -> Void) async throws -> URL? {
        try await withCheckedThrowingContinuation { continuation in
            waiting = continuation
            open()
        }
    }

    private func settle(_ result: Result<URL?, Error>) {
        webSession = nil
        waiting?.resume(with: result)
        waiting = nil
    }

    private func startSession(_ url: URL) {
        let session = ASWebAuthenticationSession(
            url: url,
            callbackURLScheme: GoogleOAuth.callbackScheme
        ) { @Sendable [weak self] (callbackURL: URL?, error: Error?) in
            let isClosed = error == nil || (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin
            Task { @MainActor in
                guard let self else { return }
                self.settle(callbackURL != nil || isClosed ? .success(callbackURL) : .failure(self.windowFailed()))
            }
        }
        session.presentationContextProvider = self
        session.prefersEphemeralWebBrowserSession = false
        webSession = session
        // When it doesn't start, the completion handler never runs.
        if !session.start() { settle(.failure(windowFailed())) }
    }

    private func windowFailed() -> ApiError {
        ApiError(
            code: "oauth_browser",
            message: AppStrings.translate(locale, "shell.authGoogleWindowFailed"),
            httpStatus: 0
        )
    }

    /// Probe /authorize without following the redirect: enabled provider →
    /// 3xx to Google (proceed); disabled/misconfigured → GoTrue's JSON error,
    /// surfaced as the honest founder-step sentence.
    private func preflight(_ url: URL) async throws {
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(
                for: request,
                delegate: RedirectBlocker()
            )
        } catch {
            throw ApiError(
                code: ApiErrorCode.network,
                message: AppStrings.translate(locale, "shell.authSignInUnreachable"),
                httpStatus: 0
            )
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if let failure = GoogleOAuth.preflightError(status: status, data: data, locale) {
            throw failure
        }
    }
}

/// The system asks for the anchor on the main thread — the `@preconcurrency`
/// conformance's main-actor assumption always holds (CallKitBridge pattern).
extension GoogleSignInFlow: @preconcurrency ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        let windows = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap(\.windows)
        return windows.first { $0.isKeyWindow } ?? windows.first ?? ASPresentationAnchor()
    }
}

/// URLSession task delegate that surfaces 3xx responses instead of following
/// them — the preflight needs the redirect ITSELF as the success signal.
/// Stateless, hence the @unchecked Sendable (URLSession requires Sendable
/// delegates; NSObject blocks the checked synthesis).
private final class RedirectBlocker: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest
    ) async -> URLRequest? {
        nil // never follow; the caller reads the 3xx status directly
    }
}
