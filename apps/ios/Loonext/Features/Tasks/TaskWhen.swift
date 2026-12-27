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

/// The one day a task is listed under, on the phone's clock.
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

    init(_ task: TaskItem, now: Date) {
        self.task = task
        when = taskWhen(task, now: now)
        overdue = isOverdue(task, now: now)
    }

    /// A visit that has passed isn't late.
    var isLate: Bool { overdue && when?.booked == false }

    /// "Due Fri 9 AM", "Was due Dec 24", or "Fri 9 AM" for a visit. Nothing once it is done.
    /// Under "Overdue" the date is enough.
    func whenWords(now: Date, underHeading: Bool = false, locale: String?) -> String? {
        guard !task.done, let when else { return nil }
        let said = formatWhen(when, now: now, underHeading: underHeading && !overdue, locale: locale)
        if said.isEmpty { return nil }
        if when.booked { return said }
        if overdue && underHeading { return said.prefix(1).uppercased() + said.dropFirst() }
        return AppStrings.translate(
            locale, overdue ? "thread.leadWasDue" : "contactsTasks.dueWhen", ["when": said]
        )
    }
}

struct GroupedTasks: Identifiable, Sendable {
    let group: TaskDayGroup
    let rows: [DatedTask]

    var id: TaskDayGroup { group }
}

func visitWhen(_ startsAt: String?) -> TaskWhen? {
    parseWireTimestamp(startsAt).map { TaskWhen(day: taskDateKey($0), at: $0, booked: true) }
}

/// While a visit is still to come, it is the task's date.
func hasVisitAhead(_ task: TaskItem, now: Date) -> Bool {
    guard let visit = visitWhen(task.scheduled_at) else { return false }
    return visit.day >= taskDateKey(now)
}

/// A booking still to come wins over the due date, which wins over a visit that has passed.
func taskWhen(scheduledAt: String?, dueOn: String?, dueAt: String?, now: Date) -> TaskWhen? {
    let booking = visitWhen(scheduledAt)
    if let booking, booking.day >= taskDateKey(now) { return booking }
    if let dueOn { return TaskWhen(day: dueOn, at: nil, booked: false) }
    if let due = parseWireTimestamp(dueAt) {
        return TaskWhen(day: taskDateKey(due), at: due, booked: false)
    }
    return booking
}

func taskWhen(_ task: TaskItem, now: Date) -> TaskWhen? {
    taskWhen(scheduledAt: task.scheduled_at, dueOn: task.due_on, dueAt: task.due_at, now: now)
}

func taskGroup(_ row: DatedTask, now: Date) -> TaskDayGroup {
    guard let when = row.when else { return .noDate }
    let today = taskDateKey(now)
    if when.day < today || (row.overdue && !when.booked) { return .overdue }
    if when.day == today { return .today }
    if when.day == PlannerClock.shift(today, by: 1) { return .tomorrow }
    let monday = nextMonday(after: today)
    if when.day < monday { return .thisWeek }
    return when.day < nextMonday(after: monday) ? .nextWeek : .later
}

/// Soonest first. A task with no time follows the timed ones on its day.
func groupTasks(_ tasks: [TaskItem], now: Date) -> [GroupedTasks] {
    let rows = tasks.map { DatedTask($0, now: now) }
    let groups = Dictionary(grouping: rows) { taskGroup($0, now: now) }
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

/// "9 AM", "Fri 9 AM" or "Jan 8, 9 AM", worded to follow "Due". `underHeading` leaves out a day the heading already says.
/// `timeZone` is the clock `when.day` is on, when it isn't this device's.
func formatWhen(
    _ when: TaskWhen, now: Date, underHeading: Bool, locale: String?, timeZone: TimeZone = .current
) -> String {
    let time = when.at.map { TimestampFormat.briefClock($0, locale: locale, timeZone: timeZone) }
    if underHeading { return time ?? "" }

    let today = dayKey(now, in: timeZone)
    let day = PlannerClock.day(when.day)
    let nearby = when.day > today
        && when.day < PlannerClock.shift(PlannerClock.monday(of: today), by: 2 * plannerWeekDays)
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
            day, includeYear: abs(day.timeIntervalSince(now)) > halfYear, locale: locale, timeZone: .gmt
        )
        between = ", "
    }
    return time.map { named + between + $0 } ?? named
}

/// The calendar day an instant falls on, on that clock.
func dayKey(_ date: Date, in timeZone: TimeZone) -> String {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone
    return taskDateKey(date, calendar: calendar)
}
