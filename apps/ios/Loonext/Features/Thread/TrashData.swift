import Foundation
import Observation

/// #735: the Trash's wire rows, its calls, and the words of one row.
///
/// `GET /v1/trash` answers `{ data: [row], next_cursor }`. A row names its `kind`
/// and carries one details object under the same key as its kind.

struct TrashDetails: Codable, Sendable {
    var contact_name: String? = nil
    var contact_phone: String? = nil
    var message_count: Int? = nil
    var conversation_id: String? = nil
    var direction: String? = nil
    var snippet: String? = nil
    var outcome: String? = nil
    var started_at: String? = nil
    var has_voicemail: Bool? = nil
    var voicemail_seconds: Int? = nil
    var linked_tasks: [TrashLinkedTask]? = nil
    var file_name: String? = nil
    var content_type: String? = nil
    var title: String? = nil
    /// The later ones of a task's repeat that were deleted with it, and come back with it.
    var later: Int? = nil
    var scheduled_at: String? = nil
    var due_on: String? = nil
    var due_at: String? = nil
}

struct TrashRow: Codable, Sendable {
    let id: String
    let kind: String
    let deleted_at: String
    var deleted_by_user_id: String? = nil
    /// When the nightly purge erases it for good.
    let purge_after: String
    var conversation: TrashDetails? = nil
    var message: TrashDetails? = nil
    var call: TrashDetails? = nil
    var voicemail: TrashDetails? = nil
    var contact: TrashDetails? = nil
    var file: TrashDetails? = nil
    var task: TrashDetails? = nil

    /// A call and its voicemail share one id, so the id alone is not a key.
    var rowKey: String { "\(kind):\(id)" }

    /// The object under this row's own kind.
    var details: TrashDetails? {
        switch kind {
        case "conversation": return conversation
        case "message": return message
        case "call": return call
        case "voicemail": return voicemail
        case "contact": return contact
        case "file": return file
        case "task": return task
        default: return nil
        }
    }
}

struct TrashRepository: Sendable {
    let api: ApiClient

    func list(companyId: String, cursor: String? = nil, limit: Int = 50) async throws -> Page<TrashRow> {
        try await api.get(
            "/v1/trash",
            query: ["cursor": cursor, "limit": String(limit), "include": "files,tasks"],
            companyId: companyId
        )
    }

    /// A signed address for a deleted photo, good for a few minutes.
    func photoUrl(companyId: String, id: String) async throws -> AttachmentUrl {
        try await api.get("/v1/trash/file/\(id)/url", companyId: companyId)
    }

    /// Delete forever. 409 under a legal hold, with the server's sentence.
    func purge(companyId: String, kind: String, id: String) async throws {
        try await api.delete("/v1/trash/\(kind)/\(id)", companyId: companyId)
    }

    /// Display names for "deleted by"; the caller treats a failure as "someone".
    func members(companyId: String) async throws -> Page<Member> {
        try await api.get("/v1/members", query: ["limit": "100"], companyId: companyId)
    }
}

/// The words and arithmetic of one Trash row, pure so they unit-test without a view.
enum TrashText {
    private static let dayMs: Double = 24 * 60 * 60 * 1000

    /// Whole days until the purge, rounded up, and 0 when less than a day
    /// remains: "1 day left" must never mean "gone in an hour".
    static func daysLeft(purgeAfter: String, now: Date = Date()) -> Int {
        guard let at = parseWireTimestamp(purgeAfter) else { return 0 }
        let remaining = at.timeIntervalSince(now) * 1000
        if remaining < dayMs { return 0 }
        return Int((remaining / dayMs).rounded(.up))
    }

    static func daysLeftLabel(purgeAfter: String, locale: String?, now: Date = Date()) -> String {
        let days = daysLeft(purgeAfter: purgeAfter, now: now)
        if days == 0 { return AppStrings.translate(locale, "trash.daysLeftToday") }
        if days == 1 { return AppStrings.translate(locale, "trash.daysLeftOne") }
        return AppStrings.translate(locale, "trash.daysLeftMany", ["count": String(days)])
    }

