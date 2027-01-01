import XCTest

@testable import Loonext

/// A delete the server wants proved first: asked once, sent again, and never lost.
@MainActor
final class ProofDeskTests: XCTestCase {
    private final class Server: HTTPClient, @unchecked Sendable {
        private let lock = NSLock()
        /// The codes it still wants, first to last.
        private var wanted: [String]
        private var requests = 0
        private var paths: [String] = []

        init(wanted: [String]) { self.wanted = wanted }

        var asked: [String] { lock.withLock { paths } }

        var count: Int { lock.withLock { requests } }

        func prove() { lock.withLock { _ = wanted.removeFirst() } }

        func data(for request: URLRequest) async throws -> (Data, URLResponse) {
            let code = lock.withLock {
                requests += 1
                paths.append("\(request.httpMethod ?? "") \(request.url?.path ?? "")")
                return wanted.first
            }
            let body = code.map {
                #"{"error":{"code":"\#($0)","message":"This needs a code.","prove":"delete_records"}}"#
            }
            let response = HTTPURLResponse(
                url: request.url!, statusCode: code == nil ? 204 : 403, httpVersion: nil, headerFields: nil
            )!
            return (Data((body ?? "").utf8), response)
        }
    }

    private func client(_ server: Server) async -> ApiClient {
        let sessions = SessionStore(storage: InMemorySessionStorage())
        sessions.save(
            Session(
                accessToken: "token-1", refreshToken: "refresh-1",
                expiresAt: Date().timeIntervalSince1970 + 3600, userId: "user-1", email: "jordan@example.com"
            )
        )
        return ApiClient(
            sessionStore: sessions, auth: SupabaseAuth(),
            baseURL: URL(string: "https://api.example.invalid")!, transport: server
        )
    }

    private func delete(_ api: ApiClient) async throws {
        try await api.delete("/v1/trash/call/k1", companyId: "co_1")
    }

    func testTheSameDeleteGoesOutAgainOnceProved() async throws {
        let server = Server(wanted: ["confirmation_code_required"])
        let api = await client(server)
        await api.setProofHandler { demand in
            XCTAssertEqual(demand, ProofDemand(kind: .email, action: "delete_records", companyId: "co_1"))
            server.prove()
            return true
        }
        try await delete(api)
        XCTAssertEqual(server.count, 2)
    }

    func testASecondStepChangesOnlyAfterProof() async throws {
        let server = Server(wanted: ["confirmation_code_required"])
        let api = await client(server)
        let repo = SettingsRepository(api: api, sessionStore: SessionStore(storage: InMemorySessionStorage()))
        await api.setProofHandler { demand in
            XCTAssertEqual(demand.companyId, "co_1")
            server.prove()
            return true
        }
        try await repo.proveBeforeChange("co_1")
        XCTAssertEqual(server.asked, ["POST /v1/mfa/proof", "POST /v1/mfa/proof"])

        let refusing = Server(wanted: ["mfa_reprove_required"])
        let closed = await client(refusing)
        await closed.setProofHandler { _ in false }
        do {
            try await SettingsRepository(api: closed, sessionStore: SessionStore(storage: InMemorySessionStorage()))
                .proveBeforeChange("co_1")
            XCTFail("nothing was proved")
        } catch {
            XCTAssertEqual((error as? ApiError)?.messageKey, "common.errCodeNotEntered")
        }
    }

    func testANewPasswordGoesOutAgainOnceProved() async throws {
        for code in ["reauthentication_needed", "mfa_reprove_required"] {
            let server = Server(wanted: ["confirmation_code_required"])
            let api = await client(server)
            let sessions = SessionStore(storage: InMemorySessionStorage())
            sessions.save(
                Session(
                    accessToken: "token-1", refreshToken: "refresh-1",
                    expiresAt: Date().timeIntervalSince1970 + 3600, userId: "user-1", email: "jordan@example.com"
                )
            )
            await api.setProofHandler { _ in
                server.prove()
                return true
            }
            var tries = 0
            try await SettingsRepository(api: api, sessionStore: sessions).changeSignIn("co_1") { _ in
                tries += 1
                if tries == 1 { throw ApiError(code: code, message: "Refused", httpStatus: 403) }
            }
            XCTAssertEqual(tries, 2)
            XCTAssertEqual(server.asked, ["POST /v1/mfa/proof", "POST /v1/mfa/proof"])
        }
    }

