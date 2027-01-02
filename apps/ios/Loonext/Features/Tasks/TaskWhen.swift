import Foundation

/// The headings of the task list, in order. The web keeps the same rules in `task-when.ts`.
enum TaskDayGroup: CaseIterable, Sendable {
    case overdue, today, tomorrow, thisWeek, nextWeek, later, noDate

    var titleKey: String {
        switch self {
        case .overdue: return "contactsTasks.overdue"
        case .today: return "contactsTasks.today"
        case .tomorrow: return "contactsTasks.tomorrow"
        case .thisWeek: return "contactsTasks.thisWeek"
        case .nextWeek: return "contactsTasks.nextWeek"
        case .later: return "contactsTasks.later"
        case .noDate: return "contactsTasks.noDate"
        }
    }

    /// A row under one of these leaves the day out.
    var namesDay: Bool { self == .today || self == .tomorrow }
}

/// The one day a task is listed under, on the business's clock.
struct TaskWhen: Equatable, Sendable {
    /// "2026-12-24"
    let day: String
    /// Set when a time was given.
    let at: Date?
    let booked: Bool
}

struct DatedTask: Identifiable, Sendable {
    let task: TaskItem
    let when: TaskWhen?
    let overdue: Bool

    var id: String { task.id }

    init(_ task: TaskItem, clock: TaskClock) {
        self.task = task
        when = taskWhen(task, clock: clock)
        overdue = isOverdue(task, clock: clock)
        let due = task.done || task.`repeat` != nil ? nil : taskWhen(
            scheduledAt: nil, dueOn: task.due_on, dueAt: task.due_at, clock: clock
        )?.day
        let visit = visitWhen(task.scheduled_at, clock: clock)?.day
        dueBeforeVisit = due.flatMap { day in day >= clock.today && visit.map { $0 > day } == true ? day : nil }
    }

    /// The day it is due, when its visit comes later and that day can still be met. A task that
    /// repeats breaks no promise: the repeat made its due date.
    let dueBeforeVisit: String?

    /// A visit that has passed isn't late.
    var isLate: Bool { overdue && when?.booked == false }

    /// "Due Fri 9 AM", "Was due Dec 24", or "Fri 9 AM" for a visit. "Done Dec 24" once it is done.
    /// Under "Overdue" and "Done" the date is enough.
    /// `inItsWeek` is for a list whose headings say which week.
    func whenWords(
        clock: TaskClock, underHeading: Bool = false, inItsWeek: Bool = false, locale: String?
    ) -> String? {
        if task.done {
            guard let day = doneWhen(task.done_at, clock: clock)?.day else { return nil }
            let done = TaskWhen(day: day, at: nil, booked: false)
            let said = formatWhen(done, clock: clock, underHeading: false, locale: locale)
            if underHeading { return said.capitalizedFirst }
            return AppStrings.translate(locale, "contactsTasks.doneWhen", ["when": said])
        }
        guard let when else { return nil }
        let said = formatWhen(
            when, clock: clock, underHeading: underHeading && !isLate, inItsWeek: inItsWeek, locale: locale
        )
        // Under its own day its word is enough: a bare time there is a visit, with somebody going.
        if said.isEmpty { return AppStrings.translate(locale, "contactsTasks.dueOnly") }
        if when.booked { return task.teammate_visit.map { teammateTiming($0, said, locale: locale) } ?? said }
        if overdue && underHeading { return said.prefix(1).uppercased() + said.dropFirst() }
        return AppStrings.translate(
            locale, overdue ? "thread.leadWasDue" : "contactsTasks.dueWhen", ["when": said]
        )
    }

    /// The same where visits stand among other work, so they say what they are: "Booked Fri 9 AM", "Was booked Dec 22".
    func namedWhenWords(clock: TaskClock, locale: String?) -> String? {
        guard let when, when.booked, !task.done else { return whenWords(clock: clock, locale: locale) }
        let said = formatWhen(when, clock: clock, underHeading: false, locale: locale)
        let key = when.day < clock.today ? "thread.leadWasBooked" : "contactsTasks.bookedWhen"
        return AppStrings.translate(locale, key, ["when": said])
    }
}

/// "Sam is booked Fri 9 AM": a visit to somebody's work that a colleague goes to.
func teammateTiming(_ visit: TeammateVisit, _ when: String, locale: String?) -> String {
    let name = visit.name?.split(separator: " ").first.map(String.init) ?? AppStrings.translate(locale, "inbox.teammateFallback")
    return AppStrings.translate(locale, "inbox.forYouTeammateVisit", ["name": name, "when": when])
}

struct GroupedTasks: Identifiable, Sendable {
    let group: TaskDayGroup
    let rows: [DatedTask]

    var id: TaskDayGroup { group }
}

func visitWhen(_ startsAt: String?, clock: TaskClock) -> TaskWhen? {
    parseWireTimestamp(startsAt).map { TaskWhen(day: clock.day(of: $0), at: $0, booked: true) }
}

