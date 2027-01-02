import SwiftUI
import XCTest

@testable import Loonext

/// Files on a saved note and on a task: which can go, and what happens when one does.
@MainActor
final class NoteFilesTests: XCTestCase {
    private let note = """
    {"id":"n1","conversation_id":"conv1","direction":"note","body":"Spec sheet for the new heater.",\
    "created_at":"2026-07-10T12:00:00Z","attachments":[\
    {"id":"f1","content_type":"application/pdf","size_bytes":193000,"file_name":"heater-spec.pdf"},\
    {"id":"f2","content_type":"audio/mp4","size_bytes":88000,"file_name":"walkthrough.m4a"},\
    {"id":"f3","content_type":"video/mp4","size_bytes":9100000,"file_name":"video.mp4"}]}
    """

    private var thread: [String: String] {
        [
            "GET /v1/conversations/conv1": """
            {"id":"conv1","company_id":"c1","contact_id":"ct1","phone_number_id":"pn1",\
            "status":"open","is_spam":false,"last_message_at":"2026-07-10T12:00:00Z",\
            "created_at":"2026-07-01T00:00:00Z","updated_at":"2026-07-10T12:00:00Z",\
            "contact":{"id":"ct1","name":"Ray","phone_e164":"+14155550134","address":null,"notes":null,\
            "consent_source":"inbound_sms","consent_at":"2026-07-01T00:00:00Z","deleted_at":null},\
            "messages":{"data":[\(note)],"next_cursor":null}}
            """,
        ]
    }

    func testADeletedFileLeavesItsNoteAndTheNoteKeepsTheOthers() async throws {
        let controller = try await openThread(thread.merging(["DELETE /v1/attachments/f1": ""]) { $1 })
        await controller.deleteFile("f1")
        XCTAssertEqual(controller.messages.first?.attachments.map(\.id), ["f2", "f3"])
    }

    func testAFileThatCouldNotBeDeletedStaysOnItsNote() async throws {
        let controller = try await openThread(thread)
        await controller.deleteFile("f1")
        XCTAssertEqual(controller.messages.first?.attachments.map(\.id), ["f1", "f2", "f3"])
    }

    func testANotesFilesInBothThemes() async throws {
        let message = try JSONDecoder().decode(Message.self, from: Data(note.utf8))
        try await keepPictures("note files", height: 370) { _ in
            VStack(spacing: 0) {
                MessageBubble(
                    message: message,
                    authorName: "Sam Okafor",
                    onOpenFile: { _ in },
                    mintAttachmentUrl: { _, _ in "https://files.example/walkthrough.m4a" },
                    actions: MessageBubbleActions(
                        onToggleDone: {},
                        onTogglePin: {},
                        onRetry: {},
                        onMakeTask: {},
                        onCopied: {},
                        onOpenTask: { _ in },
                        onAddFiles: { _ in },
                        onDeleteFile: { _ in }
                    ),
                    isGettingFiles: true
                )
                Spacer()
            }
            .padding(.top, 16)
            .background(BrandColor.talk)
        }
    }

