import Foundation

/// A task is metadata over a real message; `done`/`status` are DERIVED from
/// the source message's done_at. Toggling done is
/// `PATCH /v1/messages/{message_id}`. D64: a task promoted from an answered
/// call has no message (`message_id` nil) and owns its done state, written with
/// `PATCH /v1/tasks/{id}`; `source` says which.
///
/// Named `TaskItem` (not `Task`) so the wire model never collides with Swift
/// Concurrency's `Task`.
struct TaskItem: Codable, Sendable {
    let id: String
    let company_id: String
    let message_id: String?
    /// Nil only for a standalone task that was not linked to a conversation (#689).
    let conversation_id: String?
    let title: String
    @Default<DefaultEmptyString> var description: String
    let assigned_user_id: String?
    let due_at: String?
    var due_on: String? = nil
    var due_time_set: Bool? = nil
    /// The next visit. On one person's list it is their own, when they go to one.
    var scheduled_at: String? = nil
    /// On one person's list: who goes at `scheduled_at` instead of them.
    var teammate_visit: TeammateVisit? = nil
    var confirmed_at: String? = nil
    var confirmed_by: String? = nil
    var calendar_hold: Bool?
    let created_by_user_id: String
    let created_at: String
    let updated_at: String
    var done: Bool
    /// When it was finished, and by whom.
    var done_at: String? = nil
    var done_by_user_id: String? = nil
    var status: String
    let contact: TaskContact?
    /// Present on checklist rows (GET /v1/conversations/:id/tasks).
    let attachment_count: Int?
    /// #214 structured job address + provenance. All nil for a task without an
    /// address and for every pre-#214 row (absent keys decode to nil). Optional
    /// with a default so the memberwise init stays source-compatible with the
    /// existing call sites.
    var addr_street: String? = nil
    var addr_unit: String? = nil
    var addr_city: String? = nil
    var addr_state: String? = nil
    var addr_postal_code: String? = nil
    var addr_country: String? = nil
    var addr_provenance: String? = nil
    /// D64: which kind of thing the task promotes. Nil on an older server.
    var source: TaskSource? = nil
    /// D64: the promoted call (list and checklist rows); nil for a message task.
    var call: TaskSourceCall? = nil

    /// #693: how much it matters, the workspace labels it wears, the series it
    /// belongs to and the rule that makes the next one. All optional with
    /// defaults so a row from before #693 decodes and the memberwise init stays
    /// source-compatible with every call site and preview. `repeat` is a Swift
    /// keyword, hence the backticks; the wire name is still "repeat".
    var priority: String? = nil
    var labels: [TaskLabel]? = nil
    var series_id: String? = nil
    var occurrence_no: Int? = nil
    var `repeat`: TaskRepeatRule? = nil

    /// #689 C: everyone on the task, first assignee first, and the same people
    /// with their names. Optional with defaults so a row from an older server
    /// decodes and the memberwise init stays source-compatible; read through
    /// `assigneeIds` / `assigneeFaces`, which fall back to `assigned_user_id`.
    var assignee_ids: [String]? = nil
    var assignees: [TaskProfile]? = nil

    /// #690: the workspace-wide task number, shown as "T-142". Nil on a row from a
    /// server that predates numbers. Declared last so no call site reorders.
    var number: Int? = nil
    /// #722: What this member may do to the task now (complete, reopen, trash). Nil from an older API, and nil keeps the screen's own check.
    var allowed_actions: [String]? = nil
    /// D236: what there is to do on it, in order.
    var checklist: [ChecklistLine]? = nil
    /// On checklist rows: the open task this one waits for, by its title.
    var blocked_by: String? = nil

    var checklistLines: [ChecklistLine] { checklist ?? [] }
    var priorityValue: TaskPriority { TaskPriority.from(priority) }
    var labelList: [TaskLabel] { labels ?? [] }
    var repeatRule: TaskRepeatRule? { `repeat` }

    /// A task with no message owns its done state (D64).
    var isCallTask: Bool { message_id == nil }

    /// It as it is once ticked, or opened again, before the server has answered.
    func ticked(_ isDone: Bool) -> TaskItem {
        var task = self
        task.done = isDone
        task.done_at = isDone ? isoTimestamp(Date()) : nil
        task.status = isDone ? "done" : "open"
        // They were for the old state.
        task.allowed_actions = nil
        return task
    }
}

/// One line of a task's checklist. The id is made on the phone, so sending a line twice adds it once.
struct ChecklistLine: Codable, Equatable, Identifiable, Sendable {
    let id: String
    var text: String
    var done = false
}

