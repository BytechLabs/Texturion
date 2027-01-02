import Foundation

/// Tasks feature data access. Mutations honor the binding invariants:
/// completion is ALWAYS `PATCH /v1/messages/{message_id} {done}` (a task has
/// no done column), task PATCH is metadata-only, and attachment URLs are
/// minted per view (never cached).
///
/// The request bodies are built by the pure functions below so the exact wire
/// shapes (explicit JSON nulls for clears) are unit-testable without a mock
/// server — the vectors mirror the Android TaskMutationsTest.

// MARK: - Wire bodies (pure, tested)

/// `{"body": "…"}` — a comment on a task (#689).
func taskCommentBody(_ body: String) -> JSONValue {
    .object(["body": .string(body)])
}

/// `{"title": "…"}`
func taskRenameBody(_ title: String) -> JSONValue {
    .object(["title": .string(title)])
}

/// `{"description": "…", "description_was": "…"}`. The server keeps what a colleague added meanwhile.
func taskDescribeBody(_ description: String, was: String) -> JSONValue {
    .object(["description": .string(description), "description_was": .string(was)])
}

/// `{"assignee_ids": [...]}` is `taskAssigneesBody` (TaskAssignees.swift).

/// D64: the done write for ANY task, branched on its source. A message task
/// writes its source message; a task promoted from a call has no message and
/// owns its done state, so it is written on the task. The API answers 422 if a
/// message task is patched on the task route.
func taskDoneRoute(messageId: String?, taskId: String) -> ApiPath {
    messageId.map { "/v1/messages/\($0)" } ?? "/v1/tasks/\(taskId)"
}

/// The label is always sent, because taking it off is a null.
func photoLabelBody(_ phase: String?) -> JSONValue {
    .object(["work_phase": phase.map { .string($0) } ?? .null])
}

/// `{"done": true|false}` — the ONE completion body: the message route for a
/// message task, the task route for a call task (D64).
func messageDoneBody(_ done: Bool) -> JSONValue {
    .object(["done": .bool(done)])
}

/// POST /v1/tasks body — optional fields are OMITTED, not nulled. #214: an
/// optional structured `address` block (built by `taskAddressBody`) rides along
/// when the New task form has one; omitted when there is none.
func taskCreateBody(
    messageId: String?,
    title: String?,
    assignedUserId: String?,
    dueAt: String?,
    address: JSONValue? = nil,
    /// D64: an answered call to promote instead. At most one of the two.
    sourceCallId: String? = nil,
    /// #689: with neither source, a standalone task may link to these.
    contactId: String? = nil,
    conversationId: String? = nil,
    /// #693: omitted when the task is the default (normal) priority.
    priority: String? = nil,
    labelIds: [String] = [],
    /// The repeat rule from `TaskRepeatDraft.wireBody`.
    repeatRule: JSONValue? = nil,
    /// #689 C: the whole crew. Wins over `assignedUserId`; an empty array means
    /// nobody (omitting both makes the creator the assignee).
    assigneeIds: [String]? = nil,
    description: String? = nil,
    dueOn: String? = nil
) -> JSONValue {
    var object: [String: JSONValue] = [:]
    if let messageId { object["message_id"] = .string(messageId) }
    if let sourceCallId { object["source_call_id"] = .string(sourceCallId) }
    if title != nil && (messageId != nil || sourceCallId != nil) { object["independent_source"] = .bool(true) }
    if let title { object["title"] = .string(title) }
    if let description { object["description"] = .string(description) }
    if let assignedUserId { object["assigned_user_id"] = .string(assignedUserId) }
    if let crew = taskAssigneesJSON(assigneeIds) { object["assignee_ids"] = crew }
    if let dueAt { object["due_at"] = .string(dueAt) }
    if let dueOn { object["due_on"] = .string(dueOn) }
    if let address { object["address"] = address }
    if let contactId { object["contact_id"] = .string(contactId) }
    if let conversationId { object["conversation_id"] = .string(conversationId) }
    if let priority { object["priority"] = .string(priority) }
    if !labelIds.isEmpty { object["label_ids"] = .array(labelIds.map { .string($0) }) }
    if let repeatRule { object["repeat"] = repeatRule }
    return .object(object)
}

// MARK: - #693 priority, labels, repeat and scope bodies

