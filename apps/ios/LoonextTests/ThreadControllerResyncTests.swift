import XCTest
@testable import Loonext

// MARK: - Canned transport + fixtures (file-scope, nonisolated)
//
// These are referenced from the `@Sendable` transport closure, which runs off
// the MainActor (on the `ApiClient` actor), so they must NOT be MainActor
// members — hence file scope rather than nesting inside the @MainActor case.

/// A canned HTTP transport: routes by URL path to fixed JSON, always 200.
private struct StubTransport: HTTPClient {
    let route: @Sendable (String) -> String

    func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        let path = request.url?.path ?? ""
        let body = Data(route(path).utf8)
        let url = request.url ?? URL(string: "https://api.loonext.com/v1")!
        let response = HTTPURLResponse(
            url: url,
            statusCode: 200,
            httpVersion: nil,
            headerFields: nil
        )!
        return (body, response)
    }
}

private let emptyPageJSON = #"{"data":[],"next_cursor":null}"#

private let contactJSON = #"""
{"id":"ct1","phone_e164":"+14155550134","name":"Ray","address":null,
 "notes":null,"consent_source":null,"consent_at":null,
 "consent_attested_by":null,"deleted_at":null,
 "created_at":"2026-07-01T00:00:00Z","updated_at":"2026-07-10T12:00:00Z"}
