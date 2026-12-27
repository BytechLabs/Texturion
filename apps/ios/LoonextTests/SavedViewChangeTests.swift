import XCTest
@testable import Loonext

/// Refuses every write and answers every read with nothing.
private struct RefusingTransport: HTTPClient {
    let refuses: Bool

    func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        let isWrite = request.httpMethod != "GET"
        let isRefused = isWrite && refuses
        let body = isRefused
            ? #"{"error":{"code":"conflict","message":"Views are full."}}"#
            : isWrite ? #"{"surface":"conversations","view_id":"v1"}"# : #"{"data":[],"next_cursor":null}"#
        let response = HTTPURLResponse(
            url: request.url!, statusCode: isRefused ? 409 : 200, httpVersion: nil, headerFields: nil
        )!
        return (Data(body.utf8), response)
    }
}

/// A change to a saved view that doesn't go through says why.
@MainActor
final class SavedViewChangeTests: XCTestCase {
    private func inbox(refuses: Bool) -> InboxController {
        let store = SessionStore(storage: InMemorySessionStorage())
        store.save(Session(
            accessToken: "test-token", refreshToken: "test-refresh",
            expiresAt: Date().timeIntervalSince1970 + 3600, userId: "member", email: "tester@loonext.test"
        ))
        let api = ApiClient(sessionStore: store, auth: SupabaseAuth(), transport: RefusingTransport(refuses: refuses))
        return InboxController(api: api, companyId: "company", meUserId: "member")
    }

    private func wait(for condition: () -> Bool) async {
        for _ in 0 ..< 300 where !condition() { try? await Task.sleep(for: .milliseconds(20)) }
    }

    func testEveryChangeSaysWhy() async {
        let changes: [(InboxController) -> Void] = [
            { $0.renameView(id: "v1", name: "Today") },
            { $0.shareView(id: "v1", shared: true) },
            { $0.deleteView(id: "v1") },
            { $0.setDefaultView("v1") },
        ]
        for change in changes {
            let inbox = inbox(refuses: true)
            change(inbox)
            await wait { inbox.notice != nil }
            XCTAssertEqual(inbox.notice?.text, "Views are full.")
            XCTAssertNil(inbox.defaultViewId)
        }
    }

    func testTheDefaultChangesOnceItIsSaved() async {
        let inbox = inbox(refuses: false)
        inbox.setDefaultView("v1")
        await wait { inbox.defaultViewId != nil }
        XCTAssertEqual(inbox.defaultViewId, "v1")
        XCTAssertNil(inbox.notice)
    }
}