/// When it was finished. A row says the day, its own page the time too.
func doneWhen(_ doneAt: String?, clock: TaskClock) -> TaskWhen? {
    parseWireTimestamp(doneAt).map { TaskWhen(day: clock.day(of: $0), at: $0, booked: false) }
}

/// While a visit is still to come, it is the task's date.
func hasVisitAhead(_ task: TaskItem, clock: TaskClock) -> Bool {
    guard let visit = visitWhen(task.scheduled_at, clock: clock) else { return false }
    return visit.day >= clock.today
}

/// A booking still to come wins over the due date, which wins over a visit that has passed.
func taskWhen(scheduledAt: String?, dueOn: String?, dueAt: String?, clock: TaskClock) -> TaskWhen? {
    let booking = visitWhen(scheduledAt, clock: clock)
    if let booking, booking.day >= clock.today { return booking }
    if let dueOn { return TaskWhen(day: dueOn, at: nil, booked: false) }
    if let due = parseWireTimestamp(dueAt) {
        return TaskWhen(day: clock.day(of: due), at: due, booked: false)
    }
    return booking
}

func taskWhen(_ task: TaskItem, clock: TaskClock) -> TaskWhen? {
    taskWhen(scheduledAt: task.scheduled_at, dueOn: task.due_on, dueAt: task.due_at, clock: clock)
}

func taskGroup(_ row: DatedTask, clock: TaskClock) -> TaskDayGroup {
    guard let when = row.when else { return .noDate }
    let today = clock.today
    if when.day < today || (row.overdue && !when.booked) { return .overdue }
    if when.day == today { return .today }
    if when.day == PlannerClock.shift(today, by: 1) { return .tomorrow }
    let monday = nextMonday(after: today)
    if when.day < monday { return .thisWeek }
    return when.day < nextMonday(after: monday) ? .nextWeek : .later
}

/// Soonest first. A task with no time follows the timed ones on its day.
func groupTasks(_ tasks: [TaskItem], clock: TaskClock) -> [GroupedTasks] {
    let rows = tasks.map { DatedTask($0, clock: clock) }
    let groups = Dictionary(grouping: rows) { taskGroup($0, clock: clock) }
    return TaskDayGroup.allCases.compactMap { group in
        groups[group].map { GroupedTasks(group: group, rows: soonestFirst($0)) }
    }
}

/// `sorted` may reorder equals, so the order they came in breaks a tie.
private func soonestFirst(_ rows: [DatedTask]) -> [DatedTask] {
    func order(_ place: Int) -> (String, Date, Int) {
        let when = rows[place].when
        return (when?.day ?? "", when?.at ?? .distantFuture, place)
    }
    return rows.indices.sorted { order($0) < order($1) }.map { rows[$0] }
}

/// "9 AM", or "9 AM EST" when `phone`'s own clock says something else.
func taskTime(_ at: Date, clock: TaskClock, locale: String?, phone: TimeZone = .current) -> String {
    let time = TimestampFormat.briefClock(at, locale: locale, timeZone: clock.timeZone)
    guard TaskClock(now: at, in: clock.timeZone).isElsewhere(from: phone) else { return time }
    return time + " " + TimestampFormat.zoneSign(at, locale: locale, timeZone: clock.timeZone)
}

/// "9 AM", "Fri 9 AM" or "Jan 8, 9 AM", worded to follow "Due". `underHeading` leaves out a day the heading already says.
/// `signed` is off for a time that another one after it gives the zone of. `inItsWeek` is on below a heading that says
/// which week. Anywhere else "Fri" is the Friday to come, and one after that has its date.
func formatWhen(
    _ when: TaskWhen, clock: TaskClock, underHeading: Bool, signed: Bool = true, inItsWeek: Bool = false,
    locale: String?, phone: TimeZone = .current
) -> String {
    let time = when.at.map { at in
        signed
            ? taskTime(at, clock: clock, locale: locale, phone: phone)
            : TimestampFormat.briefClock(at, locale: locale, timeZone: clock.timeZone)
    }
    if underHeading { return time ?? "" }

    let today = clock.today
    let day = PlannerClock.day(when.day)
    let nearby = when.day > today && when.day < (inItsWeek
        ? PlannerClock.shift(PlannerClock.monday(of: today), by: 2 * plannerWeekDays)
        : PlannerClock.shift(today, by: plannerWeekDays))
    var between = " "
    let named: String
    if when.day == today {
        named = AppStrings.translate(locale, "contactsTasks.onToday")
    } else if when.day == PlannerClock.shift(today, by: 1) {
        named = AppStrings.translate(locale, "contactsTasks.onTomorrow")
    } else if nearby {
        named = TimestampFormat.shortWeekday(day, locale: locale, timeZone: .gmt)
    } else {
        let halfYear: TimeInterval = 183 * 86_400
        named = TimestampFormat.shortDate(
            day, includeYear: abs(day.timeIntervalSince(clock.now)) > halfYear, locale: locale, timeZone: .gmt
        )
        between = ", "
    }
    return time.map { named + between + $0 } ?? named
}
