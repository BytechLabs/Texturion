import Foundation

let plannerWeekDays = 7
/// Two weeks are loaded, so a booking can run into the next one.
let loadedDays = 14
/// How long a task is booked for when nobody has said.
private let usualMinutes = 120
/// What the server leaves out when it looks for somebody's next free time.
private let shortestGap = 60
private let dayMinutes = 24 * 60

struct PlannerWarning: Decodable, Equatable, Sendable {
    let reason: String
    var minutes: Double? = nil
    var title: String? = nil
    /// For "due", which is said here and not by the server: the day the task is due.
    var due: String? = nil
    /// For "picked", which is said here too: the time the customer chose.
    var pickedAt: String? = nil
    /// For "picked" and "offered": who they are.
    var customer: String? = nil

    /// Nil for a reason this version doesn't know. Only what a customer picked needs the workspace's `clock`.
    func text(locale: String?, clock: TaskClock? = nil) -> String? {
        switch reason {
        case "overlap": return AppStrings.translate(locale, "contactsTasks.planWarnOverlap", ["title": title ?? ""])
        case "off": return AppStrings.translate(locale, "contactsTasks.planWarnOff")
        case "hours": return AppStrings.translate(locale, "contactsTasks.planWarnHours")
        case "offered":
            guard let customer, !customer.isBlank else { return AppStrings.translate(locale, "contactsTasks.planWarnOfferedSomebody") }
            return AppStrings.translate(locale, "contactsTasks.planWarnOffered", ["name": customer])
        case "travel":
            let short = String(Int((minutes ?? 0).rounded(.up)))
            return AppStrings.translate(locale, "contactsTasks.planWarnTravel", ["minutes": short])
        case "window": return AppStrings.translate(locale, "contactsTasks.planWarnWindow")
        case "due":
            guard let due else { return nil }
            let day = TimestampFormat.weekdayDate(PlannerClock.day(due), includeYear: false, locale: locale, timeZone: .gmt)
            return AppStrings.translate(locale, "contactsTasks.planWarnDue", ["day": day])
        case "picked":
            return clock.map { VisitOffer.line(pickedAt: pickedAt, name: customer, clock: $0, locale: locale) }
        default: return nil
        }
    }
}

/// Dates and times are the workspace's own: "2026-12-24", "13:00".
struct PlannerBooking: Decodable, Equatable, Identifiable, Sendable {
    let id: String
    let task_id: String
    /// Nil when nobody is going yet.
    let assignee_id: String?
    let date: String
    let start: String
    let end: String
    var warning: PlannerWarning? = nil
}

/// A person's working day, and when they're next free in it.
struct PlannerDay: Decodable, Sendable {
    let off: Bool
    let start: String
    let end: String
    let free: String
    /// A weekend nobody said they work.
    var rest: Bool? = nil

    /// The day with the next free time moved past these visits.
    func after(_ booked: [PlannerBooking]) -> PlannerDay {
        var next = PlannerClock.minutes(from: "00:00", to: free)
        for span in booked.map({ PlannerClock.span($0.start, $0.end) }).sorted(by: { $0.lowerBound < $1.lowerBound }) {
            if span.upperBound <= next { continue }
            if span.lowerBound - next >= shortestGap { break }
            next = span.upperBound
        }
        let isFull = next > PlannerClock.minutes(from: "00:00", to: end) - shortestGap
        return PlannerDay(
            off: off, start: start, end: end, free: isFull ? free : PlannerClock.time("00:00", plus: next), rest: rest
        )
    }
}

/// Whole days, both ends included.
struct TimeOff: Decodable, Equatable, Identifiable, Sendable {
    let id: String
    let from: String
    let to: String
}

struct PlannerPerson: Decodable, Identifiable, Sendable {
    let id: String
    let name: String?
    let hours: [String: DayHours?]
    let own_hours: Bool
    let days: [String: PlannerDay]
    /// Days they are away, from today or the first day loaded on.
    var time_off: [TimeOff]? = nil

    func shownName(locale: String?) -> String {
        guard let name, !name.isBlank else { return AppStrings.translate(locale, "contactsTasks.teammate") }
        return name
    }

    /// The days off this one is part of. A weekday they never work isn't one.
    func away(on date: String) -> TimeOff? { time_off?.first { $0.from <= date && date <= $0.to } }
}

extension PlannerWeek {
    /// Whether somebody is off that day while others work, so that their visits start with whoever is free.
    func needsCover(_ id: String?, on date: String) -> Bool {
        people.contains { $0.id == id && $0.away(on: date) != nil }
            && people.contains { $0.id != id && $0.days[date]?.off != true }
    }
}

extension [PlannerPerson] {
    /// Whether nobody of these can work that day. One of them being off is said beside
    /// their name, and on their visit.
    func areAllOff(on date: String) -> Bool {
        !isEmpty && allSatisfy { $0.days[date]?.off == true }
    }
}

/// The customer who can be texted about a task, by the name somebody typed.
struct CustomerText: Decodable, Equatable, Sendable {
    let customer: String?
}

/// `picked_at` is the time they chose, when somebody has to look at it, and `picked` the visit that makes.
struct OfferedDay: Decodable, Sendable {
    var picked_at: String? = nil
    var picked: PickedVisit? = nil
}

struct PickedVisit: Decodable, Sendable {
    let date: String
    let start: String
    let end: String
}