/// Add `"scope"` to a PATCH body. Nil leaves the body alone, which the server
/// reads as "this one": only a task that repeats is ever asked, so only a task
/// that repeats sends it.
func taskScoped(_ body: JSONValue, scope: String?) -> JSONValue {
    guard let scope else { return body }
    guard case .object(let object) = body else { return body }
    var copy = object
    copy["scope"] = .string(scope)
    return .object(copy)
}

/// `{"priority": "high"}`
func taskPriorityBody(_ priority: TaskPriority) -> JSONValue {
    .object(["priority": .string(priority.rawValue)])
}

/// POST /v1/tasks/:id/tags body: an existing tag by id, else a name that is
/// created on the way. Exactly one of the two is sent.
func taskTagAddBody(tagId: String?, name: String?, scope: String?) -> JSONValue {
    var object: [String: JSONValue] = [:]
    if let tagId {
        object["tag_id"] = .string(tagId)
    } else if let name {
        object["name"] = .string(name)
    }
    return taskScoped(.object(object), scope: scope)
}

/// #214: the structured `address` block for POST /v1/tasks and PATCH
/// /v1/tasks/:id. Each field trims to a JSON string-or-null; `provenance` is
/// the enrichment's own value for a confirmed suggestion, or "manual" once the
/// user hand-edits. Returns nil when EVERY field is blank — the caller then
/// omits the key (create) or sends an explicit null (patch, to clear).
func taskAddressBody(_ fields: AddressFieldValues, provenance: String) -> JSONValue? {
    if fields.isEmpty { return nil }
    func value(_ raw: String) -> JSONValue {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? .null : .string(trimmed)
    }
    return .object([
        "street": value(fields.street),
        "unit": value(fields.unit),
        "city": value(fields.city),
        "state": value(fields.state),
        "postal_code": value(fields.postalCode),
        "country": value(fields.country),
        "provenance": .string(provenance),
    ])
}

/// #214 PATCH /v1/tasks/:id body — replaces the whole address block. An empty
/// address sends `{"address": null}` (clear); otherwise the structured block.
func taskAddressPatchBody(_ fields: AddressFieldValues, provenance: String) -> JSONValue {
    .object(["address": taskAddressBody(fields, provenance: provenance) ?? .null])
}

// MARK: - PATCH/POST response projection

/// The raw tasks-table row PATCH /v1/tasks/:id and POST /v1/tasks return
/// (`to_jsonb(v_task)` from the update_task/assign_task/create_task RPCs).
/// Unlike list/detail reads it carries NO derived done/status — decoding it
/// into `TaskItem` would fail, so mutations decode this projection and
/// `TaskDetail.applying` carries it into the fetched detail.
struct TaskRowPatch: Codable, Sendable {
    let id: String
    let title: String
    @Default<DefaultEmptyString> var description: String
    let assigned_user_id: String?
    let due_at: String?
    var due_on: String? = nil
    var due_time_set: Bool? = nil
    /// The texts this change would send.
    var offers: [TextOffer]? = nil
    let updated_at: String
    /// #214: the raw row (`to_jsonb(v_task)`) carries the address columns for
    /// every mutation, so `TaskDetail.applying` re-reads the current address
    /// after ANY patch (never drops it). Nil on rows from before #214.
    var addr_street: String? = nil
    var addr_unit: String? = nil
    var addr_city: String? = nil
    var addr_state: String? = nil
    var addr_postal_code: String? = nil
    var addr_country: String? = nil
    var addr_provenance: String? = nil
    /// #237: carried on every mutation row for the same reason the address is —
    /// `applying` re-reads them, so a rename or a due edit never drops the
    /// reminder state the screen is showing.
    var reminders_off: Bool? = nil
    var confirmed_at: String? = nil
    var confirmed_by: String? = nil
    /// #693: carried on every mutation row, optional so an older server still
    /// decodes. `applying` keeps the detail's own when a row leaves them out.
    var priority: String? = nil
    var labels: [TaskLabel]? = nil
    var series_id: String? = nil
    var occurrence_no: Int? = nil
    var `repeat`: TaskRepeatRule? = nil
    /// #689 C: the crew after the mutation; `applying` keeps the detail's own
    /// when an older server leaves them out.
    var assignee_ids: [String]? = nil
    var assignees: [TaskProfile]? = nil
}