    func testANewAuthenticatorIsFollowedByTheEmailedCode() async throws {
        let server = Server(wanted: ["mfa_reprove_required", "confirmation_code_required"])
        let api = await client(server)
        await api.setProofHandler { _ in
            server.prove()
            return true
        }
        try await delete(api)
        XCTAssertEqual(server.count, 3)
    }

    func testTheSameProofIsNeverAskedForTwice() async {
        let server = Server(wanted: ["mfa_reprove_required"])
        let api = await client(server)
        await api.setProofHandler { _ in true }
        do {
            try await delete(api)
            XCTFail("a server that is never satisfied must end in an error")
        } catch {
            XCTAssertEqual((error as? ApiError)?.message, "This needs a code.")
        }
        XCTAssertEqual(server.count, 2)
    }

    func testClosingTheQuestionSaysNothingWasDeleted() async {
        let server = Server(wanted: ["confirmation_code_required"])
        let api = await client(server)
        await api.setProofHandler { _ in false }
        do {
            try await delete(api)
            XCTFail("nothing was proved")
        } catch {
            XCTAssertEqual((error as? ApiError)?.messageKey, "common.errCodeNotEntered")
        }
        XCTAssertEqual(server.count, 1)
    }

    func testNobodyIsAskedWhileNothingCanAsk() async {
        let server = Server(wanted: ["confirmation_code_required"])
        let api = await client(server)
        let desk = ProofDesk()
        await api.setProofHandler { await desk.ask($0) }
        do {
            try await delete(api)
            XCTFail("nothing was proved")
        } catch {
            XCTAssertEqual((error as? ApiError)?.message, "This needs a code.")
            XCTAssertNil((error as? ApiError)?.messageKey)
        }
    }

    func testSeveralDeletesShareOneQuestion() async {
        let desk = ProofDesk()
        desk.canAsk = true
        let demand = ProofDemand(kind: .email, action: "delete_records", companyId: "co_1")
        let first = Task { await desk.ask(demand) }
        let second = Task { await desk.ask(demand) }
        while desk.waitingCount < 2 { await Task.yield() }
        XCTAssertEqual(desk.demand, demand)
        desk.answer(true)
        let answers = [await first.value, await second.value]
        XCTAssertEqual(answers, [true, true])
        XCTAssertNil(desk.demand)
    }

    /// The question as it opens, after a wrong code, and once a new code is on its way.
    func testKeepsPicturesOfTheQuestion() async throws {
        for locale in ["en", "fr-CA"] {
            for (name, isRejected, isResent) in [
                ("asks", false, false), ("wrong", true, false), ("sent", false, true),
            ] {
                try await keepPictures("code-before-deleting-\(name)-\(locale)", height: 420, locale: locale) { _ in
                    HandoverProofSheet(
                        kind: .email,
                        pending: false,
                        rejected: isRejected,
                        resent: isResent,
                        deletes: true,
                        onConfirm: { _ in },
                        onResend: {},
                        onDismiss: {}
                    )
                }
            }
        }
    }

    /// What somebody without two-factor meets in a workspace that wants it.
    func testKeepsPicturesOfTheWall() async throws {
        for locale in ["en", "fr-CA"] {
            try await keepPictures("two-factor-wall-\(locale)", height: 844, locale: locale) { server in
                MfaGateView(
                    graph: AppGraph(sessionStore: signedInStore(), transport: server),
                    enrolmentRequired: true,
                    onSatisfied: {},
                    onSignOut: {}
                )
            }
        }
    }

    func testKeepsPicturesOfTheQuestions() async throws {
        for locale in ["en", "fr-CA"] {
            for kind in [HandoverConfirmation.Kind.email, .authenticator] {
                try await keepPictures("confirm-its-you-\(kind)-\(locale)", height: 330, locale: locale) { _ in
                    HandoverProofSheet(
                        kind: kind, pending: false, rejected: false, email: "jordan@example.com",
                        onNoAuthenticator: {}, onConfirm: { _ in }, onResend: {}, onDismiss: {}
                    )
                }
            }
            try await keepPictures("recovery-code-\(locale)", height: 420, locale: locale) { server in
                RecoveryCodeSheet(
                    repo: SettingsRepository(
                        api: AppGraph(sessionStore: signedInStore(), transport: server).api, sessionStore: signedInStore()
                    ),
                    onRecovered: {}, onBack: {}, onDismiss: {}
                )
            }
        }
    }
}
