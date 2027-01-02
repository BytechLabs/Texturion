import Foundation

/// D352: keeps somebody's own visits of today and tomorrow on the phone, each with its task, notes and
/// customer, so the day opens with no signal. Reading them keeps them (`StoreCache`).
@MainActor
final class MyDay {
    private static let keptFor: TimeInterval = 30 * 60
    private static let tryAgainAfter: TimeInterval = 2 * 60
    private static let mostTasks = 12

    private struct Day: Equatable {
        let companyId: String
        let userId: String
        let today: String
    }

    private struct Kept {
        let day: Day
        let forgotten: StoreCache.Forgotten
        var until: Date
        var customers: Set<String> = []
    }

    private let api: ApiClient
    private let now: () -> Date
    private var kept: Kept?
    private var last: Day?
    /// The server was in trouble over one of them.
    private var isMissingSome = false

    init(api: ApiClient, now: @escaping () -> Date = Date.init) {
        self.api = api
        self.now = now
    }

    func keep(companyId: String, userId: String, today: String) async {
        await keep(Day(companyId: companyId, userId: userId, today: today))
    }

    /// After what was kept has gone.
    func keepAgain() async {
        if let last { await keep(last) }
    }

    private func keep(_ day: Day) async {
        last = day
        let forgotten = await api.keptForgotten()
        let before = kept.flatMap { $0.day == day && $0.forgotten.all == forgotten.all && now() < $0.until ? $0 : nil }
        if let before, before.forgotten == forgotten { return }
        kept = Kept(
            day: day, forgotten: forgotten,
            until: before?.until ?? now().addingTimeInterval(Self.keptFor), customers: before?.customers ?? []
        )
        do {
            if let before {
                // Only what changed is read again.
                if before.forgotten.planner != forgotten.planner { _ = try await bookings(day) }
                if before.forgotten.contacts != forgotten.contacts {
                    for id in before.customers { try await customer(day, id) }
                }
            } else {
                try await readAll(day)
            }
        } catch {
            // A role that can't see the Planner is not asked again at every change.
            if Self.hasNoSignal(error) {
                kept = nil
            } else if (error as? ApiError)?.isTransient == true {
                kept?.until = now().addingTimeInterval(Self.tryAgainAfter)
            }
        }
    }

    private func readAll(_ day: Day) async throws {
        isMissingSome = false
        let started = Date()
        let soon = [day.today, PlannerClock.shift(day.today, by: 1)]
        let tasks = try await bookings(day)
            .filter { $0.assignee_id == day.userId && soon.contains($0.date) }
            .sorted { ($0.date, $0.start) < ($1.date, $1.start) }
            .reduce(into: [String]()) { ids, visit in
                if !ids.contains(visit.task_id) { ids.append(visit.task_id) }
            }
        var customers: Set<String> = []
        for id in tasks.prefix(Self.mostTasks) {
            // Its notes: the gate code, what the last one found.
            let _: Page<TaskFeedItem>? = try await unlessGone("/v1/tasks/\(id)/activity", day)
            let task: TaskDetail? = try await unlessGone("/v1/tasks/\(id)", day)
            if let customer = task?.contact?.id { customers.insert(customer) }
        }
        kept?.customers = customers
        for id in customers { try await customer(day, id) }
        if isMissingSome {
            kept?.until = now().addingTimeInterval(Self.tryAgainAfter)
        } else {
            await api.forgetContacts(before: started, in: day.companyId, except: customers)
        }
    }

    /// At the end of a week the next one is needed too, for a Monday that starts with no signal.
    private func bookings(_ day: Day) async throws -> [PlannerBooking] {
        let mondays = [day.today, PlannerClock.shift(day.today, by: 3)].map(PlannerClock.monday)
        var visits: [PlannerBooking] = []
        for monday in Set(mondays).sorted() {
            let week: PlannerWeek = try await api.get(
                "/v1/planner", query: PlannerWeek.query(day: monday), companyId: day.companyId, useOfflineFallback: false
            )
            visits += week.bookings
        }
        return visits
    }

    private func customer(_ day: Day, _ id: String) async throws {
        let _: Contact? = try await unlessGone("/v1/contacts/\(id)", day)
    }

    /// One that is gone, or can't be read, doesn't cost the others.
    private func unlessGone<T: Decodable & Sendable>(_ path: ApiPath, _ day: Day) async throws -> T? {
        do {
            return try await api.get(path, companyId: day.companyId, useOfflineFallback: false)
        } catch {
            let refusal = error as? ApiError
            if Self.hasNoSignal(error) || refusal?.httpStatus == 429 { throw error }
            if refusal?.isTransient == true { isMissingSome = true }
            return nil
        }
    }

    private static func hasNoSignal(_ error: any Error) -> Bool {
        error is CancellationError || (error as? ApiError)?.code == ApiErrorCode.network
    }
}