struct PlannerTask: Decodable, Identifiable, Sendable {
    let id: String
    let title: String
    let due: String?
    let done: Bool
    var booked: Bool
    /// It ran for days the week before, so it may need days in these weeks too.
    var goes_on: Bool? = nil
    /// The last day it was or is booked, once it has had one.
    var last_day: String? = nil
    /// Whose it is and where, as far as is known.
    var place: [String]? = nil
    let minutes: Int?
    let assignee_ids: [String]
    /// Its customer was texted times and picks one.
    var offer: OfferedDay? = nil
    /// Nil when there is no customer to text.
    var customer_text: CustomerText? = nil
    /// It is booked again by itself each time it comes round.
    var repeats: Bool? = nil
    /// How it repeats.
    var `repeat`: TaskRepeatRule? = nil

    /// The visit its customer picked, which isn't booked yet.
    var agreed: PlannerBooking? {
        offer?.picked.map {
            PlannerBooking(id: "", task_id: id, assignee_id: nil, date: $0.date, start: $0.start, end: $0.end)
        }
    }

    var placeLine: String? {
        guard let place, !place.isEmpty else { return nil }
        return place.joined(separator: ", ")
    }

    /// Whether its customer can be texted times to pick from: only for a visit that is new, and just one.
    func canBeOffered(editing: PlannerBooking? = nil, repeats: TaskRepeatChoice? = nil) -> Bool {
        customer_text != nil && !booked && !done && editing == nil && repeats == nil
    }

    var goesOn: Bool { goes_on ?? false }

    func isOverdue(on today: String) -> Bool { due.map { $0 < today } ?? false }
}

struct PlannerWeek: Decodable, Sendable {
    var today: String
    let days: [String]
    var people: [PlannerPerson]
    var tasks: [PlannerTask]
    var bookings: [PlannerBooking]
    let more_tasks: Bool
    /// Today, or the next day with work in it once today has none left.
    var opens_on: String?
    /// Whoever has a visit today they can still be late for.
    var can_run_late: [String]? = nil
    var held: [HeldTime]? = nil
}

/// Who can go, in place of somebody who can't.
struct StandIn {
    /// What keeps somebody from going, and nobody else.
    static let theirOwn: Set<String> = ["overlap", "off", "hours", "offered"]

    let goes: PlannerPerson
    let instead: PlannerPerson
}

/// A time that is out with a customer who hasn't answered.
struct HeldTime: Decodable, Sendable {
    let task_id: String
    let assignee_id: String
    let date: String
    let start: String
    let end: String
    var customer: String? = nil
}

struct SavedBooking: Codable, Equatable, Sendable {
    let id: String
    let task_id: String
    let assignee_id: String?
    let date: String
    let start: String
    let end: String
}

struct TaskCrew: Codable, Equatable, Sendable {
    let task_id: String
    let assignee_ids: [String]
}

struct ReminderChoice: Codable, Equatable, Sendable {
    let task_id: String
    let on: Bool
}

struct BookingChange: Codable, Equatable, Sendable {
    var save: [SavedBooking] = []
    var remove: [String] = []
    /// Only in what the server returns for Undo: who was on each task before, and who is reminded.
    var assignees: [TaskCrew]? = nil
    var reminders: [ReminderChoice]? = nil
    /// Tasks whose customer can be texted about the visit. The answer has the texts, for somebody to send.
    var texts: [String]? = nil
    /// They are told that somebody runs late, and at once.
    var late: Bool? = nil
    /// Do the same to the visits after this one, for a task that repeats.
    var later: Bool? = nil
    var `repeat`: BookingRepeat? = nil
    /// Only in Undo, sent back as it came: what each repeat said before, and when that was saved.
    var series: JSONValue? = nil
    var saved_at: String? = nil

    /// Takes these off the schedule, and with `later` the visits after them.
    static func removing(_ bookings: [PlannerBooking], later: Bool) -> BookingChange {
        BookingChange(remove: bookings.map(\.id), later: later ? true : nil)
    }
}

/// Makes a task repeat from its visit. Without a unit it is what Undo sends back:
/// the task stops repeating and is due when it was before.
struct BookingRepeat: Codable, Equatable, Sendable {
    let task_id: String
    var unit: String? = nil
    var every: Int? = nil
    var due_on: String? = nil
    var due_at: String? = nil
}

struct BookingsRequest: Encodable, Sendable {
    let day: String
    let days = loadedDays
    let task: String?
    let save: [SavedBooking]
    let remove: [String]
    let assignees: [TaskCrew]?
    let reminders: [ReminderChoice]?
    let texts: [String]?
    let late: Bool?
    let later: Bool?
    let `repeat`: BookingRepeat?
    let series: JSONValue?
    let saved_at: String?

    init(day: String, task: String? = nil, change: BookingChange) {
        self.day = day
        self.task = task
        save = change.save
        remove = change.remove
        assignees = change.assignees
        reminders = change.reminders
        texts = change.texts
        late = change.late
        later = change.later
        `repeat` = change.repeat
        series = change.series
        saved_at = change.saved_at
    }
}

struct SavedBookings: Decodable, Sendable {
    let week: PlannerWeek
    let undo: BookingChange
    /// The first problem with what was saved, on whichever day it is.
    let warning: PlannerWarning?
    /// The texts for customers whose visit changed.
    let offers: [TextOffer]?
    /// Every time the task repeats is now booked like this.
    let repeated: Bool?

    /// `message`, and that every repeat is booked like this.
    func news(_ message: String, locale: String?) -> String {
        repeated == true ? message + " " + AppStrings.translate(locale, "contactsTasks.planEveryTime") : message
    }