"""#

private func detailJSON(messageId: String) -> String {
    #"""
    {"id":"conv1","company_id":"c1","contact_id":"ct1","phone_number_id":"pn1",
     "status":"open","is_spam":false,
     "last_message_at":"2026-07-10T12:00:00Z",
     "created_at":"2026-07-01T00:00:00Z","updated_at":"2026-07-10T12:00:00Z",
     "contact":{"id":"ct1","name":"Ray","phone_e164":"+14155550134",
       "address":null,"notes":null,"consent_source":"inbound_sms",
       "consent_at":"2026-07-01T00:00:00Z","deleted_at":null},
     "messages":{"data":[
       {"id":"\#(messageId)","conversation_id":"conv1","direction":"inbound",
        "body":"Are you free Tuesday?","status":"received",
        "created_at":"2026-07-10T12:00:00Z"}
     ],"next_cursor":null}}
    """#
}

/// Routes the four reads `refreshAfterReconnect` performs: detail (carries the
/// message), events, pinned, contact. Path suffixes disambiguate the `/pinned`
/// and `/events` sub-resources from the bare conversation detail.
private func makeRoute(detailMessageId: String) -> @Sendable (String) -> String {
    { path in
        if path.hasSuffix("/events") || path.hasSuffix("/pinned") {
            return emptyPageJSON
        }
        if path.contains("/contacts/") {
            return contactJSON
        }
        return detailJSON(messageId: detailMessageId)
    }
}

/// A conversation that keeps what it is told, and remembers each change.
private final class ChangingConversation: HTTPClient, @unchecked Sendable {
    private let lock = NSLock()
    private var status = "open"
    private var assignee: String?
    private var sent: [[String: String?]] = []
    var changes: [[String: String?]] { lock.withLock { sent } }

    init(assignee: String? = nil) { self.assignee = assignee }

    func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        let url = request.url ?? URL(string: "https://api.loonext.com/v1")!
        let body = lock.withLock { () -> String in
            if request.httpMethod == "PATCH", let data = request.httpBody,
               let change = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] {
                sent.append(change.mapValues { $0 as? String })
                if let to = change["status"] as? String { status = to }
                if let to = change["assigned_user_id"] { assignee = to as? String }
            }
            let path = url.path
            if path.hasSuffix("/events") || path.hasSuffix("/pinned") { return emptyPageJSON }
            if path.contains("/contacts/") { return contactJSON }
            let whose = assignee.map { "\"\($0)\"" } ?? "null"
            return detailJSON(messageId: "m1").replacingOccurrences(
                of: #""status":"open","is_spam""#,
                with: #""status":"\#(status)","assigned_user_id":\#(whose),"is_spam""#
            )
        }
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: nil)!
        return (Data(body.utf8), response)
    }
}

// MARK: - Merge (scrollback-preservation) fixtures

/// Toggles whether page 1 carries the "missed" message yet — flipped by the
/// test between the initial load and the resync. Lock-guarded because the route
/// closure reads it from the `ApiClient` actor while the test writes it.
private final class RouteState: @unchecked Sendable {
    private let lock = NSLock()
    private var landed = false
    var missedLanded: Bool {
        get { lock.lock(); defer { lock.unlock() }; return landed }
        set { lock.lock(); landed = newValue; lock.unlock() }
    }
}

private func message(id: String, at: String, body: String) -> String {
    #"""
    {"id":"\#(id)","conversation_id":"conv1","direction":"inbound",
     "body":"\#(body)","status":"received","created_at":"\#(at)"}
    """#
}

/// Conversation detail with page 1 = [m-page1] (or [m-new, m-page1] once the
/// message has "landed"), and `next_cursor` set so older pages exist.
private func detailPageOneJSON(includeMissed: Bool) -> String {
    let newer = includeMissed
        ? message(id: "m-new", at: "2026-07-10T13:00:00Z", body: "Just landed") + ","
        : ""
    let pageOne = message(id: "m-page1", at: "2026-07-10T12:00:00Z", body: "Page one")
    return #"""
    {"id":"conv1","company_id":"c1","contact_id":"ct1","phone_number_id":"pn1",
     "status":"open","is_spam":false,
     "last_message_at":"2026-07-10T13:00:00Z",
     "created_at":"2026-07-01T00:00:00Z","updated_at":"2026-07-10T13:00:00Z",
     "contact":{"id":"ct1","name":"Ray","phone_e164":"+14155550134",
       "address":null,"notes":null,"consent_source":"inbound_sms",
       "consent_at":"2026-07-01T00:00:00Z","deleted_at":null},
     "messages":{"data":[\#(newer)\#(pageOne)],"next_cursor":"cursor1"}}
    """#
}

/// The older page `loadOlderMessages` fetches (end of history).
private func olderMessagesPageJSON() -> String {
    #"{"data":[\#(message(id: "m-older", at: "2026-07-09T12:00:00Z", body: "Older page"))],"next_cursor":null}"#
}

private func mergeRoute(_ state: RouteState) -> @Sendable (String) -> String {
    { path in
        if path.hasSuffix("/events") || path.hasSuffix("/pinned") {
            return emptyPageJSON
        }
        if path.contains("/contacts/") {
            return contactJSON
        }
        if path.hasSuffix("/messages") {
            return olderMessagesPageJSON()
        }
        return detailPageOneJSON(includeMissed: state.missedLanded)
    }
}

// MARK: - Tests

/// #215 Part A — the resync safety net. `refreshAfterReconnect` is the method
/// the scenePhase-`.active` foreground trigger (and the socket re-JOIN) calls;
/// it must pull fresh server state so a realtime frame that never reached the
/// controller (dropped/late/missed while blurred) is recovered without the user
/// navigating away. Driven through a canned transport — no live socket, no live
/// backend (JSON shapes mirror ModelDecodingTests).
@MainActor
final class ThreadControllerResyncTests: XCTestCase {
    private let companyId = "c1"
    private let conversationId = "conv1"

    /// A store that works on a host with no keychain — which is every CI run. #599.
    ///
    /// This used to be a plain `SessionStore()`, keychain-backed, and the simulator test
    /// host has no keychain: both tests below skipped on EVERY run, including the #215
    /// contract that a message the backend has, which no realtime event delivered, is
    /// recovered. `XCTSkipIf` reports as a pass, so the suite looked green while never
    /// executing the guarantee it was written for.
    private func seededStore() -> SessionStore {
        let store = SessionStore(storage: InMemorySessionStorage())
        // A far-future access token so `ApiClient` uses it directly — the auth
        // refresh path (a real network call) is never taken.
        store.save(Session(
            accessToken: "test-token",
            refreshToken: "test-refresh",
            expiresAt: Date().timeIntervalSince1970 + 3600,
            userId: "u1",
            email: "tester@loonext.test"
        ))
        return store
    }

    private func makeController(
        store: SessionStore,
        route: @escaping @Sendable (String) -> String = { _ in emptyPageJSON },
        transport: (any HTTPClient)? = nil,
        outbox: Outbox = Outbox(),
        requestOutboxFlush: @escaping () -> Void = {}
    ) -> ThreadController {
        let api = ApiClient(
            sessionStore: store,
            auth: SupabaseAuth(),
            transport: transport ?? StubTransport(route: route)
        )
        let meApi = MeApi(api: api)
        return ThreadController(
            repo: MessagingRepository(api: api),
            meApi: meApi,
            contacts: ContactMutations(
                api: api,
                multipart: MultipartClient(api: api, sessionStore: store)
            ),
            companyId: companyId,
            conversationId: conversationId,
            meUserId: "u1",
            tickTask: { _, _, _ in },
            outbox: outbox,
            requestOutboxFlush: requestOutboxFlush
        )
    }

    /// `refreshAfterReconnect` spawns an internal Task; poll its @Observable
    /// state until the effect lands (or a timeout).
    private func waitUntil(
        timeout: TimeInterval = 60,
        _ predicate: () -> Bool
    ) async -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if predicate() { return true }
            try? await Task.sleep(for: .milliseconds(20))
        }
        return predicate()
    }

    func testClosingOffersTheWayBackAndReopeningDoesNot() async throws {
        let server = ChangingConversation()
        let controller = makeController(store: seededStore(), transport: server)
        controller.start()
        let opened = await waitUntil { controller.conversation?.status == "open" }
        XCTAssertTrue(opened)

        controller.setStatus("closed")
        let offered = await waitUntil { controller.notice != nil }
        XCTAssertTrue(offered)
        let notice = try XCTUnwrap(controller.notice)
        XCTAssertEqual(notice.text, "Conversation closed")
        XCTAssertEqual(notice.actionLabel, "Undo")

        notice.action?()
        let back = await waitUntil { controller.conversation?.status == "open" }
        XCTAssertTrue(back)
        XCTAssertEqual(server.changes, [["status": "closed"], ["status": "open"]])
        XCTAssertEqual(controller.notice?.id, notice.id)
    }

    func testGivingItToSomebodyOffersTheWayBackToWhoeverHadIt() async throws {
        let server = ChangingConversation(assignee: "u2")
        let controller = makeController(store: seededStore(), transport: server)
        controller.start()
        let opened = await waitUntil { controller.conversation?.assigned_user_id == "u2" }
        XCTAssertTrue(opened)

        controller.setAssignee("u2")
        controller.setAssignee("u1")
        let offered = await waitUntil { controller.notice != nil }
        XCTAssertTrue(offered)
        XCTAssertEqual(controller.notice?.text, "Assigned to you")

        controller.notice?.action?()
        let back = await waitUntil { controller.conversation?.assigned_user_id == "u2" }
        XCTAssertTrue(back)
        XCTAssertEqual(server.changes, [["assigned_user_id": "u1"], ["assigned_user_id": "u2"]])
    }

    func testSendWritesTextPhotosAndRetryKeyBeforeStartingNetworkWork() throws {
        let session = seededStore()
        defer { session.clear() }
        let name = "controller-outbox-\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: name))
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        let outbox = Outbox(defaults: defaults, mediaRoot: root)
        defer { outbox.clear() }
        let photo = StagedPhoto(id: "photo", contentType: "image/jpeg", bytes: Data([1, 2, 3]), name: nil)
        var observed: [QueuedSend] = []
        let controller = makeController(store: session, route: { _ in emptyPageJSON }, outbox: outbox) {
            observed = Outbox(defaults: defaults, mediaRoot: root).all()
        }

        XCTAssertTrue(controller.sendText(body: "On my way", photos: [photo], templateId: "template", templateEdited: true))

        let saved = try XCTUnwrap(observed.first)
        XCTAssertEqual(observed.count, 1)
        XCTAssertEqual(saved.body, "On my way")
        XCTAssertFalse(saved.localId.isEmpty)
        XCTAssertEqual(saved.ownerUserId, "u1")
        XCTAssertEqual(saved.templateId, "template")
        XCTAssertEqual(saved.templateEdited, true)
        XCTAssertEqual(outbox.readMedia(saved.localId, try XCTUnwrap(saved.media.first)), photo.bytes)
    }

    /// The core #215 Part A contract: a message the backend has, that NO
    /// realtime event delivered to the controller, is recovered by
    /// `refreshAfterReconnect`.
    func testRefreshAfterReconnectRecoversAMessageNoEventDelivered() async throws {
        let store = seededStore()
        defer { store.clear() }
        // #599: an ASSERTION where a skip used to be. The seeding either worked or this
        // test cannot test anything, and the second of those has to be a failure — a
        // skip that reports as a pass is how this ran nowhere for as long as it existed.
        XCTAssertNotNil(store.current(), "the harness failed to seed a session")
        let recoveredId = "m-missed"
        let controller = makeController(
            store: store,
            route: makeRoute(detailMessageId: recoveredId)
        )

        // No realtime event is ever delivered — the frame was "dropped".
        XCTAssertFalse(
            controller.messages.contains { $0.id == recoveredId },
            "precondition: the missed message is absent before any resync"
        )

        controller.refreshAfterReconnect()

        let recovered = await waitUntil {
            controller.messages.contains { $0.id == recoveredId }
        }
        XCTAssertTrue(
            recovered,
            "refreshAfterReconnect must surface the message no realtime event delivered"
        )
        XCTAssertEqual(controller.conversation?.id, conversationId)
    }

    func testOutboundFrameShowsTheFiredTextAndClearsItsSchedule() async throws {
        let store = seededStore()
        defer { store.clear() }
        let state = RouteState()
        let controller = makeController(store: store, route: { path in
            if path == "/v1/scheduled-messages" {
                if state.missedLanded { return #"{"scheduled_messages":[]}"# }
                return #"""
                {"scheduled_messages":[{"id":"s1","conversation_id":"conv1","body":"On my way",
                  "send_at":"2026-07-10T13:00:00Z","clock_timezone":"America/Toronto","status":"pending"}]}
                """#
            }
            if path.hasSuffix("/messages") {
                return #"""
                {"data":[{"id":"fired","conversation_id":"conv1","direction":"outbound",
                  "body":"On my way","status":"delivered","created_at":"2026-07-10T13:00:00Z"}],"next_cursor":null}
                """#
            }
            return makeRoute(detailMessageId: "before-send")(path)
        })
        controller.start()
        let scheduleLoaded = await waitUntil { controller.scheduled.map(\.id) == ["s1"] }
        XCTAssertTrue(scheduleLoaded)

        state.missedLanded = true
        controller.onRealtime(RealtimeEvent(event: "message.created", payload: .object([
            "conversation_id": .string(conversationId),
            "message_id": .string("fired"),
            "direction": .string(MessageDirection.outbound),
        ])))

        let fired = await waitUntil {
            controller.scheduled.isEmpty && controller.messages.contains { $0.id == "fired" }
        }
        XCTAssertTrue(fired)
        XCTAssertEqual(controller.newInboundTick, 0)
    }

    /// The scrollback-preservation contract: `refreshAfterReconnect` is the
    /// frequent foreground-resync target, so it must MERGE a fresh page 1 (still
    /// healing a missed message) WITHOUT discarding the older pages the user
    /// scrolled back to. A page-1 *replace* would drop them on every foreground.
    func testRefreshAfterReconnectMergesKeepingScrolledBackPages() async throws {
        let store = seededStore()
        defer { store.clear() }
        XCTAssertNotNil(store.current(), "the harness failed to seed a session")
        let state = RouteState()
        let controller = makeController(store: store, route: mergeRoute(state))

        // Initial load: page 1 = [m-page1], older pages available.
        controller.start()
        let loadedPageOne = await waitUntil { controller.messages.contains { $0.id == "m-page1" } }
        XCTAssertTrue(loadedPageOne, "precondition: page 1 loaded")

        // The user scrolls back — an older page loads and stays.
        controller.loadOlderMessages()
        let loadedOlder = await waitUntil { controller.messages.contains { $0.id == "m-older" } }
        XCTAssertTrue(loadedOlder, "precondition: the scrolled-back page loaded")

        // A message lands that NO realtime event delivered, then the app
        // foregrounds → the resync fires.
        state.missedLanded = true
        controller.refreshAfterReconnect()

        // The resync heals the missed page-1 message...
        let healed = await waitUntil { controller.messages.contains { $0.id == "m-new" } }
        XCTAssertTrue(healed, "resync must surface the missed page-1 message")

        // ...WITHOUT dropping the scrolled-back page (merge, not replace). The
        // merge is one atomic assignment, so m-older is present the instant
        // m-new is.
        XCTAssertTrue(
            controller.messages.contains { $0.id == "m-older" },
            "merge must keep the scrolled-back page — a page-1 replace would drop it"
        )
        XCTAssertTrue(
            controller.messages.contains { $0.id == "m-page1" },
            "page 1 stays too"
        )
    }
}