/// One change to a checklist: lines added, one reworded or ticked, or one removed.
/// `at` puts a line back where it was. Making the same change twice is the same as once.
struct ChecklistChange: Codable, Equatable, Sendable {
    var add: [ChecklistLine]? = nil
    var at: Int? = nil
    var id: String? = nil
    var text: String? = nil
    var done: Bool? = nil
    var remove: String? = nil

    func applied(to lines: [ChecklistLine]) -> [ChecklistLine] {
        if let remove { return lines.filter { $0.id != remove } }
        var next = lines
        if let add {
            let new = add.filter { line in !lines.contains { $0.id == line.id } }
            next.insert(contentsOf: new, at: min(at ?? lines.count, lines.count))
            return next
        }
        guard let index = next.firstIndex(where: { $0.id == id }) else { return next }
        if let text { next[index].text = text }
        if let done { next[index].done = done }
        return next
    }
}

/// D64: `source` on every task row: a message or an answered call.
struct TaskSource: Codable, Sendable {
    let kind: String
    let id: String
    /// #718: a message source's direction on list rows; "note" is a note.
    var direction: String? = nil
}

/// D64: the call a task was promoted from. The recording path stays server-side.
struct TaskSourceCall: Codable, Sendable {
    let id: String
    let call_session_id: String
    let caller_e164: String?
    let caller_name: String?
    let outcome: String?
    @Default<DefaultZero> var forward_seconds: Int
    let started_at: String
    let ended_at: String?
    let contact_id: String?
    @Default<DefaultFalse> var has_voicemail: Bool
}

struct TaskContact: Codable, Sendable {
    let id: String
    let name: String?
    /// Says who it is while they have no name.
    var phone_e164: String?
}

struct TaskProfile: Codable, Sendable {
    let user_id: String
    let display_name: String?
}

struct TaskSourceMessage: Codable, Sendable {
    let id: String
    let body: String
    let done_at: String?
    let done_by_user_id: String?
    let created_at: String
    let direction: String
}

/// Merged activity+discussion item: kind 'event' (task_* audit) or 'note'
/// (task-linked internal note). Modeled flat — the absent kind's fields nil.
struct TaskActivityItem: Codable, Sendable {
    let kind: String
    let id: String
    let created_at: String
    // kind = event
    let type: String?
    let payload: JSONValue?
    let actor_user_id: String?
    let actor: TaskProfile?
    // kind = note
    let body: String?
    let author_user_id: String?
    let author: TaskProfile?
}

/// A file on a task comment (#689).
struct TaskFeedFile: Codable, Sendable {
    let id: String
    let file_name: String?
    let content_type: String?
    let size_bytes: Int?
    let created_at: String
    /// A smaller picture stands in for it: for a video, one still of it.
    var has_preview: Bool?
}

/// One entry of GET /v1/tasks/:id/activity (#689): kind 'event' (a change to
/// the task), 'comment' (written on the task) or 'note' (the thread note a
/// message task came from). Flat: the other kinds' fields stay nil.
struct TaskFeedItem: Codable, Sendable {
    let kind: String
    let id: String
    let created_at: String
    // kind = event: a task_events.kind and the stored before/after values.
    let event: String?
    let from: JSONValue?
    let to: JSONValue?
    let from_user: TaskProfile?
    let to_user: TaskProfile?
    let actor: TaskProfile?
    // kind = comment or note
    let body: String?
    let author: TaskProfile?
    let edited_at: String?
    let attachments: [TaskFeedFile]?
    // #690 kind = reference: a note, task description or comment that points
    // at this task (direction "in"), or that this task points out from
    // ("out"). All nil for the other kinds; declared last so no call site reorders.
    var direction: String? = nil
    var source_kind: String? = nil
    var target_kind: String? = nil
    var conversation_id: String? = nil
    var contact: ReferenceContactStub? = nil
    var task: ReferenceTaskStub? = nil
}

/// #294 — POST /v1/tasks/:id/photos/share.
///
/// `url` is the ONLY time the plaintext token exists outside the customer's hands
/// (D75); it is never returned again, by any route, to anybody.
struct JobPhotoLink: Codable, Sendable {
    let url: String
    let expires_at: String
}

/// D224: that a customer can open the task's photos, and until when.
struct JobPhotoShare: Codable, Sendable {
    let expires_at: String
    /// "sent" or "failed" for the text that carried it. Nil for a link nobody texted.
    var text: String?
}