    /// The tasks it changed. What was taken off is only in what puts it back.
    func tasks(of change: BookingChange) -> [String] { (change.save + undo.save).map(\.task_id) }
}

extension PlannerWeek {
    /// "Booked Sam for Thu Jan 2.", "Booked for Thu Jan 2." for somebody who works alone, or where the visit in `was` went: "Moved to Thu Jan 2, 9 – 11 AM."
    func bookedMessage(_ choice: BookingChoice, was: PlannerBooking? = nil, locale: String?) -> String {
        if let was, choice.dates.count == 1,
           was.date != choice.dates[0] || was.start != choice.times.start || was.end != choice.times.end {
            let day = TimestampFormat.weekdayDate(
                PlannerClock.day(choice.dates[0]), includeYear: false, locale: locale, timeZone: .gmt
            )
            let times = TimestampFormat.clockRange(
                wallClockDate(choice.times.start), wallClockDate(choice.times.end), locale: locale, timeZone: .gmt
            )
            return AppStrings.translate(locale, "contactsTasks.planMoved", ["when": "\(day), \(times)"])
        }
        var when = AppStrings.translate(locale, "contactsTasks.planDayCount", ["count": String(choice.dates.count)])
        if choice.dates.count == 1 {
            let day = PlannerClock.day(choice.dates[0])
            when = TimestampFormat.weekdayDate(day, includeYear: false, locale: locale, timeZone: .gmt)
        }
        if choice.assigneeIds.isEmpty {
            return AppStrings.translate(locale, "contactsTasks.planBookedNobody", ["when": when])
        }
        if people.count == 1, choice.assigneeIds == people.map(\.id) {
            return AppStrings.translate(locale, "contactsTasks.planBookedAlone", ["when": when])
        }
        let names = choice.assigneeIds.map { id in
            person(id)?.shownName(locale: locale) ?? AppStrings.translate(locale, "contactsTasks.teammate")
        }
        let who = namesInWords(names, locale: locale)
        return AppStrings.translate(locale, "contactsTasks.planBooked", ["who": who, "when": when])
    }
}

struct TimeOffRequest: Encodable, Sendable {
    let day: String
    let days = loadedDays
    let assignee_id: String
    let from: String
    let to: String
    /// Nobody is told: they were not told it was gone either.
    let undo: Bool
}

/// What came of saving days off, with the visits still booked on them.
struct SavedTimeOff: Decodable, Sendable {
    let id: String
    let visits: Int
    let first_visit: String?
    let week: PlannerWeek
}

struct RemovedTimeOff: Decodable, Sendable {
    let week: PlannerWeek
}

struct BookingTimes: Equatable, Sendable {
    var start: String
    var end: String
}

/// What the booking sheet holds when it is sent.
struct BookingChoice: Sendable {
    /// The title typed when it's a new task.
    var taskId: String
    /// Empty when nobody is going yet.
    let assigneeIds: [String]
    let dates: [String]
    let times: BookingTimes
    /// Whether the visits after this one change too.
    var later = false
    /// How often the task happens again, when that was chosen here.
    var repeats: TaskRepeatChoice? = nil
}

/// Two times on the clock of the business.
struct VisitTimes: Decodable, Equatable, Sendable {
    let start: String
    let end: String
}

/// One visit of a day being moved, where it lands.
struct MovedVisit: Decodable, Equatable, Sendable {
    /// The bookings it is made of, one for each person.
    var ids: [String]? = nil
    let task_id: String
    let title: String
    let date: String
    let start: String
    let end: String
    let assignee_ids: [String]
    var warning: PlannerWarning? = nil
    /// The time it had, when it has to change.
    var was: VisitTimes? = nil
    /// When somebody runs late: no text reaches this customer.
    var untold: Bool? = nil
    var customer: String? = nil
}

/// One visit "Book all" proposes.
struct FilledVisit: Decodable, Equatable, Sendable {
    let task_id: String
    let title: String
    let date: String
    let start: String
    let end: String
    let assignee_ids: [String]
    /// The same weekday, hours and people as the week before.
    var carried: Bool? = nil
}

extension [FilledVisit] {
    /// A job's visits by their hours and people, in the order they come.
    var alike: [[FilledVisit]] {
        reduce(into: []) { groups, visit in
            let group = groups.firstIndex { group in
                group[0].start == visit.start && group[0].end == visit.end && group[0].assignee_ids == visit.assignee_ids
            }
            if let group { groups[group].append(visit) } else { groups.append([visit]) }
        }
    }
}

/// Where a day's visits land when the day is moved, worked out by the server.
struct DayMove: Decodable, Equatable, Sendable {
    let to: String
    let visits: [MovedVisit]
    let save: [SavedBooking]
    let remove: [String]
    /// Tasks whose customer can be texted about the change.
    let texts: [String]
    /// Days with no room for any of the visits.
    var full: [String]? = nil

    var change: BookingChange { BookingChange(save: save, remove: remove, texts: texts) }
}

/// What the sheet asks for. Without `to`, the server picks the day. The visits of the bookings in
/// `keep` stay where they are. Shared, each visit of `person` goes to whoever is free.
struct DayMoveAsk: Equatable, Sendable {
    let from: String
    var to: String? = nil
    var person: String? = nil
    var giveTo: String? = nil
    var isShared = false
    var keep: [String] = []

    var query: [String: String?] {
        [
            "from": from, "to": to, "person": person, "give_to": giveTo,
            "share": isShared ? "true" : nil, "keep": keep.isEmpty ? nil : keep.joined(separator: ","),
        ]
    }
}

