import Foundation

/// #693: the repeat a person is building, before it becomes a request body.
///
/// Pure on purpose: what the sheet offers and what it sends are decided here,
/// where a test can reach them without a screen.

enum TaskMonthMode: String, Sendable {
    /// "On day 15."
    case day
    /// "On the second Tuesday."
    case nth
}

/// How long until finished work is done again, in months.
let taskAgainAfter = [3, 6, 12]

/// Each one is agreed on before it is booked, so the next one comes without a visit.
func taskAgainBody(months: Int) -> JSONValue {
    let rule = TaskRepeatDraft(kind: TaskRepeatKind.afterDone, unit: TaskRepeatUnit.month, every: months)
    guard case .object(var fields) = rule.wireBody(due: nil) else { return .null }
    fields["books_itself"] = .bool(false)
    return .object(["repeat": .object(fields)])
}

/// `due` below is a day like "2026-12-24": the weekday, the day of the month and
/// the week a repeat means are the ones the task is due on.
struct TaskRepeatDraft: Equatable, Sendable {
    var kind: String = TaskRepeatKind.schedule
    var unit: String = TaskRepeatUnit.week
    var every: Int = 1
    /// ISO weekdays, 1 = Monday. Empty means the day the task is due.
    var weekdays: [Int] = []
    var monthMode: TaskMonthMode = .day
    /// "never", "on" or "after".
    var endsKind: String = "never"
    var endsOn: Date = Date()
    var endsAfter: Int = 5
    var paused: Bool = false
    var remindCustomer: Bool? = nil

    /// The units each kind offers. After-done never uses a year.
    static func units(for kind: String) -> [String] {
        kind == TaskRepeatKind.afterDone
            ? [TaskRepeatUnit.day, TaskRepeatUnit.week, TaskRepeatUnit.month]
            : [TaskRepeatUnit.day, TaskRepeatUnit.week, TaskRepeatUnit.month, TaskRepeatUnit.year]
    }

    /// Where the full form starts. A customer's task usually comes back some time
    /// after it is done; any other keeps to a schedule.
    static func starting(hasCustomer: Bool) -> TaskRepeatDraft {
        guard hasCustomer else { return TaskRepeatDraft() }
        return TaskRepeatDraft(kind: TaskRepeatKind.afterDone, unit: TaskRepeatUnit.month)
    }

    /// Switch kind, moving a unit the new kind does not offer to the nearest one
    /// it does.
    mutating func setKind(_ next: String) {
        kind = next
        if !Self.units(for: next).contains(unit) { unit = TaskRepeatUnit.month }
    }

    /// The day a schedule starts when the task has no due date: today, or the
    /// next of the weekdays chosen.
    func firstDay(today: String) -> String? {
        guard kind == TaskRepeatKind.schedule else { return nil }
        guard unit == TaskRepeatUnit.week, !weekdays.isEmpty else { return today }
        let week = (0 ..< plannerWeekDays).map { PlannerClock.shift(today, by: $0) }
        return week.first { day in
            taskDay(day).map { weekdays.contains(isoWeekday($0)) } ?? false
        } ?? today
    }

    /// The `repeat` object for POST /v1/tasks and PATCH /v1/tasks/:id.
    func wireBody(due: String?) -> JSONValue {
        let rule = asRule(due: due)
        var object: [String: JSONValue] = [
            "kind": .string(rule.kind),
            "unit": .string(rule.unit),
            "every": .number(Double(rule.interval)),
            "paused": .bool(paused),
        ]
        if let remindCustomer, kind == TaskRepeatKind.schedule {
            object["remind_customer"] = .bool(remindCustomer)
        }
        if let days = rule.weekdays { object["weekdays"] = .array(days.map { .number(Double($0)) }) }
        if let day = rule.month_day { object["month_day"] = .number(Double(day)) }
        if let nth = rule.nth, let weekday = rule.nth_weekday {
            object["nth"] = .number(Double(nth))
            object["nth_weekday"] = .number(Double(weekday))
        }
        var ends: [String: JSONValue] = ["kind": .string(rule.ends?.kind ?? "never")]
        if let on = rule.ends?.on { ends["on"] = .string(on) }
        if let after = rule.ends?.after { ends["after"] = .number(Double(after)) }
        object["ends"] = .object(ends)
        return .object(object)
    }