/// One item of the D28 derived attachments union (no URL — mint per item).
struct TaskAttachmentItem: Codable, Sendable, JobPhotoLike {
    let id: String
    let source: String
    let kind: String
    let file_name: String?
    let content_type: String?
    let size_bytes: Int?
    let created_at: String
    /// #294 — the three fields that make a job record out of a file list.
    ///
    /// All inherited from the NOTE a file arrived on, never set per file: D28 keeps a
    /// task's attachments a derived view, and a per-file label would be the third
    /// upload path it removed. All nil for the customer's own texted media, which did
    /// not arrive in visits and is nobody's before.
    ///
    /// Optional so a client running against an older server still decodes.
    var note_id: String?
    var work_phase: String?
    var added_by_user_id: String?
    /// Who added the file itself: they may delete it. Nil for a customer's own media.
    var uploaded_by_user_id: String?
    /// A smaller picture stands in for it: for a video, one still of it.
    var has_preview: Bool?
    /// Set while a reported file is on hold (D349).
    var quarantined_at: String?

    var noteId: String? { note_id }
    var workPhase: String? { work_phase }
    var addedByUserId: String? { added_by_user_id }
    var createdAt: String { created_at }
}

enum DefaultViewerLevelText: DefaultCodableProvider {
    static var defaultValue: String { "text" }
}

/// GET /v1/tasks/:id. viewer_level 'none' withholds conversation content.
/// The answer to following or unfollowing a task (#689 D).
struct TaskSubscription: Decodable, Sendable {
    let subscribed: Bool
}

struct TaskReminderState: Codable, Sendable {
    let state: String
    let next_send_at: String?
}

/// One visit to the customer, however many are going.
struct TaskVisit: Codable, Sendable {
    /// One of its bookings.
    let id: String
    let starts_at: String
    /// Empty when nobody is going yet.
    let assignee_ids: [String]
}

/// What is left to ask for about a finished task, and where the form for it opens (D338).
struct TaskToBill: Codable, Sendable {
    let quote_id: String
    let conversation_id: String
    let amount_cents: Int
    let currency: String
    let description: String
}

struct TaskSettled: Codable, Sendable {
    let quote_id: String
    let amount_cents: Int
    let currency: String
}

struct NextTask: Codable, Sendable {
    let id: String
    var due_on: String?
    var due_at: String?
    var scheduled_at: String?
}

struct LastTask: Codable, Sendable {
    let id: String
    let done_at: String
}

/// One answer to "how far off are you", and the text it sends the customer.
struct OnMyWayChoice: Codable, Sendable {
    let minutes: Int
    let text: String
}

/// The visit of today, as the customer knows it (D296).
struct TaskOnMyWay: Codable, Sendable {
    /// Whoever told them they are driving there, and when they said they'd arrive.
    struct Coming: Codable, Sendable {
        let by: String
        let there_at: String
    }

    var coming: Coming?
    /// The same, once the visit got a later time that nobody has written to them about.
    var expected: Coming? = nil
    /// Somebody told them so just now, and it never arrived.
    var failed: Bool
    /// What this member can tell them now.
    var choices: [OnMyWayChoice]
    /// They go there themselves, so they can push it back when they run late.
    var late: Bool? = nil
    /// The text with the new time goes within a minute, so they are as good as told.
    var sending: Bool? = nil
    /// This member can bring back that text, for a customer who still expects the old time.
    var tell: Bool? = nil
    let conversation_id: String
}

/// POST /v1/tasks/:id/late-text answer: the text somebody may send now.
struct LateText: Decodable, Sendable {
    let offers: [TextOffer]
}