/// A day, a time and somebody for every task still to book, worked out by the server.
struct FilledWeek: Decodable, Equatable, Sendable {
    /// Who the tasks nobody is on went to. Nil when every task already has somebody.
    let people: [String]?
    let visits: [FilledVisit]
    let save: [SavedBooking]
    /// Tasks whose customer can be texted that they are booked.
    let texts: [String]
    /// How many tasks there was no room for.
    let left: Int

    /// How many visits only fit in the week after the one on screen.
    func later(than week: PlannerWeek) -> Int { visits.count { week.isWeekAfter($0.date) } }

    func without(_ tasks: Set<String>) -> FilledWeek {
        FilledWeek(
            people: people,
            visits: visits.filter { !tasks.contains($0.task_id) },
            save: save.filter { !tasks.contains($0.task_id) },
            texts: texts.filter { !tasks.contains($0) },
            left: left
        )
    }

    /// What was worked out, with what somebody chose instead.
    func with(_ chosen: [String: ChosenVisit]) -> FilledWeek {
        let rest = without(Set(chosen.keys))
        let own = chosen.sorted { $0.key < $1.key }.map(\.value)
        return FilledWeek(
            people: people,
            visits: (rest.visits + own.flatMap(\.visits)).sorted { ($0.date, $0.start) < ($1.date, $1.start) },
            save: rest.save + own.flatMap { $0.looked.change(for: $0.choice).save },
            texts: rest.texts + own.map(\.choice.taskId),
            left: left
        )
    }

    var change: BookingChange { BookingChange(save: save, texts: texts) }
}

/// People whose days are the same, drawn once.
struct PlannerRow: Identifiable, Sendable {
    var people: [PlannerPerson]

    var id: String { people[0].id }

    /// "Sam, Mia". A line ends between two names, not inside one.
    func names(locale: String) -> String {
        let names = people.map { $0.shownName(locale: locale) }
        if names.count == 1 { return names[0] }
        return names.map { $0.replacingOccurrences(of: " ", with: "\u{00A0}") }.joined(separator: ", ")
    }
}

/// The day being moved.
struct MovingDay: Identifiable, Sendable {
    let id: String
    /// Whose visits, when it was opened from their row.
    var people: [String] = []
}

/// What the booking sheet opens on.
struct BookingStart: Identifiable, Sendable {
    let id = UUID()
    var taskId: String? = nil
    /// The people whose row was pressed.
    var assigneeIds: [String] = []
    /// The day pressed. Without one, the first day with time left from `from` on.
    var date: String? = nil
    var from: String? = nil
    var booking: PlannerBooking? = nil
    /// The visit another day comes after: the same people, for the same hours.
    var after: PlannerBooking? = nil
    /// When a list that isn't saved yet has it. With a `booking` it moves there.
    var planned: PlannedTime? = nil
}

struct PlannedTime: Equatable, Sendable {
    let dates: [String]
    let times: BookingTimes
    var warning: PlannerWarning? = nil
}

/// What somebody chose instead for a task, with every day that was looked at for it.
struct ChosenVisit: Sendable {
    let choice: BookingChoice
    let looked: PlannerWeek

    var visits: [FilledVisit] {
        choice.dates.map { date in
            FilledVisit(
                task_id: choice.taskId, title: looked.task(choice.taskId)?.title ?? "", date: date,
                start: choice.times.start, end: choice.times.end, assignee_ids: choice.assigneeIds
            )
        }
    }
}

/// A day that is about to be moved, with the visits that stay and the ones somebody gave another place.
struct DayBeingMoved: Sendable {
    let week: PlannerWeek
    /// Everybody on a visit together.
    let crews: [[PlannerBooking]]
    /// The first booking of each visit that stays.
    let keep: [String]
    /// What somebody chose instead, by a visit's first booking.
    let chosen: [String: ChosenVisit]
    let move: DayMove?

    func isKept(_ crew: [PlannerBooking]) -> Bool { keep.contains(crew[0].id) }

    /// Where it goes: what somebody chose, or else what the server worked out.
    func place(_ crew: [PlannerBooking]) -> MovedVisit? {
        let booking = crew[0]
        guard let own = chosen[booking.id]?.visits.first else {
            return move?.visits.first { $0.ids?.contains(booking.id) == true }
        }
        let isSameTime = own.start == booking.start && own.end == booking.end
        return MovedVisit(
            ids: crew.map(\.id), task_id: own.task_id, title: own.title, date: own.date, start: own.start, end: own.end,
            assignee_ids: own.assignee_ids, was: isSameTime ? nil : VisitTimes(start: booking.start, end: booking.end)
        )
    }

    var moving: [(crew: [PlannerBooking], visit: MovedVisit)] {
        crews.compactMap { crew in
            guard !isKept(crew), let visit = place(crew) else { return nil }
            return (crew, visit)
        }
    }

    private func others(_ crew: [PlannerBooking]) -> [(crew: [PlannerBooking], visit: MovedVisit)] {
        moving.filter { $0.crew[0].id != crew[0].id }
    }

    /// What moves beside this visit.
    func besides(_ crew: [PlannerBooking]) -> [FilledVisit] {
        others(crew).map { other in
            let visit = other.visit
            return FilledVisit(
                task_id: visit.task_id, title: visit.title, date: visit.date, start: visit.start, end: visit.end,
                assignee_ids: visit.assignee_ids
            )
        }
    }

    /// The days without the places the other visits leave.
    func without(_ crew: [PlannerBooking], in week: PlannerWeek) -> PlannerWeek {
        let gone = Set(others(crew).flatMap { $0.crew.map(\.id) })
        var week = week
        week.bookings.removeAll { gone.contains($0.id) }
        return week
    }

