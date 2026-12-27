import Foundation

/// Pure task display/encoding helpers — the Swift siblings of the web's
/// task-format.ts / task-activity.ts and the Android TaskFormat.kt, kept
/// dependency-free for unit tests. Due dates go amber ONLY when overdue
/// (never a red scare), and only for a not-done task.
///
/// `parseWireTimestamp`, `isOverdue`, and `formatDue` live in
/// Support/Format.swift (shared with the other tabs) — this file adds the
/// tasks-only pieces on top.

let taskTitleMax = 500
let taskDescriptionMax = 5000
let noteBodyMax = 4096
let noteFileMaxBytes = 25 * 1024 * 1024

/// Encode a picked due date as ISO 8601 WITH the zone's UTC offset at that
/// instant (the API requires an offset-bearing string; "Z" only when the zone
/// genuinely is UTC). Example: 2026-07-15 15:00 in America/Toronto →
/// "2026-07-15T15:00:00-04:00".
func encodeDueAt(_ date: Date, timeZone: TimeZone = .current) -> String {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime]
    formatter.timeZone = timeZone
    return formatter.string(from: date)
}

/// "3:00 PM" / "Jul 8, 9:00 AM" for a due-set activity line, from the shared timestamp rule.
func dueSentenceTime(_ iso: String, now: Date = Date(), calendar: Calendar = .current) -> String {
    TimestampFormat.label(iso, style: .long, now: now, timeZone: calendar.timeZone)
}

/// #693: read a repeat rule out of the summary object an activity event carries.
/// Nil when the object has no kind and unit.
func taskRepeatRule(from value: JSONValue?) -> TaskRepeatRule? {
    guard let object = value?.objectValue,
          let kind = object["kind"]?.stringValue,
          let unit = object["unit"]?.stringValue else { return nil }
    return TaskRepeatRule(
        kind: kind,
        unit: unit,
        every: object["every"]?.intValue,
        weekdays: object["weekdays"]?.arrayValue?.compactMap { $0.intValue },
        month_day: object["month_day"]?.intValue,
        nth: object["nth"]?.intValue,
        nth_weekday: object["nth_weekday"]?.intValue,
        ends: object["ends_kind"]?.stringValue.map {
            TaskRepeatEnds(kind: $0, on: object["ends_on"]?.stringValue, after: object["ends_after"]?.intValue)
        },
        paused: object["paused"]?.boolValue,
        stopped: object["stopped"]?.boolValue,
        id: nil
    )
}

/// A quiet human sentence for one task_* activity event, ported from the
/// web's taskEventSentence so the clients read identically. `by` is the
/// resolved actor name (fall back to "Loonext" for system); `memberName`
/// resolves the assigned-to user id. Unknown types return nil — skip the row.
func taskEventSentence(
    _ item: TaskActivityItem,
    by: String,
    memberName: (String?) -> String?,
    now: Date = Date(),
    calendar: Calendar = .current
) -> String? {
    func payloadString(_ key: String) -> String? {
        item.payload?[key]?.stringValue
    }
    switch item.type {
    case "task_created":
        return "\(by) turned this into a task"
    case "task_assigned":
        guard let to = payloadString("to_user_id") else {
            return "\(by) unassigned this task"
        }
        if let name = memberName(to) {
            return "\(by) assigned this to \(name)"
        }
        return "\(by) reassigned this task"
    case "task_due_set":
        guard let due = payloadString("due_at") else {
            return "\(by) cleared the due date"
        }
        return "\(by) set the due date to \(dueSentenceTime(due, now: now, calendar: calendar))"
    case "task_deleted":
        return "\(by) removed this task"
    case "task_attachment_added":
        return "\(by) attached a file"
    case "task_attachment_removed":
        return "\(by) removed a file"
    default:
        return nil
    }
}