extension TaskDetail {
    /// The task after a save. The row knows the task's own fields; the rest stays
    /// as it was read.
    func applying(_ row: TaskRowPatch) -> TaskDetail {
        var next = self
        next.title = row.title
        next.description = row.description
        next.assigned_user_id = row.assigned_user_id
        next.due_at = row.due_at
        next.due_on = row.due_on
        next.due_time_set = row.due_time_set
        next.updated_at = row.updated_at
        next.addr_street = row.addr_street
        next.addr_unit = row.addr_unit
        next.addr_city = row.addr_city
        next.addr_state = row.addr_state
        next.addr_postal_code = row.addr_postal_code
        next.addr_country = row.addr_country
        next.addr_provenance = row.addr_provenance
        next.reminders_off = row.reminders_off
        next.confirmed_at = row.confirmed_at
        next.confirmed_by = row.confirmed_by
        if row.due_at != due_at || row.reminders_off != reminders_off { next.reminders = nil }
        // An older server leaves these out.
        next.priority = row.priority ?? priority
        next.labels = row.labels ?? labels
        next.series_id = row.series_id ?? series_id
        next.occurrence_no = row.occurrence_no ?? occurrence_no
        next.`repeat` = row.`repeat` ?? repeatRule
        next.assignee_ids = row.assignee_ids ?? assignee_ids
        next.assignees = row.assignees ?? assignees
        if let crew = row.assignees { next.assignee = crew.first }
        return next
    }
}

/// POST /v1/tasks/:id/tags: the tag that was attached and the task's labels now.
struct TaskTagAdded: Decodable, Sendable {
    let tag: TaskLabel
    var labels: [TaskLabel]? = nil
}

private struct NewChecklistLines: Encodable, Sendable {
    let items: [ChecklistLine]
    let at: Int?
}

private struct ChecklistLineEdit: Encodable, Sendable {
    let text: String?
    let done: Bool?
}

// MARK: - Mutations

/// The key an open form makes its task with. Pressing Create again after an answer that never
/// came keeps it, so the server answers with the task it already made.
@MainActor
final class NewTaskKey {
    private var unanswered: (body: JSONValue, key: String)?

    func value(for body: JSONValue) -> String {
        if let unanswered, unanswered.body == body { return unanswered.key }
        let key = UUID().uuidString
        unanswered = (body, key)
        return key
    }

    func forget() { unanswered = nil }
}

struct TaskMutations: Sendable {
    let api: ApiClient

    func sourceTasks(companyId: String, conversationId: String, query: [String: String]) async throws -> [LinkedSourceTask] {
        let reply: Page<LinkedSourceTask> = try await api.get(
            "/v1/conversations/\(conversationId)/tasks/source", query: query, companyId: companyId
        )
        return reply.data
    }

    func detail(companyId: String, taskId: String) async throws -> TaskDetail {
        try await api.get("/v1/tasks/\(taskId)", companyId: companyId)
    }

    func members(companyId: String) async throws -> Page<Member> {
        try await api.get("/v1/members", companyId: companyId)
    }

    /// #294 — a link to this job's photos, for the customer.
    ///
    /// The plaintext token comes back exactly ONCE (D75) and is never retrievable
    /// again, so whatever the caller does with the URL it does immediately.
    func shareJobPhotos(companyId: String, taskId: String) async throws -> JobPhotoLink {
        try await api.post("/v1/tasks/\(taskId)/photos/share", companyId: companyId)
    }

    /// D224: texts the customer their photos.
    func sendJobPhotos(companyId: String, taskId: String) async throws -> JobPhotoShare {
        try await api.post("/v1/tasks/\(taskId)/photos/send", companyId: companyId)
    }

    /// D224: says whether one visit's photos are before or after. Nil takes the label off.
    func labelJobPhotos(companyId: String, taskId: String, noteId: String, phase: String?) async throws {
        let _: JSONValue = try await api.patch(
            "/v1/tasks/\(taskId)/photos/\(noteId)",
            body: photoLabelBody(phase),
            companyId: companyId
        )
    }

    /// #294 — the customer should not be able to open it any more.
    func revokeJobPhotos(companyId: String, taskId: String) async throws {
        try await api.delete("/v1/tasks/\(taskId)/photos/share", companyId: companyId)
    }