    func warned(_ visit: MovedVisit, _ crew: [PlannerBooking]) -> MovedVisit {
        var visit = visit
        if let own = chosen[crew[0].id] {
            visit.warning = without(crew, in: own.looked).with(besides(crew)).clash(of: own.choice, editing: crew)
        } else {
            visit.warning = visit.warning ?? week.pastDue(visit.task_id, on: visit.date)
        }
        return visit
    }

    /// What was worked out, with what somebody chose instead.
    func change(_ move: DayMove) -> BookingChange {
        let mine = moving.compactMap { visit in
            chosen[visit.crew[0].id].map { own in
                (crew: visit.crew, change: own.looked.change(for: own.choice, editing: visit.crew))
            }
        }
        let replaced = Set(mine.flatMap { $0.crew.map(\.id) })
        let tasks = mine.map { $0.crew[0].task_id }.filter { !move.texts.contains($0) }
        return BookingChange(
            save: move.save.filter { !replaced.contains($0.id) } + mine.flatMap(\.change.save),
            remove: move.remove.filter { !replaced.contains($0) } + mine.flatMap(\.change.remove),
            texts: move.texts + tasks
        )
    }
}

/// Days as "2026-12-24" and times as "13:00", with no time zone in them.
enum PlannerClock {
    private static let calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        return calendar
    }()

    /// That day at midnight GMT, for `TimestampFormat` with a GMT time zone.
    static func day(_ key: String) -> Date {
        taskDay(key, calendar: calendar) ?? Date(timeIntervalSince1970: 0)
    }

    /// The day a GMT time is on, as `day` gave it.
    static func key(_ date: Date) -> String { taskDateKey(date, calendar: calendar) }

    static func shift(_ key: String, by days: Int) -> String {
        self.key(day(key).addingTimeInterval(Double(days) * 86_400))
    }

    /// The first and the last day of each run of days in a row.
    static func runs(_ days: [String]) -> [ClosedRange<String>] {
        days.reduce(into: []) { runs, day in
            if let run = runs.last, shift(run.upperBound, by: 1) == day {
                runs[runs.count - 1] = run.lowerBound ... day
            } else {
                runs.append(day ... day)
            }
        }
    }

    static func monday(of key: String) -> String {
        let sinceMonday = (calendar.component(.weekday, from: day(key)) + 5) % plannerWeekDays
        return shift(key, by: -sinceMonday)
    }

    /// Pressing a day picks it. Pressing a later one takes every day up to it, and the next press starts again.
    static func daysPicked(_ picked: [String], pressing day: String) -> [String] {
        guard picked.count == 1, let first = picked.first, day >= first else { return [day] }
        if day == first { return [] }
        return Array(sequence(first: first) { $0 < day ? shift($0, by: 1) : nil })
    }

    static func dayNumber(_ key: String) -> String {
        String(Int(key.suffix(2)) ?? 0)
    }

    static func time(_ time: String, plus minutes: Int) -> String {
        wallClockHhmm(wallClockDate(time).addingTimeInterval(Double(minutes % dayMinutes) * 60))
    }

    /// Minutes from midnight, and past it when the end is the next morning.
    static func span(_ start: String, _ end: String) -> Range<Int> {
        let from = minutes(from: "00:00", to: start)
        return from ..< from + minutes(from: start, to: end)
    }

    static func minutes(from start: String, to end: String) -> Int {
        let between = Int(wallClockDate(end).timeIntervalSince(wallClockDate(start))) / 60
        return (between + dayMinutes) % dayMinutes
    }
}

extension PlannerWeek {
    /// The visit with that id, or the one a task has at that time. Nil when somebody moved it since,
    /// and then it can be booked.
    func booking(_ id: String? = nil, of taskId: String, at start: Date, clock: TaskClock) -> PlannerBooking? {
        if let id { return bookings.first { $0.id == id } }
        let day = clock.day(of: start)
        let parts = clock.calendar.dateComponents([.hour, .minute], from: start)
        let time = String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
        return bookings.first { $0.task_id == taskId && $0.date == day && $0.start == time }
    }

    static func query(day: String, task: String? = nil) -> [String: String?] {
        ["day": day, "days": String(loadedDays), "task": task]
    }

    static func hoursBody(day: String, assigneeId: String, hours: [DayForm]?) -> JSONValue {
        var body: [String: JSONValue] = [
            "day": .string(day), "days": .number(Double(loadedDays)), "assignee_id": .string(assigneeId), "hours": .null,
        ]
        if let hours {
            var workingDays: [String: JSONValue] = [:]
            for day in hours where day.enabled {
                workingDays[day.weekday] = .object(["open": .string(day.open), "close": .string(day.close)])
            }
            body["hours"] = .object(workingDays)
        }
        return .object(body)
    }

    func task(_ id: String) -> PlannerTask? { tasks.first { $0.id == id } }

    func person(_ id: String?) -> PlannerPerson? { people.first { $0.id == id } }

    /// Everybody booked on the same task at the same time: one visit, which is moved and changed together.
    func visit(of booking: PlannerBooking) -> [PlannerBooking] {
        guard booking.assignee_id != nil else { return [booking] }
        return bookings.filter {
            $0.id == booking.id || ($0.assignee_id != nil && $0.task_id == booking.task_id
                && $0.date == booking.date && $0.start == booking.start && $0.end == booking.end)
        }
    }

