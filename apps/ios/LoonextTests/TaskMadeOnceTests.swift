import Foundation
import XCTest
@testable import Loonext

/// Gives the next of `answers` to each new task, and keeps the key it came with. Nil is no answer at all.
private actor NewTaskServer: HTTPClient {
    private var answers: [(status: Int, body: String)?]
    private(set) var keys: [String?] = []

    init(_ answers: [(status: Int, body: String)?]) { self.answers = answers }

    func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        keys.append(request.value(forHTTPHeaderField: "Idempotency-Key"))
        guard let answer = answers.removeFirst() else { throw URLError(.networkConnectionLost) }
        let response = HTTPURLResponse(
            url: request.url!, statusCode: answer.status, httpVersion: nil, headerFields: nil
        )!
        return (Data(answer.body.utf8), response)
    }
}

/// Create pressed again after an answer that never came is the same press.
@MainActor
final class TaskMadeOnceTests: XCTestCase {
    private let made = (status: 201, body: #"{"id":"t1","title":"Fix the sink","updated_at":"2026-12-27T10:00:00Z"}"#)
    private let used = (status: 409, body: #"{"error":{"code":"conflict","message":"Used."}}"#)

    /// Presses Create once for each title, in one open form, and gives the key each press carried.
    private func keys(for titles: [String], answers: [(status: Int, body: String)?]) async throws -> [String] {
        let server = NewTaskServer(answers)
        let tasks = TaskMutations(api: ApiClient(sessionStore: signedInStore(), auth: SupabaseAuth(), transport: server))
        let key = NewTaskKey()
        for title in titles {
            _ = try? await tasks.create(companyId: "c1", body: ["title": .string(title)], key: key)
        }
        return try await server.keys.map { try XCTUnwrap($0) }
    }

    func testTheKeyIsKeptUntilTheTaskIsMade() async throws {
        let sent = try await keys(for: ["Fix the sink", "Fix the sink", "Fix the sink"], answers: [nil, made, made])
        XCTAssertEqual(sent.count, 3)
        XCTAssertEqual(sent[0], sent[1])
        XCTAssertNotEqual(sent[1], sent[2])
    }

    func testAnotherTaskAndAKeyTurnedDownStartANewOne() async throws {
        let sent = try await keys(for: ["Fix the sink", "Fix the tap", "Fix the tap"], answers: [nil, used, made])
        XCTAssertEqual(Set(sent).count, 3)
    }
}
