import Foundation

/// The GET /v1/tasks filters. With none at all the route answers with the open tasks assigned
/// to whoever asks, and any filter turns off both.

/// The route reads this as the person asking.
let assigneeMe = "me"

/// The route reads this as everyone's tasks.
let assigneeAll = "all"

let taskSearchMax = 200

/// The most tasks the route sends at once.
let taskPageLimit = 100

enum TaskStatusFilter {
    static let open = "open"
    static let done = "done"
}

struct TaskListFilters: Equatable, Sendable {
    var status: String? = nil
    /// `assigneeMe`, `assigneeAll` or a user id.
    var assignedUserId: String? = nil
    var unassigned: Bool = false
    var conversationId: String? = nil
    /// Their own tasks and the ones in their conversations.
    var contactId: String? = nil
    var dueBefore: String? = nil
    var dueAfter: String? = nil
    var q: String? = nil
    /// Any of these priorities. Empty means every one.
    var priority: [String] = []
    var tagId: String? = nil
}

func taskQueryParams(
    _ filters: TaskListFilters,
    cursor: String? = nil,
    limit: Int = 25
) -> [String: String?] {
    [
        "status": filters.status,
        "assigned_user_id": filters.assignedUserId,
        "unassigned": filters.unassigned ? "true" : nil,
        "conversation_id": filters.conversationId,
        "contact_id": filters.contactId,
        "due_before": filters.dueBefore,
        "due_after": filters.dueAfter,
        "q": filters.q,
        "priority": filters.priority.isEmpty ? nil : filters.priority.joined(separator: ","),
        "tag_id": filters.tagId,
        "cursor": cursor,
        "limit": String(limit),
    ]
}

/// Whose tasks the list shows.
enum TaskWho: Hashable, Sendable {
    case everyone, me, unassigned
    case person(String)
}

/// The search and filters on the task list.
struct TaskNarrowing: Equatable, Sendable {
    static let priorityChoices: [TaskPriority] = [.urgent, .high]

    var who = TaskWho.everyone
    var q = ""
    var priorities: Set<TaskPriority> = []
    var tagId: String?

    var isNarrowed: Bool { self != TaskNarrowing() }

    /// Whether nothing but whose tasks they are makes the list shorter.
    var isOnlyWhose: Bool { isNarrowed && self == TaskNarrowing(who: who) }

    /// How many choices are on in the Filter menu.
    var filterCount: Int { priorities.count + (tagId == nil ? 0 : 1) }

    var isOnePerson: Bool {
        switch who {
        case .me, .person: return true
        case .everyone, .unassigned: return false
        }
    }

    /// Nil for `status` asks for open and done tasks.
    func filters(status: String?) -> TaskListFilters {
        var filters = TaskListFilters(status: status)
        switch who {
        case .everyone: filters.assignedUserId = assigneeAll
        case .me: filters.assignedUserId = assigneeMe
        case .unassigned: filters.unassigned = true
        case .person(let id): filters.assignedUserId = id
        }
        filters.q = q.isEmpty ? nil : q
        filters.priority = Self.priorityChoices.filter { priorities.contains($0) }.map(\.rawValue)
        filters.tagId = tagId
        return filters
    }
}

/// Whose list this is on this phone: everybody's tasks, or only somebody's own once they chose that.
struct KeptTaskWho {
    private let key: String

    init(companyId: String, userId: String) {
        key = "tasks_just_me.\(companyId).\(userId)"
    }

    var who: TaskWho { UserDefaults.standard.bool(forKey: key) ? .me : .everyone }

    /// A look at a colleague's work, or at what nobody has, doesn't change whose list this is.
    func keep(_ who: TaskWho) {
        switch who {
        case .me: UserDefaults.standard.set(true, forKey: key)
        case .everyone: UserDefaults.standard.removeObject(forKey: key)
        case .person, .unassigned: break
        }
    }
}
