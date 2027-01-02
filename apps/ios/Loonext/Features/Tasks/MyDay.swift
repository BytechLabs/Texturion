import Foundation

/// D352: keeps somebody's own visits of today and tomorrow on the phone, each with its task, notes and
/// customer, so the day opens with no signal. Reading them keeps them (`StoreCache`).
@MainActor
final class MyDay {
    private static let keptFor: TimeInterval = 30 * 60
    private static let mostTasks = 12

    private let api: ApiClient
    private let now: () -> Date
    private var kept: (day: [String], at: Date, plannerChanges: Int)?

    init(api: ApiClient, now: @escaping () -> Date = Date.init) {
        self.api = api
        self.now = now
    }

    func keep(companyId: String, userId: String, today: String) async {
        let forgotten = await api.keptForgotten()
        let day = [companyId, userId, today, "\(forgotten.all)"]
        let last = kept.flatMap { $0.day == day && now().timeIntervalSince($0.at) < Self.keptFor ? $0 : nil }
        if last?.plannerChanges == forgotten.planner { return }
        // After a change in the Planner only its weeks are read again.
        kept = (day, last?.at ?? now(), forgotten.planner)
        do {
            // At the end of a week the next one is needed too, for a Monday that starts with no signal.
            let mondays = [today, PlannerClock.shift(today, by: 3)].map(PlannerClock.monday)
            var visits: [PlannerBooking] = []
            for monday in Set(mondays).sorted() {
                let week: PlannerWeek = try await api.get(
                    "/v1/planner", query: PlannerWeek.query(day: monday), companyId: companyId, useOfflineFallback: false
                )
                visits += week.bookings
            }
            if last != nil { return }
            let soon = [today, PlannerClock.shift(today, by: 1)]
            let tasks = visits
                .filter { $0.assignee_id == userId && soon.contains($0.date) }
                .sorted { ($0.date, $0.start) < ($1.date, $1.start) }
                .reduce(into: [String]()) { ids, visit in
                    if !ids.contains(visit.task_id) { ids.append(visit.task_id) }
                }
            var customers: Set<String> = []
            for id in tasks.prefix(Self.mostTasks) {
                // Its notes: the gate code, what the last one found.
                let _: Page<TaskFeedItem>? = try await unlessRefused("/v1/tasks/\(id)/activity", companyId)
                let task: TaskDetail? = try await unlessRefused("/v1/tasks/\(id)", companyId)
                if let customer = task?.contact?.id { customers.insert(customer) }
            }
            for id in customers {
                let _: Contact? = try await unlessRefused("/v1/contacts/\(id)", companyId)
            }
        } catch {
            // A role that can't see the Planner is not asked again at every change.
            if Self.canBeRetried(error) { kept = nil }
        }
    }

    /// One that is gone, or can't be read, doesn't cost the others.
    private func unlessRefused<T: Decodable & Sendable>(_ path: ApiPath, _ companyId: String) async throws -> T? {
        do {
            return try await api.get(path, companyId: companyId, useOfflineFallback: false)
        } catch where !Self.canBeRetried(error) {
            return nil
        }
    }

    private static func canBeRetried(_ error: any Error) -> Bool {
        error is CancellationError || (error as? ApiError)?.code == ApiErrorCode.network
    }
}