    static func kindLabel(_ row: TrashRow, locale: String?) -> String {
        switch row.kind {
        case "contact":
            return AppStrings.translate(locale, "trash.kindContact")
        case "file":
            return AppStrings.translate(locale, isPhoto(row) ? "trash.kindPhoto" : "trash.kindFile")
        case "conversation":
            return AppStrings.translate(locale, "trash.kindConversation")
        case "message":
            let note = row.details?.direction == MessageDirection.note
            return AppStrings.translate(locale, note ? "trash.kindNote" : "trash.kindMessage")
        case "call":
            return AppStrings.translate(locale, "trash.kindCall")
        case "task":
            return AppStrings.translate(locale, "trash.kindTask")
        default:
            return AppStrings.translate(locale, "trash.kindVoicemail")
        }
    }

    static func isPhoto(_ row: TrashRow) -> Bool {
        row.kind == "file" && row.details?.content_type?.hasPrefix("image/") == true
    }

    private static func trimmed(_ text: String?) -> String? {
        let text = (text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return text.isEmpty ? nil : text
    }

    /// The customer's name, or their number when there is no name.
    private static func customerLabel(_ row: TrashRow) -> String? {
        trimmed(row.details?.contact_name) ?? trimmed(row.details?.contact_phone).map { formatPhone($0) }
    }

    private static func fileName(_ row: TrashRow) -> String? {
        trimmed(row.file?.file_name)
    }

    private static func taskTitle(_ row: TrashRow) -> String? {
        trimmed(row.task?.title)
    }

    /// Whose it is. A task, and a file on a task without a customer, goes by its own name.
    static func whoLabel(_ row: TrashRow, locale: String?) -> String {
        if let who = taskTitle(row) ?? customerLabel(row) ?? fileName(row) { return who }
        return row.kind == "file"
            ? kindLabel(row, locale: locale)
            : AppStrings.translate(locale, "trash.unknownContact")
    }

    /// The one sentence before something is erased for good.
    static func purgeLabel(_ row: TrashRow, locale: String?) -> String {
        if isPhoto(row) { return AppStrings.translate(locale, "trash.purgePhoto") }
        if let name = fileName(row) {
            return AppStrings.translate(locale, "trash.purgeFile", ["name": name])
        }
        if let title = taskTitle(row) {
            return AppStrings.translate(locale, "trash.purgeTask", ["title": title])
        }
        guard let who = customerLabel(row), let key = purgeKey(row) else {
            return AppStrings.translate(locale, "trash.purgeUnnamed")
        }
        return AppStrings.translate(locale, key, ["who": who])
    }

    private static func purgeKey(_ row: TrashRow) -> String? {
        switch row.kind {
        case "contact": return "trash.purgeContact"
        case "conversation": return "trash.purgeConversation"
        case "message":
            switch row.details?.direction {
            case MessageDirection.note: return "trash.purgeNote"
            case MessageDirection.outbound: return "trash.purgeMessageTo"
            default: return "trash.purgeMessageFrom"
            }
        case "call": return "trash.purgeCall"
        case "voicemail": return "trash.purgeVoicemail"
        default: return nil
        }
    }

    /// A task by its title, or by its number when the API sends no title.
    static func taskLabel(_ task: TrashLinkedTask, locale: String?) -> String {
        guard let title = trimmed(task.title) else {
            let key = task.trashed ? "trash.includesJob" : "trash.linkedJob"
            return AppStrings.translate(locale, key, ["number": String(task.number)])
        }
        return AppStrings.translate(
            locale, task.trashed ? "trash.includesTask" : "trash.linkedTask", ["title": title]
        )
    }

    /// "Booked Sat 10 AM": what tells two deleted tasks of one name apart. Nil when nobody gave it a time.
    static func timeLine(_ row: TrashRow, clock: TaskClock, locale: String?) -> String? {
        guard let task = row.task,
              let when = taskWhen(
                  scheduledAt: task.scheduled_at, dueOn: task.due_on, dueAt: task.due_at, clock: clock
              )
        else { return nil }
        let isPast = when.day < clock.today
        let booked = isPast ? "thread.leadWasBooked" : "contactsTasks.bookedWhen"
        let due = isPast ? "thread.leadWasDue" : "contactsTasks.dueWhen"
        let said = formatWhen(when, clock: clock, underHeading: false, locale: locale)
        return AppStrings.translate(locale, when.booked ? booked : due, ["when": said])
    }

    /// "Includes the 3 after it": the ones of its repeat that come back with it. Nil when it is alone.
    static func laterLine(_ row: TrashRow, locale: String?) -> String? {
        guard let later = row.task?.later, later > 0 else { return nil }
        let key = later == 1 ? "trash.includesLaterOne" : "trash.includesLaterMany"
        return AppStrings.translate(locale, key, ["count": String(later)])
    }

    /// SF Symbol for what the row is.
    static func symbol(_ row: TrashRow) -> String {
        switch row.kind {
        case "contact": return "person"
        case "file": return isPhoto(row) ? "photo" : "doc"
        case "conversation": return "bubble.left.and.bubble.right"
        case "message": return row.details?.direction == MessageDirection.note ? "note.text" : "bubble.left"
        case "call": return "phone"
        case "task": return "checklist"
        default: return "recordingtape"
        }
    }

    /// The customer's number, when it is what `label` says, so it can be copied.
    static func number(in label: String, of row: TrashRow) -> String? {
        row.details?.contact_phone.flatMap { formatPhone($0) == label ? $0 : nil }
    }

    /// The deleted text or note itself, or nil when there are no words to show.
    static func words(_ row: TrashRow) -> String? {
        row.kind == "message" ? trimmed(row.details?.snippet) : nil
    }

    /// The second line: what is inside, in a few words. A text is quoted, or a short one reads as a label.
    static func detailLabel(_ row: TrashRow, locale: String?) -> String {
        let details = row.details
        switch row.kind {
        case "contact":
            if let name = details?.contact_name, !name.isEmpty, let phone = details?.contact_phone {
                return formatPhone(phone)
            }
            return ""
        case "file":
            // Under the customer: what it is, by name only when the name says more than "Photo".
            let kind = kindLabel(row, locale: locale)
            if customerLabel(row) == nil { return isPhoto(row) && fileName(row) != nil ? kind : "" }
            return isPhoto(row) ? kind : fileName(row) ?? kind
        case "task":
            return customerLabel(row) ?? ""
        case "conversation":
            let count = details?.message_count ?? 0
            let key = count == 1 ? "trash.messageCountOne" : "trash.messageCountMany"
            return AppStrings.translate(locale, key, ["count": String(count)])
        case "message":
            guard let text = words(row) else { return AppStrings.translate(locale, "trash.noSnippet") }
            return AppStrings.translate(locale, "trash.quoted", ["text": text])
        case "call":
            let outcome = details?.outcome
            let baseKey: String
            if outcome == CallOutcome.missed {
                baseKey = "trash.callOutcomeMissed"
            } else if outcome == CallOutcome.voicemail {
                baseKey = "trash.callOutcomeVoicemail"
            } else {
                baseKey = "trash.callOutcomeAnswered"
            }
            let base = AppStrings.translate(locale, baseKey)
            if details?.has_voicemail == true, outcome != CallOutcome.voicemail {
                return base + ". " + AppStrings.translate(locale, "trash.callWithVoicemail")
            }
            return base
        default:
            if let seconds = details?.voicemail_seconds, seconds > 0 {
                return AppStrings.translate(locale, "trash.voicemailLength", ["duration": formatCallDuration(seconds, locale: locale)])
            }
            return AppStrings.translate(locale, "trash.kindVoicemail")
        }
    }

    /// "Deleted Sep 9, 3:42 PM by you". `when` is the time as it is drawn or read out.
    static func deletedLine(
        _ row: TrashRow,
        when: String,
        locale: String?,
        meUserId: String,
        memberNames: [String: String]
    ) -> String {
        guard let by = row.deleted_by_user_id else {
            return AppStrings.translate(locale, "trash.deletedByUnknown", ["when": when])
        }
        let who = by == meUserId
            ? AppStrings.translate(locale, "trash.you")
            : memberNames[by] ?? AppStrings.translate(locale, "trash.someone")
        return AppStrings.translate(locale, "trash.deletedByLine", ["when": when, "who": who])
    }

    /// Rows this build can act on. A kind added server-side later is hidden
    /// rather than shown with a Restore that cannot work.
    static func usable(_ rows: [TrashRow]) -> [TrashRow] {
        rows.filter { TrashKind(rawValue: $0.kind) != nil }
    }
}

/// How a restore or a purge ended, with the sentence to show for it.
enum TrashOutcome: Sendable {
    case done(String)
    /// The server's own words on a refusal ("Restore the conversation first").
    case refused(String)
}

/// State and mutations for the Trash screen.
@MainActor
@Observable
final class TrashModel {
    private let repo: TrashRepository
    private let deletion: RecordDeletionRepository
    private let companyId: String