    /// Metadata-only edit. Null-bearing fields must SEND null (clear). On a repeating
    /// task `scope` says whether the later ones follow.
    @discardableResult
    func update(
        companyId: String,
        taskId: String,
        body: JSONValue,
        scope: String? = nil
    ) async throws -> TaskRowPatch {
        try await api.patch(
            "/v1/tasks/\(taskId)", body: taskScoped(body, scope: scope), companyId: companyId
        )
    }

    /// #693: put a workspace tag on a task, by id or by a name that is created.
    func addTag(
        companyId: String,
        taskId: String,
        tagId: String?,
        name: String?,
        scope: String? = nil
    ) async throws -> TaskTagAdded {
        try await api.post(
            "/v1/tasks/\(taskId)/tags",
            body: taskTagAddBody(tagId: tagId, name: name, scope: scope),
            companyId: companyId
        )
    }

    func removeTag(
        companyId: String,
        taskId: String,
        tagId: String,
        scope: String? = nil
    ) async throws {
        _ = try await api.raw(
            "DELETE",
            "/v1/tasks/\(taskId)/tags/\(tagId)",
            query: ["scope": scope],
            companyId: companyId
        )
    }

    /// The workspace's tag list, the same one conversations and contacts use.
    func tags(companyId: String) async throws -> Page<Tag> {
        try await api.get("/v1/tags", companyId: companyId)
    }

    /// #237 — stop (or restart) this job's reminders.
    ///
    /// Its own route rather than a field on the metadata patch: the patch
    /// describes the JOB, and this decides whether we text somebody about it.
    /// The server clears the queued reminders BEFORE answering, so by the time
    /// this returns the thread strip is already right.
    @discardableResult
    func setReminders(
        companyId: String,
        taskId: String,
        off: Bool
    ) async throws -> TaskRowPatch {
        try await api.put(
            "/v1/tasks/\(taskId)/reminders",
            body: JSONValue.object(["off": .bool(off)]),
            companyId: companyId
        )
    }

    /// D64: done for a task of either source (see `taskDoneRoute`). Screens call
    /// `OutboxCoordinator.setTaskDone`, which keeps the tick when there is no signal.
    func setTaskDone(
        companyId: String, taskId: String?, messageId: String?, done: Bool, expectedUserId: String?
    ) async throws {
        let _: JSONValue = try await api.patch(
            taskDoneRoute(messageId: messageId, taskId: taskId ?? ""),
            body: messageDoneBody(done),
            companyId: companyId,
            expectedUserId: expectedUserId
        )
    }

    /// D236: sends one change to a task's checklist. Screens call `OutboxCoordinator.changeChecklist`.
    func changeChecklist(
        companyId: String, taskId: String, change: ChecklistChange, expectedUserId: String?
    ) async throws {
        if let line = change.remove {
            _ = try await api.raw(
                "DELETE", "/v1/tasks/\(taskId)/checklist/\(line)",
                companyId: companyId, expectedUserId: expectedUserId
            )
        } else if let lines = change.add {
            let _: JSONValue = try await api.post(
                "/v1/tasks/\(taskId)/checklist", body: NewChecklistLines(items: lines, at: change.at),
                companyId: companyId, expectedUserId: expectedUserId
            )
        } else if let line = change.id {
            let _: JSONValue = try await api.patch(
                "/v1/tasks/\(taskId)/checklist/\(line)",
                body: ChecklistLineEdit(text: change.text, done: change.done),
                companyId: companyId, expectedUserId: expectedUserId
            )
        }
    }

    /// Makes a task from a `taskCreateBody`. 409 = that text or call is a task already.
    func create(companyId: String, body: JSONValue, key: NewTaskKey) async throws -> TaskRowPatch {
        do {
            let made = try await create(companyId: companyId, body: body, idempotencyKey: await key.value(for: body))
            await key.forget()
            return made
        } catch let error as ApiError where error.code == ApiErrorCode.conflict {
            // A key the server turned down would be turned down again.
            await key.forget()
            throw error
        }
    }

    func create(
        companyId: String, body: JSONValue, idempotencyKey: String, expectedUserId: String? = nil
    ) async throws -> TaskRowPatch {
        try await api.post(
            "/v1/tasks", body: body, companyId: companyId, idempotencyKey: idempotencyKey, expectedUserId: expectedUserId
        )
    }