    /// This draft as the rule the server would send back, so the one summary
    /// function words both.
    func asRule(due: String?) -> TaskRepeatRule {
        let sendUnit = Self.units(for: kind).contains(unit) ? unit : TaskRepeatUnit.month
        var rule = TaskRepeatRule(
            kind: kind, unit: sendUnit, every: min(max(every, 1), 99), paused: paused, stopped: false
        )
        switch endsKind {
        case "on":
            rule.ends = TaskRepeatEnds(kind: "on", on: Self.dayString(endsOn), after: nil)
        case "after":
            rule.ends = TaskRepeatEnds(kind: "after", on: nil, after: max(endsAfter, 1))
        default:
            rule.ends = TaskRepeatEnds(kind: "never", on: nil, after: nil)
        }
        guard kind == TaskRepeatKind.schedule else { return rule }

        let anchor = due.flatMap { taskDay($0) }
        if sendUnit == TaskRepeatUnit.week {
            var days = Set(weekdays)
            if days.isEmpty, let anchor { days.insert(isoWeekday(anchor)) }
            rule.weekdays = days.isEmpty ? nil : days.sorted()
        }
        if sendUnit == TaskRepeatUnit.month, let anchor {
            if monthMode == .nth {
                rule.nth = Self.nthOfMonth(anchor)
                rule.nth_weekday = isoWeekday(anchor)
            } else {
                rule.month_day = Calendar(identifier: .gregorian).component(.day, from: anchor)
            }
        }
        return rule
    }

    /// 1 to 4, or -1 for the last, of this weekday in its month.
    static func nthOfMonth(_ date: Date) -> Int {
        let calendar = Calendar(identifier: .gregorian)
        let day = calendar.component(.day, from: date)
        let days = calendar.range(of: .day, in: .month, for: date)?.count ?? 31
        return day + 7 > days ? -1 : (day - 1) / 7 + 1
    }

    // MARK: Dates

    /// "YYYY-MM-DD" in the Gregorian calendar and the caller's time zone, so the
    /// day a person picked is the day that is sent.
    static func dayString(_ date: Date, calendar: Calendar = .current) -> String {
        dayFormatter(calendar).string(from: date)
    }

    static func parseDay(_ text: String, calendar: Calendar = .current) -> Date? {
        dayFormatter(calendar).date(from: text)
    }

    private static func dayFormatter(_ calendar: Calendar) -> DateFormatter {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        var gregorian = Calendar(identifier: .gregorian)
        gregorian.timeZone = calendar.timeZone
        formatter.calendar = gregorian
        formatter.timeZone = calendar.timeZone
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter
    }
}

extension TaskRepeatDraft {
    /// Edit what is already there. A repeat on the day the task is due keeps following it.
    init(rule: TaskRepeatRule, due: String?, calendar: Calendar = .current) {
        self.init()
        kind = rule.kind
        unit = rule.unit
        every = rule.interval
        let days = Set(rule.weekdays ?? [])
        let dueWeekday = due.flatMap { taskDay($0) }.map { isoWeekday($0) }
        if days != Set([dueWeekday].compactMap { $0 }) { weekdays = days.sorted() }
        monthMode = rule.nth == nil ? .day : .nth
        if let ends = rule.ends {
            endsKind = ends.kind
            if let on = ends.on, let date = Self.parseDay(on, calendar: calendar) {
                endsOn = date
            }
            if let after = ends.after { endsAfter = after }
        }
        paused = rule.isPaused
        remindCustomer = rule.remind_customer
    }
}

/// ISO weekday (1 = Monday ... 7 = Sunday) of a date. Calendar weekdays run
/// Sunday = 1, so the shift is the same one the calendar grid uses.
func isoWeekday(_ date: Date, calendar: Calendar = .current) -> Int {
    (calendar.component(.weekday, from: date) + 5) % 7 + 1
}
