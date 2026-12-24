import Foundation

/// A due date on the phone's own clock. Without a time it's any time that day.
struct TaskDue: Equatable, Sendable {
    /// "2026-12-24"
    let day: String
    /// Set when a time was given.
    let at: Date?

    init(day: String) {
        self.day = day
        at = nil
    }

    init(at: Date) {
        day = taskDateKey(at)
        self.at = at
    }

    /// A day on its own wins over an exact time.
    init?(dueOn: String?, dueAt: String?) {
        if let dueOn {
            self.init(day: dueOn)
        } else if let at = parseWireTimestamp(dueAt) {
            self.init(at: at)
        } else {
            return nil
        }
    }

    var when: TaskWhen { TaskWhen(day: day, at: at, booked: false) }

    func isPast(now: Date = Date()) -> Bool {
        if let at { return at < now }
        return day < taskDateKey(now)
    }

    /// The same time on another day, or that day with no time.
    static func on(_ day: String, sameTimeAs time: Date?) -> TaskDue {
        guard let time, let midnight = taskDay(day) else { return TaskDue(day: day) }
        let calendar = Calendar(identifier: .gregorian)
        let clock = calendar.dateComponents([.hour, .minute], from: time)
        let at = calendar.date(
            bySettingHour: clock.hour ?? 0, minute: clock.minute ?? 0, second: 0, of: midnight
        )
        return at.map { TaskDue(at: $0) } ?? TaskDue(day: day)
    }

    /// Keeps the time, unless it has already passed on that day.
    static func on(_ day: String, keeping time: Date?, now: Date = Date()) -> TaskDue {
        let due = on(day, sameTimeAs: time)
        return due.isPast(now: now) ? TaskDue(day: day) : due
    }
}

/// The days people pick most, offered wherever a due date can change.
func quickDueDays(from today: String) -> [(choice: DueChoice, day: String)] {
    [
        (.today, today),
        (.tomorrow, PlannerClock.shift(today, by: 1)),
        (.nextWeek, nextMonday(after: today)),
    ]
}

/// As the API takes it. A null `due_at` clears either kind.
func taskDueFields(_ due: TaskDue?) -> [String: JSONValue] {
    guard let due else { return ["due_at": .null] }
    guard let at = due.at else { return ["due_on": .string(due.day)] }
    return ["due_at": .string(encodeDueAt(at))]
}

/// The day a "Next week" button means: Monday.
func nextMonday(after day: String) -> String {
    PlannerClock.shift(PlannerClock.monday(of: day), by: plannerWeekDays)
}
