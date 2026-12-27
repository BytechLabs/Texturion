import SwiftUI
import XCTest

@testable import Loonext

private let email = "jo@example.test"
private let session = #"{"access_token":"a","refresh_token":"r","expires_in":3600,"user":{"id":"u1","email":"jo@example.test"}}"#

/// Signing up, resetting a password and signing in before the email was confirmed,
/// all with the code from the email.
@MainActor
final class EmailCodeTests: XCTestCase {
    private let server = AnsweringServer([:])
    private let store = SessionStore(storage: InMemorySessionStorage())
    private lazy var graph = AppGraph(sessionStore: store, transport: server)

    private func model(resendWaitSeconds: Int = 60) -> AuthViewModel {
        AuthViewModel(authManager: graph.authManager, resendWaitSeconds: resendWaitSeconds)
    }

    private func refuse(_ route: String, _ status: Int, _ code: String) async {
        await server.answer(route, status: status, with: #"{"error_code":"\#(code)","msg":"No."}"#)
    }

    private func finish(_ model: AuthViewModel) async throws {
        for _ in 0 ..< 200 where model.busy { try await Task.sleep(for: .milliseconds(20)) }
        XCTAssertFalse(model.busy)
    }

    func testANewAccountIsConfirmedWithTheCode() async throws {
        await server.answer("POST /auth/v1/signup", with: #"{"id":"u1","identities":[{"id":"i1"}]}"#)
        let model = model()
        model.signUp(name: "Jo", email: " \(email) ", password: "a-long-password")
        try await finish(model)
        XCTAssertEqual(model.codeSent, .signUp)
        XCTAssertEqual(model.resendInSeconds, 60)

        await refuse("POST /auth/v1/verify", 403, "otp_expired")
        model.verifyCode(.signUp, email: email, code: "111111")
        try await finish(model)
        XCTAssertTrue(model.isCodeRefused)
        XCTAssertNil(store.current())

        await server.answer("POST /auth/v1/verify", with: session)
        model.verifyCode(.signUp, email: email, code: "12345678")
        try await finish(model)
        XCTAssertFalse(model.isCodeRefused)
        XCTAssertEqual(store.current()?.accessToken, "a")
        XCTAssertFalse(graph.authManager.isChoosingPassword)
        let sent = await server.sent
        XCTAssertEqual(
            sent.last?.body,
            .object(["type": .string("signup"), "email": .string(email), "token": .string("12345678")])
        )
    }

    func testAnAddressTwoPeopleSignedUpWithAsksForAPassword() async throws {
        await server.answer("POST /auth/v1/verify", with: session.replacingOccurrences(
            of: #""user":{"#, with: #""user":{"has_password":false,"#
        ))
        let model = model()
        model.verifyCode(.signUp, email: email, code: "12345678")
        try await finish(model)
        XCTAssertTrue(graph.authManager.isChoosingPassword)
    }

    func testAnEmailThatHasAnAccountIsToldSoAtOnce() async throws {
        await server.answer("POST /auth/v1/signup", with: #"{"id":"u1","identities":[]}"#)
        let model = model()
        model.signUp(name: "Jo", email: email, password: "a-long-password")
        try await finish(model)
        XCTAssertNil(model.codeSent)
        XCTAssertEqual(
            model.error,
            AppStrings.translate(UiLocaleStore.shared.resolved, "shell.authErrEmailTaken")
        )
    }

    func testSigningInBeforeConfirmingSendsACode() async throws {
        await refuse("POST /auth/v1/token", 400, "email_not_confirmed")
        await server.answer("POST /auth/v1/resend", with: "{}")
        let model = model()
        model.signIn(email: email, password: "a-long-password")
        try await finish(model)
        XCTAssertEqual(model.codeSent, .signUp)
        XCTAssertNil(model.error)
    }

    func testAskingTwiceInAMinuteStillOpensTheFirstCodeButNeverClaimsANewOne() async throws {
        await refuse("POST /auth/v1/recover", 429, "over_email_send_rate_limit")
        let model = model(resendWaitSeconds: 0)
        model.sendReset(email: email)
        try await finish(model)
        XCTAssertEqual(model.codeSent, .recovery)

        model.resendCode(.recovery, email: email)
        try await finish(model)
        XCTAssertFalse(model.isCodeResent)
        XCTAssertNotNil(model.error)

        await server.answer("POST /auth/v1/recover", with: "{}")
        model.resendCode(.recovery, email: email)
        try await finish(model)
        XCTAssertTrue(model.isCodeResent)
        XCTAssertNil(model.error)
    }

    func testTheRetryAfterTheSecurityCheckWaitsForItsSheetToClose() async throws {
        await refuse("POST /auth/v1/recover", 400, "captcha_failed")
        let model = model()
        model.sendReset(email: email)
        for _ in 0 ..< 200 where !model.captchaVisible { try await Task.sleep(for: .milliseconds(20)) }
        XCTAssertTrue(model.captchaVisible)

        await server.answer("POST /auth/v1/recover", with: "{}")
        model.captchaAnswered("token")
        XCTAssertNil(model.codeSent)
        model.captchaClosed()
        try await finish(model)
        XCTAssertEqual(model.codeSent, .recovery)
    }

    func testAResetCodeLeavesTheNewPasswordToChoose() async throws {
        await server.answer("POST /auth/v1/verify", with: session)
        let model = model()
        model.verifyCode(.recovery, email: email, code: "12345678")
        try await finish(model)
        XCTAssertNotNil(store.current())
        XCTAssertTrue(graph.authManager.isChoosingPassword)

        await server.answer("PUT /auth/v1/user", with: "{}")
        let saved = await saveNewPassword("a-long-password")
        XCTAssertEqual(saved, .saved)
        let sent = await server.sent
        XCTAssertEqual(sent.last?.body, .object(["password": .string("a-long-password")]))

        await refuse("PUT /auth/v1/user", 422, "same_password")
        let kept = await saveNewPassword("a-long-password")
        XCTAssertEqual(kept, .saved)

        await refuse("PUT /auth/v1/user", 401, "insufficient_aal")
        let stopped = await saveNewPassword("a-long-password")
        XCTAssertEqual(stopped, .needsFactor)

        await refuse("PUT /auth/v1/user", 422, "weak_password")
        let refused = await saveNewPassword("password")
        XCTAssertEqual(
            refused,
            .refused("Choose another password: this one has leaked online.")
        )
    }

    func testChangingThePasswordInSettingsExplainsARefusal() async throws {
        let client = SettingsAuthClient(
            supabaseURL: URL(string: "https://auth.invalid")!, publishableKey: "test-key", transport: server
        )
        for (code, sentence) in [
            ("weak_password", "Choose another password: this one has leaked online."),
            ("reauthentication_not_valid", "That code isn't right or has expired. Check it, or send a new one."),
        ] {
            await refuse("PUT /auth/v1/user", 422, code)
            do {
                try await client.updatePassword(accessToken: "a", password: "password123", nonce: "12345678")
                XCTFail("\(code) was not refused")
            } catch {
                XCTAssertEqual(error.userMessage("en"), sentence)
            }
        }
    }

    func testChangingThePasswordAsksForACodeByEmail() async throws {
        let client = SettingsAuthClient(
            supabaseURL: URL(string: "https://auth.invalid")!, publishableKey: "test-key", transport: server
        )
        await server.answer("GET /auth/v1/reauthenticate", with: "{}")
        try await client.requestReauthenticationNonce(accessToken: "a")
        let sent = await server.sent
        XCTAssertEqual(sent.map(\.route), ["GET /auth/v1/reauthenticate"])
        XCTAssertNil(sent.last?.body)
    }

    private func saveNewPassword(_ password: String) async -> PasswordSaveResult {
        await Loonext.saveNewPassword(
            password,
            repo: SettingsRepository(api: graph.api, sessionStore: store),
            auth: graph.supabaseAuth,
            locale: "en"
        )
    }

    func testTheScreensInBothThemes() async throws {
        for (name, screen) in [
            ("reset password", AuthScreen.forgot),
            ("code from the email", AuthScreen.code(.signUp)),
        ] {
            try await keepPictures(name, height: 640) { server in
                AuthFlow(
                    authManager: AppGraph(
                        sessionStore: SessionStore(storage: InMemorySessionStorage()), transport: server
                    ).authManager,
                    startingAt: screen,
                    email: email
                )
            }
        }
        try await keepPictures("new password", height: 640) { server in
            NewPasswordView(
                graph: AppGraph(sessionStore: signedInStore(), transport: server), onDone: {}, onSignOut: {}
            )
        }
    }
}