    private(set) var state: LoadState<Void> = .loading
    private(set) var rows: [TrashRow] = []
    private(set) var nextCursor: String?
    private(set) var loadingMore = false
    private(set) var memberNames: [String: String] = [:]
    /// Row keys with a restore or a purge in flight, so a second tap cannot repeat it.
    private(set) var busy: Set<String> = []

    init(api: ApiClient, companyId: String) {
        self.repo = TrashRepository(api: api)
        self.deletion = RecordDeletionRepository(api: api)
        self.companyId = companyId
    }

    func prepareRetry() {
        state = .loading
    }

    func refresh() async {
        do {
            let page = try await repo.list(companyId: companyId)
            rows = TrashText.usable(page.data)
            nextCursor = page.next_cursor
            state = .ready(())
        } catch {
            // A quiet refetch failure keeps the list the person is looking at.
            if case .ready = state {
                // keep
            } else {
                state = .failed(error.userMessage)
            }
        }
        if memberNames.isEmpty, let page = try? await repo.members(companyId: companyId) {
            var names: [String: String] = [:]
            for member in page.data where !member.display_name.isEmpty {
                names[member.user_id] = member.display_name
            }
            memberNames = names
        }
    }

    func loadMore() async {
        guard let cursor = nextCursor, !loadingMore else { return }
        loadingMore = true
        defer { loadingMore = false }
        guard let page = try? await repo.list(companyId: companyId, cursor: cursor) else { return }
        let known = Set(rows.map { $0.rowKey })
        let fresh = TrashText.usable(page.data).filter { !known.contains($0.rowKey) }
        rows.append(contentsOf: fresh)
        nextCursor = page.next_cursor
    }

