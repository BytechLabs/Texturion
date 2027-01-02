import Foundation
import Observation

/// The times being offered to a customer, and the text the server wrote about them (D277).
@MainActor
@Observable
final class OfferTimesModel {
    struct Row: Identifiable {
        let id = UUID()
        var time: OfferedTime
        /// Its line of the text, and whether somebody who goes has something else then.
        var line: String?
        var isBusy = false
    }

    /// What the text shown has to be the answer to before it can go out.
    struct Ask: Equatable {
        /// Nil until one is changed, while the times are the server's own.
        let times: [OfferedTime]?
        let attempt: Int
    }

    enum Failure {
        /// The server says what is wrong with these times.
        case refused(String)
        case notLoaded(String)
    }

    let week: PlannerWeek
    let task: PlannerTask
    /// Who goes, whichever time it is. Empty for nobody yet.
    let people: [String]
    /// How long a suggested visit is. Nil when that isn't a length the server can plan, and then it takes the usual one.
    private let minutes: Int?
    private let api: VisitOffersApi

    private(set) var rows: [Row]
    private(set) var openId: UUID?
    /// The first line of the text.
    private(set) var question: String?
    private(set) var failure: Failure?
    private(set) var sendFailure: String?
    private(set) var isSending = false

    private var isOwn: Bool
    private var attempt = 0
    private var answer: (ask: Ask, preview: OfferPreview)?
    /// Another text is another offer.
    @ObservationIgnored private var offer = (id: "", text: "")

    init(
        week: PlannerWeek, task: PlannerTask, people: [String], dates: [String], times: BookingTimes, api: VisitOffersApi
    ) {
        self.week = week
        self.task = task
        self.people = people
        self.api = api
        let length = PlannerClock.minutes(from: times.start, to: times.end)
        minutes = (5 ... 720).contains(length) ? length : nil
        let isOwn = offeredTimes.contains(dates.count)
        self.isOwn = isOwn
        rows = isOwn
            ? dates.sorted().map { Row(time: OfferedTime(date: $0, start: times.start, end: times.end)) } : []
    }

    var customer: String? { task.customer_text?.customer }

    private var soonestFirst: [Row] {
        rows.sorted { ($0.time.date, $0.time.start) < ($1.time.date, $1.time.start) }
    }

    /// Where it is in the text, from 1.
    func number(of row: Row) -> Int { (soonestFirst.firstIndex { $0.id == row.id } ?? 0) + 1 }

    // MARK: - Reading the text

    var ask: Ask { Ask(times: isOwn ? soonestFirst.map(\.time) : nil, attempt: attempt) }

    private var isFilledIn: Bool { rows.allSatisfy(\.time.isFilledIn) }

    /// Nothing has come back yet.
    var isWaiting: Bool { answer == nil && failure == nil }

    var isReady: Bool {
        guard let answer, !isSending, isFilledIn else { return false }
        return answer.ask == ask && offeredTimes.contains(answer.preview.times.count)
    }

    var canAdd: Bool { !isWaiting && rows.count < offeredTimes.upperBound }
    var canRemove: Bool { rows.count > offeredTimes.lowerBound }

    func load() async {
        let asked = ask
        guard isFilledIn, !isOwn || offeredTimes.contains(rows.count) else { return }
        do {
            let fresh = try await api.preview(OfferPreviewRequest(
                task_id: task.id, assignee_ids: people, minutes: minutes, times: asked.times
            ))
            guard !Task.isCancelled, asked == ask else { return }
            show(fresh, for: asked)
        } catch {
            guard !Task.isCancelled, asked == ask else { return }
            answer = nil
            for index in rows.indices {
                rows[index].line = nil
                rows[index].isBusy = false
            }
            let isRefused = (error as? ApiError).map { !$0.isTransient } ?? false
            failure = isRefused ? .refused(error.userMessage) : .notLoaded(error.userMessage)
        }
    }

    private func show(_ fresh: OfferPreview, for asked: Ask) {
        failure = nil
        if !isOwn { rows = fresh.times.map { Row(time: $0.offered) } }
        let lines = fresh.text.components(separatedBy: "\n")
        question = lines.first
        for (at, row) in soonestFirst.enumerated() {
            guard let index = rows.firstIndex(where: { $0.id == row.id }) else { continue }
            rows[index].line = lines.indices.contains(at + 1) ? lines[at + 1] : nil
            rows[index].isBusy = fresh.times.indices.contains(at) && fresh.times[at].busy
        }
        answer = (asked, fresh)
    }

    func retry() { attempt += 1 }

    func pastDue(_ row: Row) -> PlannerWarning? { week.pastDue(task.id, on: row.time.date) }

    // MARK: - Changing a time

    /// In the order they are read. While one is being changed it stays where it is.
    func toggle(_ id: UUID) {
        rows = soonestFirst
        openId = openId == id ? nil : id
    }

    func change(_ id: UUID, _ change: (inout OfferedTime) -> Void) {
        guard let index = rows.firstIndex(where: { $0.id == id }) else { return }
        var time = rows[index].time
        change(&time)
        guard time != rows[index].time else { return }
        rows[index].time = time
        isOwn = true
        sendFailure = nil
    }

    func setStart(_ id: UUID, to start: String) {
        change(id) { time in
            // The length stays the same when the start moves.
            let length = PlannerClock.minutes(from: time.start, to: time.end)
            time.start = start
            time.end = PlannerClock.time(start, plus: length)
        }
    }

    func remove(_ id: UUID) {
        rows.removeAll { $0.id == id }
        openId = nil
        isOwn = true
        sendFailure = nil
    }

    func add() {
        let last = soonestFirst.last?.time ?? OfferedTime(date: week.today, start: "08:00", end: "10:00")
        let next = Row(time: OfferedTime(
            date: week.nextWorkingDay(people.first, from: PlannerClock.shift(last.date, by: 1)),
            start: last.start,
            end: last.end
        ))
        rows.append(next)
        openId = next.id
        isOwn = true
        sendFailure = nil
    }

    // MARK: - Sending it

    /// Whether it went out. What it sends is the text that was shown.
    func send() async -> Bool {
        guard isReady, let preview = answer?.preview else { return false }
        if offer.text != preview.text { offer = (UUID().uuidString.lowercased(), preview.text) }
        isSending = true
        sendFailure = nil
        defer { isSending = false }
        do {
            try await api.send(OfferRequest(
                id: offer.id, task_id: task.id, assignee_ids: preview.assignee_ids, times: preview.times,
                text: preview.text
            ))
            return true
        } catch {
            sendFailure = error.userMessage
            // It was refused, so what is shown may be out of date. When nobody answered it may
            // have gone out, and the next press asks about the same one.
            if let refusal = error as? ApiError, !refusal.isTransient {
                offer = ("", "")
                retry()
            }
            return false
        }
    }
}