    /// All that can be taken off with a visit: it, and every one of the task's from today on.
    func visitsLeft(with visit: [PlannerBooking]) -> [[PlannerBooking]] {
        guard let taskId = visit.first?.task_id else { return [] }
        let taken = Set(visit.map(\.id))
        return bookings
            .filter { taken.contains($0.id) || ($0.task_id == taskId && $0.date >= today) }
            .map { (first: $0.id, visit: self.visit(of: $0)) }
            .filter { $0.first == $0.visit.first?.id }
            .map(\.visit)
    }

    /// The day to show first. One that was already picked by hand stays.
    func openingDay(from date: String) -> String { date == today ? opens_on ?? today : date }

    /// Whether any of these people has something that day, or anybody when nobody is named.
    /// The task's own visits always count.
    func hasWork(_ people: [String], on date: String, taskId: String? = nil) -> Bool {
        bookings.contains { booking in
            booking.date == date
                && (people.isEmpty || booking.task_id == taskId || people.contains(booking.assignee_id ?? ""))
        }
    }

    /// This week with the days of `more` added, so a booking can be made in any of them.
    func withDays(of more: [PlannerWeek]) -> PlannerWeek {
        more.reduce(self) { all, next in
            let known = Set(all.bookings.map(\.id))
            return PlannerWeek(
                today: all.today,
                days: all.days + next.days.filter { !all.days.contains($0) },
                people: all.people.map { person in
                    let added = next.person(person.id)?.days ?? [:]
                    return PlannerPerson(
                        id: person.id, name: person.name, hours: person.hours, own_hours: person.own_hours,
                        days: person.days.merging(added) { first, _ in first },
                        time_off: person.time_off
                    )
                },
                tasks: all.tasks,
                bookings: all.bookings + next.bookings.filter { !known.contains($0.id) },
                more_tasks: all.more_tasks,
                held: all.held
            )
        }
    }

    /// The week as if these visits were booked too, so that the next one finds its time beside them.
    func with(_ visits: [FilledVisit]) -> PlannerWeek {
        let added = visits.flatMap { visit in
            visit.assignee_ids.map { person in
                PlannerBooking(
                    id: "\(visit.task_id)/\(visit.date)/\(visit.start)/\(person)", task_id: visit.task_id, assignee_id: person,
                    date: visit.date, start: visit.start, end: visit.end
                )
            }
        }
        let all = bookings + added
        return PlannerWeek(
            today: today, days: days,
            people: people.map { person in
                let theirs = all.filter { $0.assignee_id == person.id }
                let filled = Set(added.filter { $0.assignee_id == person.id }.map(\.date))
                let days = Dictionary(uniqueKeysWithValues: person.days.map { date, day in
                    (date, filled.contains(date) ? day.after(theirs.filter { $0.date == date }) : day)
                })
                return PlannerPerson(
                    id: person.id, name: person.name, hours: person.hours, own_hours: person.own_hours,
                    days: days, time_off: person.time_off
                )
            },
            tasks: tasks, bookings: all, more_tasks: more_tasks, held: held
        )
    }

    func bookings(for personId: String?, on date: String) -> [PlannerBooking] {
        bookings.filter { $0.assignee_id == personId && $0.date == date }
    }

    /// People whose days here are exactly the same share a row, so a crew on one task is said
    /// once. Somebody who is free or away has their own. Every client does the same, and
    /// `vectors/planner-rows.json` holds the cases.
    func rows(on dates: [String]) -> [PlannerRow] {
        var rows: [PlannerRow] = []
        var places: [String: Int] = [:]
        for person in people {
            let key = sharedDay(person, on: dates) ?? person.id
            if let place = places[key] {
                rows[place].people.append(person)
            } else {
                places[key] = rows.count
                rows.append(PlannerRow(people: [person]))
            }
        }
        return rows
    }

    /// What has to be the same for two people to share a row. Nil for somebody free or away.
    private func sharedDay(_ person: PlannerPerson, on dates: [String]) -> String? {
        let visits = bookings.filter { $0.assignee_id == person.id && dates.contains($0.date) }
        if visits.isEmpty || dates.contains(where: { person.away(on: $0) != nil }) { return nil }
        let off = dates.map { person.days[$0]?.off == true ? "off" : "on" }
        let booked = visits.map { visit -> String in
            let warning = visit.warning.map { "\($0.reason) \($0.minutes ?? 0) \($0.title ?? "") \($0.customer ?? "")" } ?? ""
            return [visit.date, visit.start, visit.end, visit.task_id, warning].joined(separator: "\n")
        }
        return (off + booked.sorted()).joined(separator: "\n")
    }

    /// Visits that can still move off this day.
    func movable(on date: String) -> [PlannerBooking] {
        date < today ? [] : bookings.filter { $0.date == date && task($0.task_id)?.done == false }
    }

    /// Whether something booked that day still needs somebody, or a problem looked at. An hour outside
    /// the working day, or one a customer may still pick, was chosen knowing that: the visit says it.
    func needsLook(on date: String) -> Bool {
        movable(on: date).contains { booking in
            if booking.assignee_id == nil { return true }
            guard let warning = booking.warning else { return false }
            return !["hours", "offered"].contains(warning.reason)
        }
    }

    /// Past the Sunday of the week on screen. The one after it is loaded too.
    func isWeekAfter(_ date: String) -> Bool {
        days.count > 6 && date > days[6] && date <= PlannerClock.shift(days[6], by: plannerWeekDays)
    }