    /// D343: a video in a note and on a task, one that is being made smaller, and a photo picked with it.
    func testAVideoInBothThemes() async throws {
        let still = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).jpg")
        let size = CGSize(width: 640, height: 480)
        let pump = UIGraphicsImageRenderer(size: size).jpegData(withCompressionQuality: 0.9) { context in
            UIColor(red: 0.45, green: 0.5, blue: 0.52, alpha: 1).setFill()
            context.fill(CGRect(origin: .zero, size: size))
            UIColor(red: 0.22, green: 0.3, blue: 0.36, alpha: 1).setFill()
            context.fill(CGRect(x: 180, y: 130, width: 280, height: 260))
            UIColor(red: 0.72, green: 0.42, blue: 0.24, alpha: 1).setFill()
            context.fill(CGRect(x: 0, y: 230, width: 180, height: 44))
        }
        try pump.write(to: still)
        defer { try? FileManager.default.removeItem(at: still) }
        let message = try JSONDecoder().decode(Message.self, from: Data("""
        {"id":"n2","conversation_id":"conv1","direction":"note","body":"Listen to the pump.","created_at":"2026-07-10T12:00:00Z",\
        "attachments":[{"id":"f4","content_type":"video/mp4","size_bytes":9100000,"file_name":"video.mp4","has_preview":true}]}
        """.utf8))
        let filmed = TaskAttachmentItem(
            id: "f4", source: "note", kind: "file", file_name: "video.mp4", content_type: "video/mp4",
            size_bytes: 9_100_000, created_at: "2026-12-21T10:00:00Z", has_preview: true
        )
        let photo = StagedFile(id: "s1", localURL: still, name: "photo.jpg", contentType: "image/jpeg", sizeBytes: 90_000)
        try await keepPictures(
            "note with a video", height: 560, answers: ["GET /v1/attachments/f4/url": #"{"url":"\#(still.absoluteString)","expires_at":"2027-01-01T00:00:00Z"}"#],
            settle: .seconds(1)
        ) { server in
            VStack(alignment: .leading, spacing: 0) {
                MessageBubble(
                    message: message,
                    authorName: "Sam Okafor",
                    onOpenFile: { _ in },
                    mintAttachmentUrl: { _, _ in still.absoluteString },
                    actions: MessageBubbleActions(
                        onToggleDone: {},
                        onTogglePin: {},
                        onRetry: {},
                        onMakeTask: {},
                        onCopied: {},
                        onOpenTask: { _ in },
                        onAddFiles: { _ in },
                        onDeleteFile: { _ in }
                    )
                )
                TaskFileRow(
                    files: [filmed],
                    mutations: TaskMutations(api: AppGraph(sessionStore: signedInStore(), transport: server).api),
                    companyId: "c1",
                    onError: { _ in }
                )
                .padding(16)
                Spacer()
                FileChipsRow(files: [photo], onRemove: { _ in })
                PreparingVideoChip {}.padding(.leading, 16)
            }
            .padding(.vertical, 16)
            .background(BrandColor.talk)
        }
    }

    func testATasksFilesInBothThemes() async throws {
        let added = TaskAttachmentItem(
            id: "f1", source: "note", kind: "file", file_name: "permit.pdf",
            content_type: "application/pdf", size_bytes: 193_000, created_at: "2026-12-21T10:00:00Z"
        )
        let texted = TaskAttachmentItem(
            id: "f2", source: "mms", kind: "file", file_name: "contract.pdf",
            content_type: "application/pdf", size_bytes: 88_000, created_at: "2026-12-20T10:00:00Z"
        )
        try await keepPictures("task files", height: 140) { server in
            let graph = AppGraph(sessionStore: signedInStore(), transport: server)
            VStack(spacing: 0) {
                TaskFileRow(
                    files: [added, texted],
                    mutations: TaskMutations(api: graph.api),
                    companyId: "c1",
                    onError: { _ in }
                )
                Spacer()
            }
            .padding(16)
            .background(BrandColor.canvas)
        }
    }

    private func openThread(_ answers: [String: String]) async throws -> ThreadController {
        let store = signedInStore()
        let api = ApiClient(sessionStore: store, auth: SupabaseAuth(), transport: AnsweringServer(answers))
        let meApi = MeApi(api: api)
        let controller = ThreadController(
            repo: MessagingRepository(api: api),
            meApi: meApi,
            contacts: ContactMutations(api: api, multipart: MultipartClient(api: api, sessionStore: store)),
            companyId: "c1",
            conversationId: "conv1",
            meUserId: "u1",
            tickTask: { _, _, _ in }
        )
        controller.refreshAfterReconnect()
        for _ in 0..<200 where controller.messages.isEmpty {
            try await Task.sleep(for: .milliseconds(20))
        }
        XCTAssertEqual(controller.messages.count, 1)
        return controller
    }
}
