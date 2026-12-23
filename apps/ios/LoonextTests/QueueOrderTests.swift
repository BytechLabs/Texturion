import XCTest

@testable import Loonext

/// #540: the For you page leads with the queue that needs doing first. The parity
/// test at the end reads the shared TypeScript, because this is a hand-port and
/// nothing about Swift says the original moved.
final class QueueOrderTests: XCTestCase {
    private let minute: TimeInterval = 60
    private let hour: TimeInterval = 3600

    private func order(
        unassigned: [TimeInterval] = [],
        waiting: [QueueOrder.Row] = [],
        tasks: [QueueOrder.Row] = []
    ) -> [QueueOrder.Queue] {
        QueueOrder.order(
            QueueOrder.Input(unassignedAges: unassigned, waiting: waiting, tasks: tasks)
        )
    }

    func testAnOverdueTaskLeadsWhateverTheReadingOrderSays() {
        let result = order(
            waiting: [QueueOrder.Row(ageSeconds: 26 * hour, overdue: false)],
            tasks: [QueueOrder.Row(ageSeconds: 2 * hour, overdue: true)]
        )
        XCTAssertEqual(result.first, .tasks)
    }

    func testAStaleQueueBeatsABusierFreshOne() {
        let result = order(
            unassigned: Array(repeating: 5 * minute, count: 12),
            waiting: [QueueOrder.Row(ageSeconds: 26 * hour, overdue: false)]
        )
        XCTAssertEqual(result.first, .waiting)
    }

    func testTheLongestWaitComesFirstAmongStaleQueues() {
        let result = order(
            unassigned: [5 * hour],
            waiting: [QueueOrder.Row(ageSeconds: 26 * hour, overdue: false)]
        )
        XCTAssertEqual(Array(result.prefix(2)), [.waiting, .unassigned])
    }

    func testTwoFreshQueuesDoNotShuffle() {
        for waitingMinutes in [30.0, 32.0] {
            let result = order(
                unassigned: [31 * minute],
                waiting: [QueueOrder.Row(ageSeconds: waitingMinutes * minute, overdue: false)]
            )
            XCTAssertEqual(Array(result.prefix(2)), [.unassigned, .waiting])
        }
    }

    func testEmptyQueuesKeepTheirPlaceAtTheEnd() {
        XCTAssertEqual(
            order(tasks: [QueueOrder.Row(ageSeconds: 10 * minute, overdue: false)]),
            [.tasks, .unassigned, .waiting]
        )
        XCTAssertEqual(order(), QueueOrder.Queue.allCases)
    }

    func testATaskWithNoDueDateIsNotLate() {
        let result = order(
            unassigned: [minute],
            tasks: [QueueOrder.Row(ageSeconds: nil, overdue: false)]
        )
        XCTAssertEqual(result.first, .unassigned)
    }

    // ------------------------------------------------ against the original

    func testTheAgedThresholdAndTheQueueIdsMatchTheSharedModule() throws {
        var dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        var found: URL?
        while true {
            let candidate = dir.appendingPathComponent("packages/shared/src/queue-order.ts")
            if FileManager.default.fileExists(atPath: candidate.path) {
                found = candidate
                break
            }
            let parent = dir.deletingLastPathComponent()
            if parent.path == dir.path { break }
            dir = parent
        }
        let shared = try String(contentsOf: try XCTUnwrap(found), encoding: .utf8)
        XCTAssertTrue(
            shared.contains("export const AGED_MILLIS = 4 * 60 * 60 * 1000"),
            "the stale threshold has drifted from packages/shared/src/queue-order.ts"
        )
        XCTAssertEqual(QueueOrder.agedSeconds, 4 * 60 * 60)
        let ids = QueueOrder.Queue.allCases.map { "\"\($0.rawValue)\"" }.joined(separator: " | ")
        XCTAssertTrue(
            shared.contains("export type QueueId = \(ids);"),
            "the queue ids have drifted from the shared module"
        )
    }
}
