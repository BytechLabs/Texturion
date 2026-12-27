import Foundation

struct QueuedTaskTiming: Equatable {
    let text: TimedText
    let late: Bool
    /// Going there at a time, rather than having it done by one.
    var booked = false
}

/// "Booked today 9 AM", "Sam is booked Fri 9 AM" or "Due tomorrow". Nil when nothing is
/// planned. The web twin is `taskTiming` in `task-rows.tsx`.
func queuedTaskTiming(_ task: some QueuedTask, clock: TaskClock, locale: String?) -> QueuedTaskTiming? {
    func say(_ key: String, _ vars: [String: String] = [:]) -> String {
        AppStrings.translate(locale, key, vars)
    }
    /// VoiceOver gets the whole date and time.
    func timed(
        _ when: TaskWhen, late: Bool = false, booked: Bool = false, sentence: (String) -> String
    ) -> QueuedTaskTiming {
        let drawn = formatWhen(when, clock: clock, underHeading: false, locale: locale)
        let spoken = when.at.map { TimestampFormat.exact(encodeDueAt($0), locale: locale, timeZone: clock.timeZone) } ?? drawn
        return QueuedTaskTiming(
            text: TimedText(visible: sentence(drawn), spoken: sentence(spoken)), late: late, booked: booked
        )
    }

    if task.calendar_hold == true {
        let hold = say("contactsTasks.calendarHold")
        return QueuedTaskTiming(text: TimedText(visible: hold, spoken: hold), late: true)
    }
    if let teammate = task.teammate_visit, let visit = visitWhen(teammate.starts_at, clock: clock) {
        let name = teammate.name ?? say("inbox.teammateFallback")
        return timed(visit, booked: true) { say("inbox.forYouTeammateVisit", ["name": name, "when": $0]) }
    }
    guard let when = taskWhen(
        scheduledAt: task.scheduled_at, dueOn: task.due_on, dueAt: task.due_at, clock: clock
    ) else { return nil }
    if when.booked {
        return timed(when, booked: true) { say("contactsTasks.bookedWhen", ["when": $0]) }
    }
    if task.overdue {
        return timed(when, late: true) { say("inbox.forYouWhyOverdueSince", ["when": $0]) }
    }
    return timed(when) { say("contactsTasks.dueWhen", ["when": $0]) }
}

/// "Maria Alvarez, 14 Birch Lane"
func queuedTaskPlace(_ task: some QueuedTask) -> String {
    [task.customer, task.address].compactMap { $0 }.filter { !$0.isBlank }.joined(separator: ", ")
}

extension ForYou {
    /// Without a reminder that is dealt with. A customer who waits as well is still on it.
    func withoutReminder(_ conversationId: String) -> ForYou {
        var left = self
        left.follow_ups.removeAll { $0.conversation_id == conversationId }
        return left
    }

    /// The queue as it will be once my task is done, so the row goes on the tap.
    func withoutMyTask(_ taskId: String) -> ForYou {
        guard my_tasks.contains(where: { $0.task_id == taskId }) else { return self }
        var left = self
        left.my_tasks.removeAll { $0.task_id == taskId }
        if var totals = left.totals {
            totals.my_tasks = max(0, totals.my_tasks - 1)
            left.totals = totals
        }
        return left
    }
}
