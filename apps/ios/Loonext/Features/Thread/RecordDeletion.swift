import Foundation

/// #691 — what the Trash can hold, spelled the way `POST /v1/trash/restore`
/// names it.
enum TrashKind: String, Sendable {
    case message
    case conversation
    case call
    case voicemail
    case contact
    case file
    case task
}

struct TrashLinkedTask: Codable, Identifiable, Sendable {
    let id: String
    let number: Int
    let trashed: Bool
    /// Nil from an API that only sends the number.
    var title: String?
}

private struct TrashSourceTasks: Decodable, Sendable {
    let linked_tasks: [TrashLinkedTask]
}

private struct DeletedConversations: Decodable, Sendable {
    let deleted: [String]
}

struct RestoredRecord: Decodable, Sendable {
    var scheduled_missed: Int?
    /// The texts telling customers that their visit is back on.
    var offers: [TextOffer]?

    func notice(locale: String?, fallback: String) -> String {
        let count = scheduled_missed ?? 0
        switch count {
        case 0: return AppStrings.translate(locale, fallback)
        case 1: return AppStrings.translate(locale, "trash.restoredOneMissed")
        default: return AppStrings.translate(locale, "trash.restoredManyMissed", ["count": String(count)])
        }
    }
}

/// The delete and restore calls for messages, conversations, calls and
/// voicemails, and the restore of a task. A delete moves the record to the workspace Trash for 30 days;
/// restore is what an Undo calls. The Trash screen (#735) restores and purges
/// through `TrashModel`.
struct RecordDeletionRepository: Sendable {
    /// The most conversations the server deletes in one request.
    private static let deleteLimit = 100
    private static let restoresAtOnce = 5

    let api: ApiClient

    func deleteMessage(companyId: String, messageId: String, includeTasks: Bool = false) async throws {
        try await deleteSource("/v1/messages/\(messageId)", companyId: companyId, includeTasks: includeTasks)
    }

    func deleteConversation(companyId: String, conversationId: String) async throws {
        try await api.delete("/v1/conversations/\(conversationId)", companyId: companyId)
    }

    /// The ids that went: one on a hidden number, or already gone, is left out.
    func deleteConversations(companyId: String, ids: [String]) async throws -> [String] {
        var deleted: [String] = []
        for start in stride(from: 0, to: ids.count, by: Self.deleteLimit) {
            let chunk = ids[start..<min(start + Self.deleteLimit, ids.count)]
            let answer: DeletedConversations = try await api.post(
                "/v1/conversations/delete",
                body: JSONValue.object(["ids": .array(chunk.map { .string($0) })]),
                companyId: companyId
            )
            deleted += answer.deleted
        }
        return deleted
    }

    /// `callId` is the call log row's own `id`, not its `call_session_id`.
    func deleteCall(companyId: String, callId: String, includeTasks: Bool = false) async throws {
        try await deleteSource("/v1/calls/\(callId)", companyId: companyId, includeTasks: includeTasks)
    }

    func sourceTasks(companyId: String, kind: TrashKind, id: String) async throws -> [TrashLinkedTask] {
        let preview: TrashSourceTasks = try await api.get(
            "/v1/trash/source-tasks/\(kind.rawValue)/\(id)", companyId: companyId
        )
        return preview.linked_tasks
    }

    private func deleteSource(_ path: ApiPath, companyId: String, includeTasks: Bool) async throws {
        _ = try await api.raw("DELETE", path,
            query: includeTasks ? ["include_tasks": "true"] : [:], companyId: companyId)
    }

    /// The voicemail alone; the call row stays in the log.
    func deleteVoicemail(companyId: String, callId: String) async throws {
        try await api.delete("/v1/calls/\(callId)/voicemail", companyId: companyId)
    }

    /// 409 when the record's conversation is still in the Trash.
    @discardableResult
    func restore(companyId: String, kind: TrashKind, id: String) async throws -> RestoredRecord {
        try await api.post(
            "/v1/trash/restore",
            body: JSONValue.object([
                "kind": .string(kind.rawValue),
                "id": .string(id),
            ]),
            companyId: companyId
        )
    }

    /// Several at a time, so that undoing a page of tasks doesn't take a minute.
    func restoreTasks(companyId: String, ids: [String]) async throws -> RestoredRecord {
        var answer = RestoredRecord()
        for start in stride(from: 0, to: ids.count, by: Self.restoresAtOnce) {
            let chunk = ids[start..<min(start + Self.restoresAtOnce, ids.count)]
            try await withThrowingTaskGroup(of: RestoredRecord.self) { group in
                for id in chunk {
                    group.addTask { try await restore(companyId: companyId, kind: .task, id: id) }
                }
                for try await restored in group {
                    answer.scheduled_missed = (answer.scheduled_missed ?? 0) + (restored.scheduled_missed ?? 0)
                    answer.offers = (answer.offers ?? []) + (restored.offers ?? [])
                }
            }
        }
        return answer
    }
}

/// The decisions around deleting, kept pure so they can be tested without a
/// view: who may, which messages need a confirmation, and which sentence each
/// outcome says.
enum RecordDeletion {
    /// Deleting is its own capability, held by admins and owners. Members never
    /// see the control; the server refuses them with a 403 regardless.
    static func canDelete(role: String?) -> Bool {
        MemberRole.has(role, Capability.recordsDelete)
    }

    /// A file may be deleted by whoever added it, or whoever may delete records.
    /// The server checks the same.
    static func canDeleteFile(role: String?, meUserId: String, uploadedBy: String?) -> Bool {
        canDelete(role: role)
            || (uploadedBy == meUserId && MemberRole.has(role, Capability.conversationsNote))
    }

    /// A text the carrier has taken. Deleting it removes it from Loonext only,
    /// so it is the one message that gets a confirmation saying the customer
    /// still has it. A failed or queued send never reached them.
    static func isSentText(_ message: Message) -> Bool {
        message.direction == MessageDirection.outbound
            && (message.status == MessageStatus.sent
                || message.status == MessageStatus.delivered)
    }

    static func isNote(_ message: Message) -> Bool {
        message.direction == MessageDirection.note
    }

    static func menuLabelKey(_ message: Message) -> String {
        isNote(message) ? "thread.deleteNote" : "thread.deleteMessage"
    }

    static func messageDeletedKey(_ message: Message) -> String {
        if isSentText(message) { return "thread.sentMessageDeleted" }
        return isNote(message) ? "thread.noteDeleted" : "thread.messageDeleted"
    }

    static func restoredKey(_ kind: TrashKind) -> String {
        switch kind {
        case .message: return "thread.messageRestored"
        case .conversation: return "thread.conversationRestored"
        case .call: return "thread.callRestored"
        case .voicemail: return "thread.voicemailRestored"
        case .contact, .file, .task: return "trash.restored"
        }
    }

    /// The sentence for a failed restore, or nil to fall back to the server's.
    /// 409 means the conversation holding it is still in the Trash.
    static func restoreFailureKey(httpStatus: Int) -> String? {
        httpStatus == 409 ? "thread.restoreBlocked" : nil
    }
}
