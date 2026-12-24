import Foundation

/// The GET /v1/tasks filters, with the route's own rules (web: `task-params.ts`):
///
///  - No filter at all means open tasks assigned to me. Any filter turns off both.
///  - "all" drops the assignee. When it is the only filter, `status=open` goes with it, so the
///    route doesn't fall back to my tasks.

/// The route reads this as the person asking.
let assigneeMe = "me"

/// Everyone's tasks. `taskQueryParams` never sends it.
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
    let everyone = filters.assignedUserId == assigneeAll
    let onlyFilter = everyone && filters == TaskListFilters(assignedUserId: assigneeAll)
    return [
        "status": filters.status ?? (onlyFilter ? TaskStatusFilter.open : nil),
        "assigned_user_id": everyone ? nil : filters.assignedUserId,
        "unassigned": filters.unassigned ? "true" : nil,
        "conversation_id": filters.conversationId,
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

    /// How many choices are on in the Filter menu.
    var filterCount: Int { priorities.count + (tagId == nil ? 0 : 1) }

    var isOnePerson: Bool {
        switch who {
        case .me, .person: return true
        case .everyone, .unassigned: return false
        }
    }

    func filters(status: String) -> TaskListFilters {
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
