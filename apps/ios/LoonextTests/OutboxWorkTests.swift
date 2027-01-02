import SwiftUI
import XCTest

@testable import Loonext

/// A server the test can put out of reach, or have refuse one thing.
private actor PatchyServer: HTTPClient {
    struct Seen: Sendable {
        let path: String
        let body: String
        let key: String?
    }

    enum Answer: Sendable {
        case ok, dropped
        case refused(Int, String)
    }

    private(set) var seen: [Seen] = []
    private var answer: @Sendable (Seen, Int) -> Answer = { _, _ in .ok }

    var uploads: [Seen] { seen.filter { $0.path == "/v1/attachments" } }

    /// `answer` is given each request and how many came before it to the same place.
    func set(_ answer: @escaping @Sendable (Seen, Int) -> Answer) {
        self.answer = answer
    }

    func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        let url = try XCTUnwrap(request.url)
        let now = Seen(
            path: url.path,
            body: String(decoding: request.httpBody ?? Data(), as: UTF8.self),
            key: request.value(forHTTPHeaderField: "Idempotency-Key")
        )
        let earlier = seen.filter { $0.path == now.path }.count
        switch answer(now, earlier) {
        case .dropped:
            throw URLError(.notConnectedToInternet)
        case .refused(let status, let code):
            seen.append(now)
            return try reply(url, status, #"{"error":{"code":"\#(code)","message":"No."}}"#)
        case .ok:
            seen.append(now)
            return try reply(url, 200, words(for: now.path))
        }
    }

    private func reply(_ url: URL, _ status: Int, _ body: String) throws -> (Data, URLResponse) {
        let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: nil)
        return (Data(body.utf8), try XCTUnwrap(response))
    }

    private func words(for path: String) -> String {
        if path.hasSuffix("/notes") {
            return #"""
            {"id":"n1","conversation_id":"cv1","direction":"note","body":"Done","created_at":"2026-12-25T10:00:00Z"}
            """#
        }
        if path.hasSuffix("/comments") {
            return #"""
            {"kind":"comment","id":"k1","body":"Done","created_at":"2026-12-25T10:00:00Z","attachments":[]}
            """#
        }
        if path == "/v1/attachments" {
            return #"{"id":"a1","owner_type":"note","owner_id":"n1","created_at":"2026-12-25T10:00:00Z"}"#
        }
        if path == "/v1/conversations" {
            return #"""
            {"conversation":{"id":"c9","company_id":"c1","contact_id":"p9","phone_number_id":"n1","status":"open",
            "is_spam":false,"last_message_at":"2026-12-25T12:00:00Z","created_at":"2026-12-25T12:00:00Z",
            "updated_at":"2026-12-25T12:00:00Z"}}
            """#
        }
        if path == "/v1/tasks" {
            return #"{"id":"t9","title":"Order the valve","updated_at":"2026-12-25T12:00:00Z"}"#
        }
        return "{}"
    }
}

/// D226: ticks and notes made with no signal are kept, and go once there is one.
@MainActor
final class OutboxWorkTests: XCTestCase {
    private var folder = FileManager.default.temporaryDirectory
    private var server = PatchyServer()
    private var store = Outbox()
    private var outbox: OutboxCoordinator!

    override func setUp() async throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        server = PatchyServer()
        store = Outbox(
            defaults: try XCTUnwrap(UserDefaults(suiteName: folder.lastPathComponent)),
            mediaRoot: folder.appendingPathComponent("Outbox", isDirectory: true)
        )
        let session = signedInStore()
        let api = ApiClient(sessionStore: session, auth: SupabaseAuth(), transport: server)
        outbox = OutboxCoordinator(
            store: store,
            repository: MessagingRepository(api: api),
            tasks: TaskMutations(api: api),
            files: MultipartClient(api: api, sessionStore: session, transport: server),
            sessionStore: session
        )
    }

    override func tearDown() async throws {
        UserDefaults.standard.removePersistentDomain(forName: folder.lastPathComponent)
        try? FileManager.default.removeItem(at: folder)
    }

    private func note(conversationId: String = "cv1", createdAt: String = "2026-12-25T10:00:00Z") -> QueuedSend {
        QueuedSend(
            localId: "note-1",
            companyId: "c1",
            conversationId: conversationId,
            body: "Done",
            createdAt: createdAt,
            ownerUserId: "u1",
            kind: .note,
            taskId: "t1"
        )
    }

    private func files(_ names: String...) throws -> [OutboxMediaBytes] {
        try names.map { name in
            let file = folder.appendingPathComponent(name)
            try Data(name.utf8).write(to: file)
            return OutboxMediaBytes(contentType: "text/plain", file: file, name: name)
        }
    }

    func testATickMadeWithNoSignalIsKeptAndSentWhenThereIsOne() async throws {
        await server.set { _, _ in .dropped }
        try await outbox.setTaskDone(companyId: "c1", taskId: "t1", messageId: "m1", done: true)
        XCTAssertEqual(store.savedTicks(of: "u1").map(\.taskId), ["t1"])

        await server.set { _, _ in .ok }
        await outbox.flush(.done)
        let paths = await server.seen.map(\.path)
        XCTAssertEqual(paths, ["/v1/messages/m1"])
        XCTAssertTrue(store.all().isEmpty)
    }

    func testAChecklistChangedWithNoSignalGoesInOrderWhenThereIsOne() async throws {
        await server.set { _, _ in .dropped }
        let line = ChecklistLine(id: "l1", text: "Mop")
        try await outbox.changeChecklist(companyId: "c1", taskId: "t1", change: ChecklistChange(add: [line]))
        try await outbox.changeChecklist(companyId: "c1", taskId: "t1", change: ChecklistChange(id: "l1", done: true))
        try await outbox.changeChecklist(companyId: "c1", taskId: "t1", change: ChecklistChange(remove: "l1"))
        XCTAssertEqual(store.savedTicks(of: "u1").compactMap(\.checklist).count, 3)

        await server.set { _, _ in .ok }
        await outbox.flush(.checklist)
        let sent = await server.seen
        let list = "/v1/tasks/t1/checklist"
        XCTAssertEqual(sent.map(\.path), [list, "\(list)/l1", "\(list)/l1"])
        XCTAssertEqual(sent[1].body, #"{"done":true}"#)
        XCTAssertTrue(store.all().isEmpty)
    }

    func testOnlyTheLastAnswerForATaskIsSent() async throws {
        await server.set { _, _ in .dropped }
        try await outbox.setTaskDone(companyId: "c1", taskId: "t1", messageId: nil, done: true)
        try await outbox.setTaskDone(companyId: "c1", taskId: "t1", messageId: nil, done: false)
        await server.set { _, _ in .ok }
        await outbox.flush(.done)
        let bodies = await server.seen.map(\.body)
        XCTAssertEqual(bodies, [#"{"done":false}"#])
    }

    func testATickTheServerRefusesSaysSoToWhoeverIsLooking() async {
        await server.set { _, _ in .refused(403, "forbidden") }
        do {
            try await outbox.setTaskDone(companyId: "c1", taskId: "t1", messageId: nil, done: true)
            XCTFail("the refusal has to reach the screen")
        } catch {
            XCTAssertEqual((error as? ApiError)?.code, "forbidden")
        }
        XCTAssertTrue(store.all().isEmpty)
    }

    func testANoteGoesOnceWithItsFilesPickingUpWhereTheSignalDropped() async throws {
        XCTAssertTrue(store.enqueue(note(), media: try files("one.txt", "two.txt")))
        await server.set { seen, earlier in seen.path == "/v1/attachments" && earlier == 1 ? .dropped : .ok }
        await outbox.flush(.note)
        let left = try XCTUnwrap(store.all().first)
        XCTAssertEqual(left.savedNoteId, "n1")
        XCTAssertEqual(left.media.map(\.name), ["two.txt"])

        await server.set { _, _ in .ok }
        await outbox.flush(.note)
        XCTAssertTrue(store.all().isEmpty)
        let seen = await server.seen
        XCTAssertEqual(seen.filter { $0.path.hasSuffix("/notes") }.map(\.key), ["note-1"])
        XCTAssertEqual(seen.last?.body.contains("two.txt"), true)
    }

    func testOneFileTheServerWillNotTakeDoesNotHoldBackTheOthers() async throws {
        XCTAssertTrue(store.enqueue(note(), media: try files("bad.txt", "good.txt")))
        await server.set { seen, _ in seen.body.contains("bad.txt") ? .refused(422, "validation_failed") : .ok }
        await outbox.flush(.note)
        let left = try XCTUnwrap(store.all().first)
        XCTAssertEqual(left.media.map(\.name), ["bad.txt"])
        XCTAssertTrue(left.blocked)
        let uploads = await server.uploads.count
        XCTAssertEqual(uploads, 2)
    }

    func testANoteOnATaskWithNoConversationIsACommentUnderItsOwnId() async throws {
        XCTAssertTrue(store.enqueue(note(conversationId: ""), media: try files("one.txt")))
        await outbox.flush(.note)
        let seen = await server.seen
        XCTAssertEqual(seen.first?.path, "/v1/tasks/t1/comments")
        XCTAssertEqual(seen.first?.key, "note-1")
        XCTAssertEqual(seen.last?.body.contains("task_comment"), true)
    }

    func testAWeekWithoutASignalDoesNotMakeANoteStale() async {
        XCTAssertTrue(store.enqueue(note(createdAt: "2020-01-01T00:00:00Z"), media: []))
        await outbox.flush(.note)
        XCTAssertTrue(store.all().isEmpty)
    }

    func testAKeptFileOutlivesThePickedCopy() throws {
        let picked = try files("site.jpg")
        XCTAssertTrue(store.enqueue(note(), media: picked))
        try FileManager.default.removeItem(at: XCTUnwrap(picked.first?.file))
        let row = try XCTUnwrap(store.all().first)
        XCTAssertEqual(store.readMedia(row.localId, try XCTUnwrap(row.media.first)), Data("site.jpg".utf8))
    }

    func testAChecklistInBothThemes() async throws {
        let lines = [
            ChecklistLine(id: "l1", text: "Shut off the water", done: true),
            ChecklistLine(id: "l2", text: "Swap the valve under the kitchen sink and check it for drips"),
            ChecklistLine(id: "l3", text: "Take the old one away"),
        ]
        try await keepPictures("a checklist on a task", height: 360) { _ in
            VStack(alignment: .leading, spacing: 24) {
                TaskChecklist(lines: lines, isReadOnly: false, onChange: { _ in }, onRemove: { _ in })
                ChecklistProgress(lines: lines).font(.golos(13))
                Spacer()
            }
            .padding(16)
            .background(BrandColor.canvas)
        }
    }

    func testWaitingNotesInBothThemes() async throws {
        var waiting = note()
        waiting.media = [QueuedMedia(fileName: "0.bin", contentType: "image/jpeg", name: "after.jpg")]
        waiting.lastError = "No signal"
        var refused = note()
        refused.lastError = "This task was deleted."
        refused.blocked = true
        let rows = [waiting, refused]
        try await keepPictures("notes waiting for a signal", height: 420) { _ in
            VStack(spacing: 8) {
                ForEach(rows.indices, id: \.self) { index in
                    PendingBubble(
                        pending: PendingSend(
                            localId: "note-1", body: "Done", mediaCount: rows[index].media.count,
                            createdAt: "2026-12-25T10:00:00Z", idempotencyKey: "note-1",
                            note: WaitingNote(rows[index])
                        )
                    )
                }
                Spacer()
            }
            .padding(.top, 16)
            .background(BrandColor.talk)
        }
    }

    // MARK: - A first text and a new task (D351)

    private func sendFirst(at time: String? = nil, confirmed: Bool? = nil) async throws -> ComposeResult? {
        try await outbox.sendFirstText(
            companyId: "c1",
            text: ComposeBody(
                contact_id: nil, phone_e164: "+14165550142", phone_number_id: "n1", body: "Hi, it's Sam.",
                quiet_hours_confirmed: confirmed, media: nil, send_at: time
            ),
            to: "Maria Alvarez",
            photos: [OutboxMediaBytes(contentType: "image/jpeg", bytes: Data([1, 2]))],
            idempotencyKey: "k1"
        )
    }

    private func makeTask() async throws -> TaskRowPatch? {
        try await outbox.createTask(
            companyId: "c1", title: "Order the valve",
            task: KeptTask(body: ["title": "Order the valve"], newTags: ["parts"]), idempotencyKey: "k2"
        )
    }

    private func lastText() async throws -> ComposeBody {
        let sent = await server.seen.last
        return try JSONDecoder().decode(ComposeBody.self, from: Data(try XCTUnwrap(sent).body.utf8))
    }

    func testAFirstTextWithNoSignalIsKeptWithItsPhotoAndGoesOnceThereIsOne() async throws {
        await server.set { _, _ in .dropped }
        let answer = try await sendFirst()
        XCTAssertNil(answer)
        XCTAssertEqual(store.waitingStarts(.firstText, companyId: "c1", userId: "u1").map(\.title), ["Maria Alvarez"])

        // The old words must not go out while somebody is changing them.
        outbox.hold("k1")
        await server.set { _, _ in .ok }
        await outbox.flush(.firstText)
        let sentMeanwhile = await server.seen.count
        XCTAssertEqual(sentMeanwhile, 0)
        outbox.changeWords("k1", to: "Hi, it's Sam from Brightside.")
        outbox.letGo("k1")
        await outbox.flush(.firstText)
        let sent = await server.seen
        XCTAssertEqual(sent.map(\.path), ["/v1/conversations"])
        XCTAssertEqual(sent.map(\.key), ["k1"])
        let text = try await lastText()
        XCTAssertEqual(text.body, "Hi, it's Sam from Brightside.")
        XCTAssertEqual(text.media?.map(\.base64), ["AQI="])
        XCTAssertEqual(text.phone_e164, "+14165550142")
        XCTAssertTrue(store.all().isEmpty)
    }

    func testAFirstTextIsAnsweredAtOnceAndOneTurnedDownIsNotKept() async throws {
        let answer = try await sendFirst()
        XCTAssertEqual(answer?.conversation.id, "c9")

        await server.set { _, _ in .refused(403, "forbidden") }
        do {
            _ = try await sendFirst()
            XCTFail("the refusal has to reach the form")
        } catch {
            XCTAssertEqual((error as? ApiError)?.code, "forbidden")
        }
        XCTAssertTrue(store.all().isEmpty)
    }

    /// Waits for the row to be gone, since asking again goes by itself.
    private func sendAgain() async throws {
        await server.set { _, _ in .ok }
        outbox.retry("k1")
        await outbox.flush(.firstText)
        XCTAssertTrue(store.all().isEmpty)
    }

    func testOneThatWouldArriveAtNightWaitsForAYesAndSendingItAgainIsThatYes() async throws {
        await server.set { _, _ in .dropped }
        _ = try await sendFirst()
        await server.set { _, _ in .refused(409, "quiet_hours_confirmation_required") }
        await outbox.flush(.firstText)
        let kept = try XCTUnwrap(store.all().first)
        XCTAssertTrue(kept.blocked)
        XCTAssertEqual(kept.asksAboutNight, true)

        try await sendAgain()
        let text = try await lastText()
        XCTAssertEqual(text.quiet_hours_confirmed, true)
    }

    func testOneWhoseTimeWentByGoesAtOnceWhenItIsSentAgain() async throws {
        await server.set { _, _ in .dropped }
        _ = try await sendFirst(at: "2026-12-26T09:00:00Z", confirmed: true)
        await server.set { _, _ in .refused(422, "validation_failed") }
        await outbox.flush(.firstText)

        try await sendAgain()
        let text = try await lastText()
        XCTAssertNil(text.send_at)
        XCTAssertNil(text.quiet_hours_confirmed)
    }

    func testANewTaskWithNoSignalIsMadeLaterWithItsNewTagEvenAfterARefusal() async throws {
        await server.set { _, _ in .dropped }
        let answer = try await makeTask()
        XCTAssertNil(answer)
        await server.set { _, _ in .refused(403, "forbidden") }
        await outbox.flush(.task)
        XCTAssertEqual(store.all().first?.blocked, true)

        outbox.changeWords("k2", to: "Order\ntwo valves")
        await server.set { _, _ in .ok }
        outbox.retry("k2")
        await outbox.flush(.task)
        let sent = await server.seen.dropFirst()
        XCTAssertEqual(sent.map(\.path), ["/v1/tasks", "/v1/tasks/t9/tags"])
        XCTAssertEqual(sent.first?.key, "k2")
        XCTAssertEqual(sent.first?.body, #"{"title":"Order two valves"}"#)
        XCTAssertTrue(store.all().isEmpty)
    }

    func testATaskMadeWithASignalIsAnsweredAtOnceAndItsFormAddsTheNewTag() async throws {
        let made = try await makeTask()
        XCTAssertEqual(made?.id, "t9")
        let paths = await server.seen.map(\.path)
        XCTAssertEqual(paths, ["/v1/tasks"])
        XCTAssertTrue(store.all().isEmpty)
    }
}