    /// #689: put a task on another customer, or on none. The conversation goes with them.
    func setCustomer(
        companyId: String, taskId: String, contactId: String?, conversationId: String?
    ) async throws {
        try await update(companyId: companyId, taskId: taskId, body: .object([
            "contact_id": contactId.map(JSONValue.string) ?? .null,
            "conversation_id": conversationId.map(JSONValue.string) ?? .null,
        ]))
    }

    /// #237: whether the customer said they would be there.
    func setConfirmed(companyId: String, taskId: String, confirmed: Bool) async throws {
        let _: JSONValue = try await api.put(
            "/v1/tasks/\(taskId)/confirmation",
            body: JSONValue.object(["confirmed": .bool(confirmed)]),
            companyId: companyId
        )
    }

    /// #689 D: follow or unfollow a task. Following asks for a push when it
    /// changes; an unfollow is remembered by the server, so a later comment does
    /// not bring it back.
    func follow(companyId: String, taskId: String, follow: Bool) async throws {
        let path: ApiPath = "/v1/tasks/\(taskId)/subscription"
        if follow {
            let _: TaskSubscription = try await api.post(
                path,
                body: JSONValue.object([:]),
                companyId: companyId
            )
        } else {
            try await api.delete(path, companyId: companyId)
        }
    }

    /// Soft-delete; creator or owner/admin only (403 otherwise).
    /// #693: on a repeating task `scope` is "this" (skip this one) or "future"
    /// (end the repeat and remove the later unfinished ones).
    /// Answers with the texts for its customer.
    func delete(companyId: String, taskId: String, scope: String? = nil) async throws -> [TextOffer] {
        let response = try await api.raw(
            "DELETE",
            "/v1/tasks/\(taskId)",
            query: ["scope": scope],
            companyId: companyId
        )
        guard !response.isEmpty else { return [] }
        return try JSONDecoder().decode(DeletedTask.self, from: response).offers ?? []
    }

    private struct DeletedTask: Decodable {
        let offers: [TextOffer]?
    }

    /// One page of a task's history and comments, newest page first (#689).
    func activity(
        companyId: String,
        taskId: String,
        cursor: String? = nil
    ) async throws -> Page<TaskFeedItem> {
        try await api.get(
            "/v1/tasks/\(taskId)/activity",
            query: ["cursor": cursor],
            companyId: companyId
        )
    }

    /// `commentId` is the comment's own id, so sending it twice saves it once (D226).
    func addComment(
        companyId: String, taskId: String, body: String, commentId: String, expectedUserId: String?
    ) async throws -> TaskFeedItem {
        try await api.post(
            "/v1/tasks/\(taskId)/comments",
            body: taskCommentBody(body),
            companyId: companyId,
            idempotencyKey: commentId,
            expectedUserId: expectedUserId
        )
    }

    func editComment(
        companyId: String,
        taskId: String,
        commentId: String,
        body: String
    ) async throws -> TaskFeedItem {
        try await api.patch(
            "/v1/tasks/\(taskId)/comments/\(commentId)",
            body: taskCommentBody(body),
            companyId: companyId
        )
    }

    func deleteComment(companyId: String, taskId: String, commentId: String) async throws {
        try await api.delete("/v1/tasks/\(taskId)/comments/\(commentId)", companyId: companyId)
    }

    /// Mint a short-lived signed URL — call per view, NEVER cache the result.
    ///
    /// #240: the DEFAULT is the preview, because the callers that mint the most
    /// of these are thread bubbles and gallery tiles, and a 25 MB original
    /// behind a thumbnail was the single worst egress shape in the product — on
    /// our allowance and on the tech's own mobile data (#289).
    ///
    /// Pass "original" to OPEN or DOWNLOAD the file: a deliberate act by a
    /// caller that wants the file rather than a picture of it. A row with no
    /// preview serves its original either way.
    func attachmentUrl(
        companyId: String,
        attachmentId: String,
        variant: String = "preview"
    ) async throws -> AttachmentUrl {
        try await api.get(
            "/v1/attachments/\(attachmentId)/url",
            query: variant == "original" ? ["variant": "original"] : [:],
            companyId: companyId
        )
    }

    func deleteAttachment(companyId: String, attachmentId: String) async throws {
        try await api.delete("/v1/attachments/\(attachmentId)", companyId: companyId)
    }
}