    func photoUrl(_ row: TrashRow) async throws -> URL? {
        URL(string: try await repo.photoUrl(companyId: companyId, id: row.id).url)
    }

    /// Puts one item back. Nil when nothing was attempted.
    func restore(_ row: TrashRow, locale: String?) async -> TrashOutcome? {
        guard let kind = TrashKind(rawValue: row.kind), !busy.contains(row.rowKey) else {
            return nil
        }
        busy.insert(row.rowKey)
        defer { busy.remove(row.rowKey) }
        do {
            let result = try await deletion.restore(companyId: companyId, kind: kind, id: row.id)
            rows.removeAll { $0.rowKey == row.rowKey }
            AskToText.shared.changed(tasks: [row.id], offers: result.offers, api: deletion.api, companyId: companyId)
            // Restoring a conversation also takes its calls out of the Trash.
            await refresh()
            return .done(result.notice(locale: locale, fallback: "trash.restored"))
        } catch {
            return .refused(error.userMessage)
        }
    }

    /// Deletes one item for good. Nil when nothing was attempted.
    func purge(_ row: TrashRow, locale: String?) async -> TrashOutcome? {
        guard !busy.contains(row.rowKey) else { return nil }
        busy.insert(row.rowKey)
        defer { busy.remove(row.rowKey) }
        do {
            try await repo.purge(companyId: companyId, kind: row.kind, id: row.id)
            rows.removeAll { $0.rowKey == row.rowKey }
            return .done(AppStrings.translate(locale, "trash.deletedForever"))
        } catch {
            return .refused(error.userMessage)
        }
    }
}
