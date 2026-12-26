import Foundation

/// #540: the order the For you page's queues are read in, so the one to act on
/// first is at the top. The hand-port of `packages/shared/src/queue-order.ts`,
/// rule for rule, beside `core/dashboard/QueueOrder.kt`.
enum QueueOrder {

    /// The queues, in the order they keep when nothing separates them.
    enum Queue: String, CaseIterable {
        case unassigned
        case waiting
        case tasks
    }

    /// When "waiting" becomes "waiting too long". Four hours, not the inbox's
    /// five minutes (#388): earlier today is ordinary, before lunch is a
    /// customer wondering whether anybody read it.
    static let agedSeconds: TimeInterval = 4 * 60 * 60

    struct Row {
        /// Nil for a task with no due date, which cannot be late.
        let ageSeconds: TimeInterval?
        let overdue: Bool
    }

    struct Input {
        /// Ages only: nobody owns these, so they cannot be overdue to a person.
        let unassignedAges: [TimeInterval]
        let waiting: [Row]
        let tasks: [Row]
    }

    private struct Ranked {
        let queue: Queue
        let rank: Int
        let oldestSeconds: TimeInterval
    }

    /// The queues in the order to read them.
    static func order(_ input: Input) -> [Queue] {
        let entries: [Ranked] = [
            ranked(.unassigned, input.unassignedAges.map { Row(ageSeconds: $0, overdue: false) }),
            ranked(.waiting, input.waiting),
            ranked(.tasks, input.tasks),
        ]
        return entries.enumerated()
            .sorted { left, right in
                if left.element.rank != right.element.rank {
                    return left.element.rank < right.element.rank
                }
                // Age breaks a tie only among queues already aged, where it means hours.
                if left.element.rank == 1, left.element.oldestSeconds != right.element.oldestSeconds {
                    return left.element.oldestSeconds > right.element.oldestSeconds
                }
                return left.offset < right.offset
            }
            .map { $0.element.queue }
    }

    /// How much attention a queue has earned, lower first: overdue, then aged,
    /// then merely present, then empty. Coarse on purpose, because a page that
    /// reorders over a few minutes' difference is one nobody can learn.
    private static func ranked(_ queue: Queue, _ rows: [Row]) -> Ranked {
        let oldestSeconds = rows.compactMap(\.ageSeconds).max() ?? 0
        let rank: Int
        if rows.isEmpty {
            rank = 3
        } else if rows.contains(where: \.overdue) {
            rank = 0
        } else {
            rank = oldestSeconds >= agedSeconds ? 1 : 2
        }
        return Ranked(queue: queue, rank: rank, oldestSeconds: oldestSeconds)
    }
}
