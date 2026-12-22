import XCTest

@testable import Loonext

final class SettingsAuthClientEnrolTests: XCTestCase {
    private final class Recorder: HTTPClient, @unchecked Sendable {
        private let lock = NSLock()
        private var recorded: [String] = []

        var sent: [String] { lock.withLock { recorded } }

        func data(for request: URLRequest) async throws -> (Data, URLResponse) {
            let line = "\(request.httpMethod ?? "") \(request.url?.path ?? "")"
            lock.withLock { recorded.append(line) }
            let body = line == "GET /auth/v1/user"
                ? #"{"factors":[{"id":"unfinished","status":"unverified"},{"id":"in-use","status":"verified"}]}"#
                : #"{"id":"fresh"}"#
            let response = HTTPURLResponse(
                url: request.url ?? URL(string: "https://example.invalid")!,
                statusCode: 200,
                httpVersion: nil,
                headerFields: nil
            )!
            return (Data(body.utf8), response)
        }
    }

    func testStartingSetupAgainRemovesTheOneThatWasNeverFinished() async throws {
        let transport = Recorder()
        let client = SettingsAuthClient(
            supabaseURL: URL(string: "https://auth.invalid")!,
            publishableKey: "test-key",
            transport: transport
        )

        _ = try await client.enrollTotp(accessToken: "session", friendlyName: "Loonext")

        XCTAssertEqual(transport.sent, [
            "GET /auth/v1/user",
            "DELETE /auth/v1/factors/unfinished",
            "POST /auth/v1/factors",
        ])
    }
}