    /// Open tasks without a day, the soonest due first.
    private var withoutDay: [PlannerTask] {
        tasks.filter { !$0.done && (!$0.booked || $0.goesOn) }.sorted { ($0.due ?? "9999") < ($1.due ?? "9999") }
    }

    /// The ones that wait for somebody to give them a day, a customer's answer first.
    var toBook: [PlannerTask] {
        withoutDay.filter { $0.offer?.picked_at != nil } + withoutDay.filter { $0.offer == nil }
    }

    /// The ones whose day is up to the customer.
    var offered: [PlannerTask] { withoutDay.filter { $0.offer != nil && $0.offer?.picked_at == nil } }

    /// Who a booking starts with: the only person there is, else whoever it was made for,
    /// else the people on the task.
    func likelyPeople(_ start: BookingStart) -> [String] {
        if people.count == 1 { return [people[0].id] }
        if start.planned != nil { return start.assigneeIds }
        if let like = start.booking ?? start.after { return visit(of: like).compactMap(\.assignee_id) }
        if !start.assigneeIds.isEmpty { return start.assigneeIds }
        return (start.taskId.flatMap(task)?.assignee_ids ?? []).filter { person($0) != nil }
    }

    /// With nobody chosen, anybody's time counts.
    private func whoseTime(_ assigneeId: String?) -> [PlannerPerson] {
        assigneeId == nil ? people : people.filter { $0.id == assigneeId }
    }

    /// The first day this person still has time in, from `from` or today on.
    /// A day of rest counts only when it is `from`.
    func nextWorkingDay(_ assigneeId: String?, from: String? = nil) -> String {
        let anyOf = whoseTime(assigneeId)
        let first = from ?? today
        return days.first { date in
            date >= first && anyOf.contains { person in
                guard let day = person.days[date], date == from || day.rest != true else { return false }
                return !day.off && day.free < day.end
            }
        } ?? first
    }

    /// The first day after `date` that this person still has time in.
    func workingDay(_ assigneeId: String?, after date: String) -> String {
        var later = self
        later.today = PlannerClock.shift(date, by: 1)
        return later.nextWorkingDay(assigneeId)
    }

    /// One day starts when the person is next free, or anybody is with nobody going yet.
    /// Several days are whole working days.
    func usualTimes(task: PlannerTask?, assigneeId: String?, dates: [String]) -> BookingTimes {
        let workingFirst = { (a: PlannerDay, b: PlannerDay) in a.off == b.off ? a.free < b.free : b.off }
        guard let first = dates.min(), let day = whoseTime(assigneeId).compactMap({ $0.days[first] }).min(by: workingFirst)
        else {
            return BookingTimes(start: "08:00", end: "10:00")
        }
        if dates.count > 1 { return BookingTimes(start: day.start, end: day.end) }
        return BookingTimes(start: day.free, end: PlannerClock.time(day.free, plus: task?.minutes ?? usualMinutes))
    }

    /// The time that was worked out, also when somebody goes along. On another day, or with somebody
    /// else, a visit that moves keeps the time it has as a `booking`, and so does one the customer
    /// picked, unless somebody is busy then and another time is free. Anything else gets the time
    /// that is free then.
    func timesInPlan(
        _ planned: PlannedTime, who: [String], people: [String], dates: [String], booking: PlannerBooking? = nil
    ) -> BookingTimes {
        if dates == planned.dates, people.isEmpty || people.first == who.first { return planned.times }
        let free = usualTimes(task: nil, assigneeId: people.first, dates: dates).start
        let length = PlannerClock.minutes(from: planned.times.start, to: planned.times.end)
        let next = BookingTimes(start: free, end: PlannerClock.time(free, plus: length))
        guard let booking else { return next }
        func clash(at times: BookingTimes) -> String? {
            self.clash(of: BookingChoice(taskId: booking.task_id, assigneeIds: people, dates: dates, times: times))?.reason
        }
        // The customer said yes to this time, so another one has to solve something.
        let own = BookingTimes(start: booking.start, end: booking.end)
        let solves = clash(at: own) == "overlap" && !["overlap", "hours"].contains(clash(at: next))
        return solves ? next : own
    }

    /// A visit after the day its task is due, while that day can still be met. Moving one of a task
    /// that repeats breaks no promise: the repeat made its due date.
    func pastDue(_ taskId: String, on date: String) -> PlannerWarning? {
        guard let task = task(taskId), let due = task.due, !task.done, task.repeats != true, due >= today, date > due
        else { return nil }
        return PlannerWarning(reason: "due", due: due)
    }

    /// What is wrong with a booking while it is being made. The drive there and the customer's
    /// own hours are only known to the server, so for a visit nobody has changed yet its own
    /// warning counts.
    func clash(of choice: BookingChoice, editing: [PlannerBooking] = []) -> PlannerWarning? {
        let times = choice.times
        let isAsBooked = !editing.isEmpty && choice.dates.count == 1
            && Set(editing.compactMap(\.assignee_id)) == Set(choice.assigneeIds)
            && editing.allSatisfy { $0.date == choice.dates[0] && $0.start == times.start && $0.end == times.end }
        let late = choice.dates.max().flatMap { pastDue(choice.taskId, on: $0) }
        if isAsBooked { return editing.compactMap(\.warning).first ?? late }
        let going = people.filter { choice.assigneeIds.contains($0.id) }
        for date in choice.dates.sorted() where date >= today {
            for person in going {
                if let found = clash(of: person, on: date, times, taskId: choice.taskId) { return found }
            }
        }
        let span = PlannerClock.span(times.start, times.end)
        let maybe = held?.first { time in
            choice.assigneeIds.contains(time.assignee_id) && choice.dates.contains(time.date) && time.task_id != choice.taskId
                && PlannerClock.span(time.start, time.end).overlaps(span)
        }
        if let maybe { return PlannerWarning(reason: "offered", customer: maybe.customer) }
        guard let task = task(choice.taskId), let picked = task.offer?.picked,
              choice.dates != [picked.date] || times.start != picked.start else { return late }
        return PlannerWarning(reason: "picked", pickedAt: task.offer?.picked_at, customer: task.customer_text?.customer)
    }