struct TaskDetail: Codable, Sendable {
    let id: String
    let company_id: String
    let message_id: String?
    /// Nil only for a standalone task that was not linked to a conversation (#689).
    let conversation_id: String?
    var title: String
    @Default<DefaultEmptyString> var description: String
    var assigned_user_id: String?
    var due_at: String?
    var due_on: String? = nil
    var due_time_set: Bool? = nil
    var scheduled_at: String? = nil
    /// The visits still ahead, soonest first. Withheld at 'none'.
    var visits: [TaskVisit]? = nil
    /// Finished, and it comes back: the next one nobody has done.
    var next_task: NextTask? = nil
    /// Finished, and nobody has asked for this much of what they agreed to.
    var to_bill: TaskToBill? = nil
    /// Once nothing is left to bill: the last thing that was asked for it.
    var payment: PaymentRequest? = nil
    /// Or that somebody said so.
    var settled: TaskSettled? = nil
    /// Or that nobody quoted or asked for it: the conversation where its money can be asked for (D345).
    var ask_in: String? = nil
    /// Open, and done before: the last time it was.
    var last_task: LastTask? = nil
    /// On the day of the visit. Nil when there is nothing to say, and withheld at 'none'.
    var on_my_way: TaskOnMyWay? = nil
    var calendar_hold: Bool?
    let created_by_user_id: String
    let created_at: String
    var updated_at: String
    var done: Bool
    /// When it was finished, and by whom.
    var done_at: String? = nil
    var done_by_user_id: String? = nil
    let status: String
    var assignee: TaskProfile?
    let created_by: TaskProfile?
    let source_message: TaskSourceMessage?
    @Default<DefaultEmptyList<TaskAttachmentItem>> var attachments: [TaskAttachmentItem]
    /// The customer's live link to the photos. Nil when there is none, or for a member who can't share.
    var photo_share: JobPhotoShare? = nil
    @Default<DefaultEmptyList<TaskActivityItem>> var activity: [TaskActivityItem]
    @Default<DefaultViewerLevelText> var viewer_level: String
    /// #214 structured job address + provenance (all nil for a task without an
    /// address, and for every pre-#214 row). Optional with a default so the
    /// memberwise init stays source-compatible with the existing call sites.
    var addr_street: String? = nil
    var addr_unit: String? = nil
    var addr_city: String? = nil
    var addr_state: String? = nil
    var addr_postal_code: String? = nil
    var addr_country: String? = nil
    var addr_provenance: String? = nil
    /// #237: whether this job texts its customer before it happens, and whether
    /// they said they would be there.
    ///
    /// `confirmed_by` matters as much as `confirmed_at`: 'crew' is a note to
    /// ourselves and 'customer' is a promise, and a screen showing them the
    /// same way would let a dispatcher trust the weaker of the two. Optional
    /// with defaults so the memberwise init stays source-compatible with every
    /// existing construction site and #Preview.
    var reminders_off: Bool? = nil
    var reminders: TaskReminderState?
    var confirmed_at: String? = nil
    var confirmed_by: String? = nil
    /// D64: which kind of thing the task promotes, and the promoted call (nil
    /// for a message task or when the conversation is withheld, #107).
    var source: TaskSource? = nil
    var source_call: TaskSourceCall? = nil
    /// #689: the contact a standalone task was linked to.
    var contact: TaskContact? = nil
    /// The customer's newest conversation, for a task that hangs off none.
    var customer_conversation_id: String? = nil
    /// #689 D: whether the caller follows this task. Optional with a default so
    /// the memberwise init stays source-compatible; nil reads as not following.
    var subscribed: Bool? = nil
    /// D236: what there is to do on it, in order.
    var checklist: [ChecklistLine]? = nil
    var checklistLines: [ChecklistLine] { checklist ?? [] }

    /// #693: how much it matters, the workspace labels it wears, the series it
    /// belongs to and the rule that makes the next one. All optional with
    /// defaults so a row from before #693 decodes and the memberwise init stays
    /// source-compatible with every call site and preview. `repeat` is a Swift
    /// keyword, hence the backticks; the wire name is still "repeat".
    var priority: String? = nil
    var labels: [TaskLabel]? = nil
    var series_id: String? = nil
    var occurrence_no: Int? = nil
    var `repeat`: TaskRepeatRule? = nil

    /// #689 C: everyone on the task, first assignee first, and the same people
    /// with their names (see `TaskItem`). `assignee` stays the first one.
    var assignee_ids: [String]? = nil
    var assignees: [TaskProfile]? = nil

    /// #690: see `TaskItem.number`.
    var number: Int? = nil
    /// #722: What this member may do to the task now (complete, reopen, trash). Nil from an older API, and nil keeps the screen's own check.
    var allowed_actions: [String]? = nil

    var priorityValue: TaskPriority { TaskPriority.from(priority) }
    var labelList: [TaskLabel] { labels ?? [] }
    var repeatRule: TaskRepeatRule? { `repeat` }

    /// A task with no message owns its done state (D64).
    var isCallTask: Bool { message_id == nil }

    /// The 6 address columns as editable field values (nil columns → "").
    var addressFields: AddressFieldValues {
        AddressFieldValues(
            street: addr_street ?? "",
            unit: addr_unit ?? "",
            city: addr_city ?? "",
            state: addr_state ?? "",
            postalCode: addr_postal_code ?? "",
            country: addr_country ?? ""
        )
    }
}
