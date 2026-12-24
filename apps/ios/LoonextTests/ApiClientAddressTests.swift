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

final class ApiClientAddressTests: XCTestCase {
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
}