    /// What keeps this person from going then, when something does.
    func ownClash(of choice: BookingChoice, _ person: PlannerPerson) -> PlannerWarning? {
        let alone = BookingChoice(taskId: choice.taskId, assigneeIds: [person.id], dates: choice.dates, times: choice.times)
        return clash(of: alone).flatMap { StandIn.theirOwn.contains($0.reason) ? $0 : nil }
    }

    /// Who can go at the same time in place of the one the warning is about: somebody on the
    /// task, else whoever goes on visits, with the least to do on those days.
    func standIn(for choice: BookingChoice) -> StandIn? {
        guard let clash = self.clash(of: choice),
              let instead = people.first(where: { choice.assigneeIds.contains($0.id) && ownClash(of: choice, $0) == clash })
        else { return nil }
        let onTask = task(choice.taskId)?.assignee_ids ?? []
        // The lower comes first.
        func rank(_ person: PlannerPerson) -> (Int, Int, Int) {
            let visits = bookings.filter { $0.assignee_id == person.id }
            let minutes = visits.filter { choice.dates.contains($0.date) }
                .reduce(0) { $0 + PlannerClock.minutes(from: $1.start, to: $1.end) }
            return (onTask.contains(person.id) ? 0 : 1, visits.isEmpty ? 1 : 0, minutes)
        }
        return people.filter { !choice.assigneeIds.contains($0.id) && ownClash(of: choice, $0) == nil }
            .min { rank($0) < rank($1) }
            .map { StandIn(goes: $0, instead: instead) }
    }

    private func clash(of person: PlannerPerson, on date: String, _ times: BookingTimes, taskId: String) -> PlannerWarning? {
        let span = PlannerClock.span(times.start, times.end)
        for other in bookings where other.assignee_id == person.id && other.date == date && other.task_id != taskId {
            let theirs = task(other.task_id)
            if theirs?.done != true, PlannerClock.span(other.start, other.end).overlaps(span) {
                return PlannerWarning(reason: "overlap", title: theirs?.title)
            }
        }
        guard let day = person.days[date] else { return nil }
        if day.off { return PlannerWarning(reason: "off") }
        let hours = PlannerClock.span(day.start, day.end)
        let isOutside = span.lowerBound < hours.lowerBound || span.upperBound > hours.upperBound
        return isOutside && hasBusinessHours(person.hours) ? PlannerWarning(reason: "hours") : nil
    }

    /// One booking per person per day. A booking already there is changed rather than doubled,
    /// and one with nobody on it is filled first.
    func change(for choice: BookingChoice, editing: [PlannerBooking] = []) -> BookingChange {
        let going: [String?] = choice.assigneeIds.isEmpty ? [nil] : choice.assigneeIds
        let edited = Set(editing.map(\.id))
        // Bookings no longer needed where they were. A person's own is used again first.
        var spare = editing.filter { !going.contains($0.assignee_id) || !choice.dates.contains($0.date) }
        var change = BookingChange()
        for date in choice.dates.sorted() {
            let sameDay = bookings.filter { $0.task_id == choice.taskId && $0.date == date }
            var open = sameDay.filter { $0.assignee_id == nil && !edited.contains($0.id) }
            for assigneeId in going {
                let booked = { (candidate: PlannerBooking) in
                    candidate.assignee_id == assigneeId && candidate.date == date
                }
                var id = (editing.first(where: booked) ?? sameDay.first(where: booked))?.id
                if id == nil, !open.isEmpty { id = open.removeFirst().id }
                if id == nil, !spare.isEmpty {
                    id = spare.remove(at: spare.firstIndex { $0.assignee_id == assigneeId } ?? 0).id
                }
                change.save.append(SavedBooking(
                    id: id ?? UUID().uuidString.lowercased(), task_id: choice.taskId, assignee_id: assigneeId,
                    date: date, start: choice.times.start, end: choice.times.end
                ))
            }
        }
        change.remove = spare.map(\.id)
        if choice.later { change.later = true }
        if let rule = choice.repeats?.draft {
            change.repeat = BookingRepeat(task_id: choice.taskId, unit: rule.unit, every: rule.every)
        }
        change.texts = [choice.taskId]
        return change
    }

    /// The week as it will be, shown until the server answers.
    func applying(_ change: BookingChange) -> PlannerWeek {
        let replaced = Set(change.remove + change.save.map(\.id))
        let bookedTasks = Set(change.save.map(\.task_id))
        var next = self
        next.tasks = tasks.map { task in
            guard bookedTasks.contains(task.id) else { return task }
            var booked = task
            booked.booked = true
            booked.goes_on = false
            return booked
        }
        let added = change.save.map {
            PlannerBooking(id: $0.id, task_id: $0.task_id, assignee_id: $0.assignee_id,
                           date: $0.date, start: $0.start, end: $0.end)
        }
        next.bookings = (bookings.filter { !replaced.contains($0.id) } + added)
            .sorted { ($0.date, $0.start) < ($1.date, $1.start) }
        return next
    }
}
