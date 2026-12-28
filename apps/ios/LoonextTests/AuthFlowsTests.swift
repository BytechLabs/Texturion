import XCTest
@testable import Loonext

/// #166 native-auth pieces: PKCE verifier/challenge (RFC 7636 Appendix B
/// vector, cross-checked against a Python hashlib reference), the captcha
/// gate detector, SIWA nonce hashing, and the Google authorize/callback
/// plumbing.
final class AuthFlowsTests: XCTestCase {
    // MARK: - PKCE challenge (S256)

    func testRfc7636AppendixBVector() {
        // RFC 7636 Appendix B — the canonical verifier/challenge pair.
        XCTAssertEqual(
            Pkce.challenge(for: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        )
    }

    func testSecondFixedVector() {
        // python3: base64.urlsafe_b64encode(hashlib.sha256(v).digest()).rstrip(b"=")
        XCTAssertEqual(
            Pkce.challenge(
                for: "loonext-166-fixed-verifier_0123456789abcdefghijKLMNOPQRSTUV~.-_"
            ),
            "8JqWXaKVpO2q8_9oOH2corhwt8IgCIeWCyRIL-Zj9NI"
        )
    }

    func testChallengeIsBase64UrlWithoutPadding() {
        let challenge = Pkce.challenge(for: Pkce.generateVerifier())
        XCTAssertEqual(challenge.count, 43) // 32 hash bytes → 43 chars unpadded
        XCTAssertFalse(challenge.contains("="))
        XCTAssertFalse(challenge.contains("+"))
        XCTAssertFalse(challenge.contains("/"))
    }

    // MARK: - PKCE verifier

    func testVerifierLengthAndAlphabet() {
        let verifier = Pkce.generateVerifier()
        XCTAssertEqual(verifier.count, 64)
        let unreserved = Set(
            "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
        )
        XCTAssertTrue(verifier.allSatisfy { unreserved.contains($0) })
    }

    func testVerifiersAreUnique() {
        let verifiers = (0 ..< 32).map { _ in Pkce.generateVerifier() }
        XCTAssertEqual(Set(verifiers).count, verifiers.count)
    }

    func testVerifierSupportsRfcLengthBounds() {
        XCTAssertEqual(Pkce.generateVerifier(length: 43).count, 43)
        XCTAssertEqual(Pkce.generateVerifier(length: 128).count, 128)
    }

    // MARK: - Captcha-gate detector

    func testStructuralCaptchaCodeDetected() {
        let error = ApiError(
            code: "captcha_failed",
            message: "request disallowed",
            httpStatus: 400
        )
        XCTAssertTrue(SupabaseAuth.isCaptchaRejection(error))
    }

    func testProductionCaptchaMessageShapeDetected() {
        // The exact founder-reported production string (#166).
        let error = ApiError(
            code: "unauthorized",
            message: "captcha protection: request disallowed (no captcha_token found)",
            httpStatus: 400
        )
        XCTAssertTrue(SupabaseAuth.isCaptchaRejection(error))
    }

    func testCaptchaDetectionIsCaseInsensitive() {
        let error = ApiError(
            code: "bad_request",
            message: "CAPTCHA verification process failed",
            httpStatus: 400
        )
        XCTAssertTrue(SupabaseAuth.isCaptchaRejection(error))
    }

    func testOrdinaryErrorsAreNotCaptcha() {
        let credentials = ApiError(
            code: "invalid_credentials",
            message: "Invalid login credentials",
            httpStatus: 400
        )
        XCTAssertFalse(SupabaseAuth.isCaptchaRejection(credentials))
        XCTAssertFalse(SupabaseAuth.isCaptchaRejection(URLError(.timedOut)))
    }

    // MARK: - SIWA nonce hashing

    func testNonceHashVector() {
        // python3: hashlib.sha256(b"loonext-raw-nonce-166").hexdigest()
        XCTAssertEqual(
            SiwaNonce.sha256Hex("loonext-raw-nonce-166"),
            "a31fe654e3cb0b903c28e3e4322a5e0e9ffe7dc78dd6f3143533f72764b33684"
        )
    }

    func testNonceHashIsLowercaseHex64() {
        let hash = SiwaNonce.sha256Hex(SiwaNonce.random())
        XCTAssertEqual(hash.count, 64)
        XCTAssertTrue(hash.allSatisfy { "0123456789abcdef".contains($0) })
    }

    func testRawNoncesAreUniqueAndRfcLength() {
        let nonces = (0 ..< 16).map { _ in SiwaNonce.random() }
        XCTAssertEqual(Set(nonces).count, nonces.count)
        XCTAssertTrue(nonces.allSatisfy { $0.count == 43 })
    }

    // MARK: - Google authorize URL

    func testAuthorizeURLCarriesThePkceQuery() throws {
        let url = GoogleOAuth.authorizeURL(challenge: "abc123", state: "state456")
        XCTAssertTrue(
            url.absoluteString.hasPrefix(
                "https://api.loonext.com/auth/v1/authorize?"
            )
        )
        let components = try XCTUnwrap(
            URLComponents(url: url, resolvingAgainstBaseURL: false)
        )
        let items = Dictionary(
            uniqueKeysWithValues: (components.queryItems ?? []).map { ($0.name, $0.value ?? "") }
        )
        XCTAssertEqual(items["provider"], "google")
        XCTAssertEqual(items["redirect_to"], "com.loonext.ios://auth-callback")
        XCTAssertEqual(items["code_challenge"], "abc123")
        XCTAssertEqual(items["code_challenge_method"], "s256")
        XCTAssertEqual(items["state"], "state456")
    }

    // MARK: - Google callback parsing

    func testCallbackWithCode() throws {
        let url = try XCTUnwrap(URL(string: "com.loonext.ios://auth-callback?code=pkce-code-1"))
        XCTAssertEqual(
            GoogleOAuth.parseCallback(url, expectedState: "s"),
            .code("pkce-code-1")
        )
    }

    func testCallbackEchoedStateMustMatch() throws {
        let good = try XCTUnwrap(
            URL(string: "com.loonext.ios://auth-callback?code=c&state=expected")
        )
        XCTAssertEqual(GoogleOAuth.parseCallback(good, expectedState: "expected"), .code("c"))

        let forged = try XCTUnwrap(
            URL(string: "com.loonext.ios://auth-callback?code=c&state=forged")
        )
        guard case .failed = GoogleOAuth.parseCallback(forged, expectedState: "expected") else {
            return XCTFail("forged state must fail")
        }
    }

    func testCallbackAccessDeniedIsSilent() throws {
        let url = try XCTUnwrap(URL(string: "com.loonext.ios://auth-callback?error=access_denied"))
        XCTAssertEqual(GoogleOAuth.parseCallback(url, expectedState: "s"), .denied)
    }

    func testCallbackErrorDescriptionSurfacesDecoded() throws {
        let url = try XCTUnwrap(URL(
            string: "com.loonext.ios://auth-callback"
                + "?error=server_error&error_description=Unable+to+exchange+external+code"
        ))
        XCTAssertEqual(
            GoogleOAuth.parseCallback(url, expectedState: "s"),
            .failed("Unable to exchange external code")
        )
    }

    func testCallbackForeignSchemeFails() throws {
        let url = try XCTUnwrap(URL(string: "https://evil.example/auth-callback?code=c"))
        guard case .failed = GoogleOAuth.parseCallback(url, expectedState: "s") else {
            return XCTFail("foreign scheme must fail")
        }
    }

    func testCallbackMissingCodeFails() throws {
        let url = try XCTUnwrap(URL(string: "com.loonext.ios://auth-callback"))
        guard case .failed = GoogleOAuth.parseCallback(url, expectedState: "s") else {
            return XCTFail("missing code must fail")
        }
    }

    // MARK: - Provider-setup detection + honest copy

    func testProviderSetupErrorShapes() {
        let disabled = ApiError(
            code: "validation_failed",
            message: "Unsupported provider: provider is not enabled",
            httpStatus: 400
        )
        XCTAssertTrue(SupabaseAuth.isProviderSetupError(disabled))

        let audience = ApiError(
            code: "bad_jwt",
            message: "Unacceptable audience in id_token: [com.loonext.ios]",
            httpStatus: 400
        )
        XCTAssertTrue(SupabaseAuth.isProviderSetupError(audience))

        let credentials = ApiError(
            code: "invalid_credentials",
            message: "Invalid login credentials",
            httpStatus: 400
        )
        XCTAssertFalse(SupabaseAuth.isProviderSetupError(credentials))
    }

    func testAuthorizePreflightClassification() {
        // 302 → provider configured; proceed to the browser.
        XCTAssertNil(GoogleOAuth.preflightError(status: 302, data: Data()))

        // 400 JSON → the honest founder-step copy, never raw JSON in a sheet.
        let body = Data(
            #"{"code":400,"error_code":"validation_failed","msg":"Unsupported provider: provider is not enabled"}"#
                .utf8
        )
        let notConfigured = GoogleOAuth.preflightError(status: 400, data: body)
        XCTAssertEqual(notConfigured?.message, "Google sign-in isn't set up for this app yet.")

        // 429 keeps the server's own words — it is NOT a setup problem.
        let limited = Data(#"{"error_code":"over_request_rate_limit","msg":"Rate limit exceeded"}"#.utf8)
        let rateLimit = GoogleOAuth.preflightError(status: 429, data: limited)
        XCTAssertEqual(rateLimit?.message, "Rate limit exceeded")
    }
}

/// Google finished in Chrome instead of in our sheet, and Chrome opened the app.
@MainActor
final class GoogleInAnotherBrowserTests: XCTestCase {
    private actor SignInServer: HTTPClient {
        private(set) var asked: [[String: String]] = []

        func data(for request: URLRequest) async throws -> (Data, URLResponse) {
            let body = try JSONSerialization.jsonObject(with: request.httpBody ?? Data()) as? [String: String]
            asked.append(body ?? [:])
            let answer = #"{"access_token":"a","refresh_token":"r","expires_in":3600,"user":{"id":"ann"}}"#
            let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
            return (Data(answer.utf8), response)
        }
    }

    private let back = URL(string: "com.loonext.ios://auth-callback?code=from-chrome")!

    func testItSignsInAndNobodyWaitsForTheSheetAnyMore() async throws {
        let server = SignInServer()
        let flow = GoogleSignInFlow(auth: SupabaseAuth(transport: server))
        let returned = try await flow.wayBack { XCTAssertTrue(flow.cameBack(back)) }
        XCTAssertEqual(returned, back)
        XCTAssertFalse(flow.cameBack(back))

        let signedIn = try await flow.finish(back)
        XCTAssertEqual(signedIn?.session.userId, "ann")
        let asked = await server.asked
        XCTAssertEqual(asked.count, 1)
        XCTAssertEqual(asked.first?["auth_code"], "from-chrome")
        XCTAssertGreaterThanOrEqual(asked.first?["code_verifier"]?.count ?? 0, 43)
    }

    func testALinkFromElsewhereSignsNobodyIn() async {
        let server = SignInServer()
        let store = SessionStore(storage: InMemorySessionStorage())
        let auth = SupabaseAuth(transport: server)
        let api = ApiClient(sessionStore: store, auth: auth, transport: server)
        let manager = AuthManager(
            auth: auth, sessionStore: store,
            prefs: AppPrefs(defaults: UserDefaults(suiteName: #function)!), meApi: MeApi(api: api)
        )
        XCTAssertNil(manager.cameBack(to: back))
        XCTAssertNil(store.current())
        let asked = await server.asked
        XCTAssertTrue(asked.isEmpty)
    }

    func testOnlyALinkWithASignInCounts() {
        XCTAssertTrue(GoogleOAuth.isWayBack(back))
        for other in [
            "com.loonext.ios://auth-callback", "com.loonext.ios://auth-callback?code=",
            "com.loonext.ios://auth-callback?error=x&error_description=Call+us",
            "com.loonext.ios://auth-callback?code=c&error=x&error_description=Call+us",
            "com.loonext.ios://inbox?code=c", "https://app.loonext.com/auth-callback?code=c",
        ] {
            XCTAssertFalse(GoogleOAuth.isWayBack(URL(string: other)!), other)
        }
    }
}

/// #330 — signing out leaves nothing of the previous member on the phone.
///
/// The customer D12 describes is a crew texting from personal handsets, and a
/// spare phone in the truck gets handed to whoever is covering the weekend. So
/// "signed out" has to mean the next person sees nothing of the last one, and the
/// parts of that which live in memory are the easiest to forget — they leave no
/// file behind to notice.
///
/// A SOURCE LINT, because `signOut` is an async method on the composition root
/// that reaches the network and the keychain; standing that up in a unit test
/// would be a fake of everything except the one line being asserted. What is
/// checked is that the line is there, which is precisely what was missing:
/// `NotificationsReadState.clear()` existed, its own comment described it as
/// "sign-out parity with the Android cache clear", and nothing had ever called
/// it — so Android dropped the state and this app kept it.
final class SignOutClearsLocalStateTests: XCTestCase {
    private func repoPath(_ relative: String) throws -> URL {
        var dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        while true {
            let candidate = dir.appendingPathComponent(relative)
            if FileManager.default.fileExists(atPath: candidate.path) { return candidate }
            let parent = dir.deletingLastPathComponent()
            if parent.path == dir.path { break }
            dir = parent
        }
        XCTFail("\(relative) is not reachable from \(#filePath)")
        throw CocoaError(.fileNoSuchFile)
    }

    func testSignOutClearsTheUnreadBookkeeping() throws {
        let source = try String(
            contentsOf: try repoPath("apps/ios/Loonext/Core/AppGraph.swift"),
            encoding: .utf8
        )
        guard let start = source.range(of: "func signOut() async {") else {
            return XCTFail("signOut has moved — point this lint at the new shape")
        }
        // Brace-counted to the method's OWN closing brace. The first version
        // stopped at the first `}` it saw, which is the one closing the `if let
        // session` inside — so it read three lines and both assertions failed.
        // Worth keeping the note: a scan that silently reads the wrong span is a
        // guard that reports on something other than what it names.
        var depth = 1
        var body = ""
        for character in source[start.upperBound...] {
            if character == "{" { depth += 1 }
            if character == "}" {
                depth -= 1
                if depth == 0 { break }
            }
            body.append(character)
        }

        XCTAssertTrue(
            body.contains("sessionStore.clear()"),
            "sign-out must drop the session"
        )
    }

    /// #330 — and the clean-up is wired to the SESSION ENDING, not to the button.
    ///
    /// This is the stronger version of the lint above, and it exists because the
    /// weaker one passed while the bug was live. A session ends two ways: somebody
    /// taps Sign out, or the server refuses the refresh token because the session was
    /// revoked. Only the first came through `signOut()`. So an owner signing a
    /// departed tech's phone out from Devices dropped the token and left the previous
    /// member's unread counts on a phone the company cannot ask back.
    ///
    /// Asserting the wiring rather than the call site is the point: a guard that only
    /// checks `signOut()` cannot see the exit that skips it.
    func testTheCleanUpIsWiredToTheSessionEndingRatherThanTheButton() throws {
        let graph = try String(
            contentsOf: try repoPath("apps/ios/Loonext/Core/AppGraph.swift"),
            encoding: .utf8
        )
        XCTAssertTrue(
            graph.contains("SessionEnded.onEnded"),
            "nothing is registered for the session ending, so a revoked session "
                + "clears the token and leaves the customer's data on the phone"
        )
        // The registration and the thing it must do, in the same block.
        guard let start = graph.range(of: "SessionEnded.onEnded {") else {
            return XCTFail("the registration has moved — point this lint at it")
        }
        var depth = 1
        var body = ""
        for character in graph[start.upperBound...] {
            if character == "{" { depth += 1 }
            if character == "}" {
                depth -= 1
                if depth == 0 { break }
            }
            body.append(character)
        }
        XCTAssertTrue(
            body.contains("NotificationsReadState.shared.clear()"),
            "the session ending must drop the per-company unread bookkeeping, or the "
                + "next person holding this phone inherits the last member's counts"
        )
        for step in [
            "CallsManager.peek()?.endSession()", "outbox?.clear()", "ComposerDrafts.forgetAll()",
            "SharedAttachments.discardAll()", "PushCoordinator.endSession()", "realtime.endSession()",
        ] {
            XCTAssertTrue(body.contains(step), "\(step) must run however the session ended")
        }

        // And the store actually fires it. Registering a listener nobody calls is the
        // same bug in a different place.
        let store = try String(
            contentsOf: try repoPath("apps/ios/Loonext/Core/SessionStore.swift"),
            encoding: .utf8
        )
        guard let clearStart = store.range(of: "func clear() {") else {
            return XCTFail("SessionStore.clear has moved — point this lint at it")
        }
        var clearDepth = 1
        var clearBody = ""
        for character in store[clearStart.upperBound...] {
            if character == "{" { clearDepth += 1 }
            if character == "}" {
                clearDepth -= 1
                if clearDepth == 0 { break }
            }
            clearBody.append(character)
        }
        XCTAssertTrue(
            clearBody.contains("SessionEnded.fire()"),
            "clearing the session must announce it, or every listener is decoration"
        )
    }

    /// And the thing being called still exists to be called.
    ///
    /// Without this, deleting `clear()` and the call together would leave the
    /// lint above passing on a file that no longer mentions either.
    func testTheReadStateStillOffersAClear() throws {
        let source = try String(
            contentsOf: try repoPath(
                "apps/ios/Loonext/Features/Notifications/NotificationsReadState.swift"
            ),
            encoding: .utf8
        )
        XCTAssertTrue(source.contains("func clear()"))
    }
}
