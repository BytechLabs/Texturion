import XCTest
@testable import Loonext

private actor AddressRecorder: HTTPClient {
    private(set) var addresses: [String] = []

    func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        let url = try XCTUnwrap(request.url)
        addresses.append([url.path, url.query].compactMap { $0 }.joined(separator: "?"))
        let response = try XCTUnwrap(
            HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: nil)
        )
        return (Data("{}".utf8), response)
    }
}

/// Refreshes the session, and refuses every other request.
private actor RefusingTransport: HTTPClient {
    private let onRefusal: @Sendable (Int) -> Void
    private var refusals = 0

    init(onRefusal: @escaping @Sendable (Int) -> Void = { _ in }) {
        self.onRefusal = onRefusal
    }

    func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        let url = try XCTUnwrap(request.url)
        let refreshing = url.path.hasSuffix("/token")
        if !refreshing {
            refusals += 1
            onRefusal(refusals)
        }
        let response = try XCTUnwrap(HTTPURLResponse(
            url: url, statusCode: refreshing ? 200 : 401, httpVersion: nil, headerFields: nil
        ))
        let body = refreshing
            ? #"{"access_token":"fresh","refresh_token":"next","expires_in":3600,"user":{"id":"u1"}}"#
            : #"{"error":{"code":"unauthorized","message":"Missing or invalid access token."}}"#
        return (Data(body.utf8), response)
    }
}

final class ApiClientAddressTests: XCTestCase {
    private func session(_ token: String, user: String = "u1") -> Session {
        Session(
            accessToken: token,
            refreshToken: "refresh",
            expiresAt: Date().timeIntervalSince1970 + 3600,
            userId: user,
            email: "jo@example.test"
        )
    }

    func testAFreshTokenBeingRefusedSignsThisPhoneOut() async {
        let store = SessionStore(storage: InMemorySessionStorage())
        store.save(session("old"))
        let transport = RefusingTransport()
        let api = ApiClient(sessionStore: store, auth: SupabaseAuth(transport: transport), transport: transport)

        do {
            _ = try await api.raw("GET", "/v1/me")
            XCTFail("Expected the request to be refused")
        } catch {
            XCTAssertEqual((error as? ApiError)?.httpStatus, 401)
        }
        XCTAssertNil(store.current())
    }

    func testALateRefusalLeavesANewerSignInAlone() async {
        let store = SessionStore(storage: InMemorySessionStorage())
        store.save(session("old"))
        let newer = session("newer", user: "u2")
        let transport = RefusingTransport { if $0 == 2 { store.save(newer) } }
        let api = ApiClient(sessionStore: store, auth: SupabaseAuth(transport: transport), transport: transport)

        _ = try? await api.raw("GET", "/v1/me")

        XCTAssertEqual(store.current()?.accessToken, "newer")
    }

    private let recorder = AddressRecorder()

    private func client() -> ApiClient {
        let store = SessionStore(storage: InMemorySessionStorage())
        store.save(Session(
            accessToken: "token",
            refreshToken: "refresh",
            expiresAt: Date().timeIntervalSince1970 + 3600,
            userId: "u1",
            email: "jo@example.test"
        ))
        return ApiClient(sessionStore: store, auth: SupabaseAuth(), transport: recorder)
    }

    func testAQueryWrittenInThePathStaysAQuery() async throws {
        let api = client()
        _ = try await api.raw("GET", "/v1/reports/pipeline?days=30")
        _ = try await api.raw("GET", "/v1/tasks", query: ["limit": "50"])
        _ = try await api.raw("GET", "/v1/tasks?done=false", query: ["limit": "50"])
        _ = try await api.raw("POST", "/v1/billing/portal")

        let addresses = await recorder.addresses
        XCTAssertEqual(addresses, [
            "/v1/reports/pipeline?days=30",
            "/v1/tasks?limit=50",
            "/v1/tasks?done=false&limit=50",
            "/v1/billing/portal",
        ])
    }

    func testAValueStaysInItsOwnPieceOfTheAddress() throws {
        let base = try XCTUnwrap(URL(string: "https://api.example.test"))
        func address(_ path: ApiPath) -> String? { path.url(on: base)?.absoluteString }

        XCTAssertEqual(address("/v1/calls/\("v3:abc")/read"), "https://api.example.test/v1/calls/v3:abc/read")
        XCTAssertEqual(
            address("/v1/conversations/\("../tasks/export?")/read"),
            "https://api.example.test/v1/conversations/..%2Ftasks%2Fexport%3F/read"
        )
        XCTAssertEqual(address("/v1/tasks/\("a%2Fb#c")"), "https://api.example.test/v1/tasks/a%252Fb%23c")
        XCTAssertEqual(
            address("/v1/reports/pipeline?days=\("30&all=1")"),
            "https://api.example.test/v1/reports/pipeline?days=30%26all%3D1"
        )
    }

    func testAValueThatNamesNothingIsNeverSent() async throws {
        let api = client()
        for id in ["", ".", ".."] {
            do {
                _ = try await api.raw("POST", "/v1/conversations/\(id)/read")
                XCTFail("Sent a request for \(id.debugDescription)")
            } catch let error as ApiError {
                XCTAssertEqual(error.code, ApiErrorCode.notFound)
            }
        }
        let addresses = await recorder.addresses
        XCTAssertTrue(addresses.isEmpty)
    }
}
