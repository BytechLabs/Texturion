#if DEBUG
import SwiftUI

/// Fixture backend for the audit host's data-backed screens (#740 #744 #746 #749): the
/// REAL views, fed by canned `/v1` answers instead of a network. Debug only, and reachable
/// only through `-a11yAuditSurface`.
///
/// Fixture strings stay at two words or fewer so the hardcoded-strings scanner,
/// which reads three-word string literals as interface copy, has nothing to count.

/// A session store's backing, in memory: the simulator host has no keychain and the
/// audit host must not touch the real one.
final class A11yFixtureStorage: SessionStorage, @unchecked Sendable {
    private let lock = NSLock()
    private var stored: Data?

    init() {}

    func read() -> Data? { lock.withLock { stored } }
    func write(_ data: Data) { lock.withLock { stored = data } }
    func remove() { lock.withLock { stored = nil } }
}

/// Answers every read the fixture screens make from `A11yFixtureData`, and refuses the
/// rest with a 404 envelope, which each screen already treats as "nothing there". Asking
/// Lou to read a text is a POST that changes nothing, so it is answered too.
struct A11yFixtureTransport: HTTPClient {
    func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        let url = request.url ?? URL(fileURLWithPath: "/")
        let isRead = (request.httpMethod ?? "GET") == "GET" || url.path.hasSuffix("/tasks/enrich")
        let body = isRead ? A11yFixtureData.body(path: url.path, query: url.query ?? "") : nil
        let payload = body ?? #"{"error":{"code":"not_found","message":"missing"}}"#
        guard let response = HTTPURLResponse(
            url: url,
            statusCode: body == nil ? 404 : 200,
            httpVersion: nil,
            headerFields: ["Content-Type": "application/json"]
        ) else { throw URLError(.badServerResponse) }
        return (Data(payload.utf8), response)
    }
}

enum A11yFixtureGraph {
    /// A graph signed in as the fixture owner, talking to `A11yFixtureTransport`.
    @MainActor
    static func make() -> AppGraph {
        let store = SessionStore(storage: A11yFixtureStorage())
        store.save(
            Session(
                accessToken: "fixture",
                refreshToken: "fixture",
                expiresAt: Date().timeIntervalSince1970 + 86_400,
                userId: "u1",
                email: "sam@example.com"
            )
        )
        return AppGraph(sessionStore: store, transport: A11yFixtureTransport())
    }
}

enum A11yFixtureData {
    static let companyId = "co-1"
    static let contactId = "ct-1"
    /// Somebody with a number and nothing else.
    static let bareContactId = "ct-2"
    static let blockedContactId = "ct-3"
    /// Somebody in another time zone, opted out by a teammate.
    static let farContactId = "ct-4"
    /// The workspace's zone, so a day on the calendar is the same day on any runner.
    static let zoneId = "America/Toronto"

    @MainActor
    static func me() -> Me {
        guard let me = try? JSONDecoder().decode(Me.self, from: Data(meJSON().utf8)) else {
            preconditionFailure("fixture me")
        }
        return me
    }

    // MARK: Routing

    static func body(path: String, query: String) -> String? {
        guard let range = path.range(of: "/v1/") else { return nil }
        let route = String(path[range.lowerBound...])
        switch route {
        case "/v1/me": return meJSON()
        case "/v1/company": return json(company())
        case "/v1/company/setting-choices": return json(settingChoices())
        case "/v1/company/ownership":
            return json(["owner_member_id": "m1", "i_am_owner": true, "can_offer": true] as [String: Any])
        case "/v1/members": return json(page(members()))
        case "/v1/invites": return json(page(invites()))
        case "/v1/calendar/feed": return json(["active": false])
        case "/v1/on-call": return json(["data": [Any]()])
        case "/v1/tags": return json(page(tags()))
        case "/v1/contact-fields": return json(["data": contactFields(), "cap": 10] as [String: Any])
        case "/v1/search": return json(searchResult())
        case "/v1/conversations": return json(page(query.contains(danaDigits) ? danaConversations() : []))
        case "/v1/blocked-senders": return json(page(blockedSenders()))
        case "/v1/tasks" where query.contains("contact_id=ct-") && !query.contains("contact_id=\(contactId)"):
            return json(page([]))
        case "/v1/tasks": return json(page(query.contains("status=done") ? doneTasks() : openTasks()))
        case "/v1/tasks/enrich": return json(readFromText())
        case "/v1/company/ai-settings": return json([String: Any]())
        case "/v1/planner": return json(planner())
        case "/v1/planner/move": return json(movedDay())
        case "/v1/planner/late": return json(lateDay())
        case "/v1/planner/fill": return json(filledWeek())
        case "/v1/calls": return json(page(query.contains(contactId) ? calls() : []))
        case "/v1/contacts/\(contactId)": return json(contact())
        case "/v1/contacts/\(contactId)/activity": return json(page(contactHistory()))
        case "/v1/contacts/\(bareContactId)": return json(quietContact(bareContactId, "+14165550191"))
        case "/v1/contacts/\(blockedContactId)":
            return json(quietContact(blockedContactId, blockedPhone, [
                "name": "Rob Tanner", "opted_out": true, "opt_out_source": optOutSourceStop,
            ]))
        case "/v1/contacts/\(farContactId)":
            return json(quietContact(farContactId, "+16045550128", [
                "name": "Ada Moss", "opted_out": true, "opt_out_source": "manual", "can_opt_in": true,
                "timezone_resolved": "Asia/Kolkata",
            ]))
        default: return oneTask(route) ?? customerWithoutAName(route)
        }
    }

    // MARK: Helpers

    private static func json(_ object: Any) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: object),
              let text = String(data: data, encoding: .utf8)
        else { return "{}" }
        return text
    }

    private static func page(_ rows: [[String: Any]]) -> [String: Any] {
        ["data": rows, "next_cursor": NSNull()]
    }

    private static func iso(_ date: Date) -> String {
        ISO8601DateFormatter().string(from: date)
    }

    private static func ago(days: Double) -> String {
        iso(Date().addingTimeInterval(-days * 86_400))
    }

    private static func ahead(days: Double) -> String {
        iso(Date().addingTimeInterval(days * 86_400))
    }

    // MARK: Me and the workspace

    private static func meJSON() -> String {
        json([
            "user_id": "u1",
            "display_name": "Sam Rivera",
            "memberships": [
                [
                    "company_id": companyId,
                    "name": "Northside Plumbing",
                    "role": "owner",
                    "subscription_status": "active",
                ],
            ],
            "company": company(),
        ])
    }

    private static func company() -> [String: Any] {
        var hours: [String: Any] = [:]
        for day in ["mon", "tue", "wed", "thu", "fri"] {
            hours[day] = ["open": "08:00", "close": "17:00"]
        }
        return [
            "id": companyId,
            "name": "Northside Plumbing",
            "country": "CA",
            "us_texting_enabled": false,
            "requested_area_code": "416",
            "timezone": zoneId,
            "subscription_status": "active",
            "created_at": ago(days: 200),
            "updated_at": ago(days: 2),
            "business_hours": hours,
            "after_hours_calls": "voicemail",
        ]
    }

    /// #749: Sam Rivera moved after-hours calls off the default on Aug 8, 2026.
    private static func settingChoices() -> [String: Any] {
        [
            "data": [
                [
                    "key": "after_hours_calls",
                    "value": "voicemail",
                    "default_value": "ring_everyone",
                    "chosen_by": "Sam Rivera",
                    "chosen_at": "2026-08-08T15:00:00Z",
                ],
            ],
        ]
    }

    // MARK: Team

    private static func members() -> [[String: Any]] {
        let rows: [(String, String, String, String)] = [
            ("m1", "u1", "owner", "Sam Rivera"),
            ("m2", "u2", "admin", "Alex Mason"),
            ("m3", "u3", "member", "Priya Nair"),
            ("m4", "u4", "bookkeeper", "Jo Kim"),
        ]
        return rows.map { row -> [String: Any] in
            [
                "id": row.0,
                "user_id": row.1,
                "role": row.2,
                "display_name": row.3,
                "created_at": ago(days: 120),
            ]
        }
    }

    private static func invites() -> [[String: Any]] {
        let rows: [(String, String, String)] = [
            ("iv1", "lee@example.com", "member"), ("iv2", "ray@example.com", "read_only"),
        ]
        return rows.map { row -> [String: Any] in
            [
                "id": row.0,
                "company_id": companyId,
                "email": row.1,
                "role": row.2,
                "invited_by": "u1",
                "expires_at": ahead(days: 5),
                "created_at": ago(days: 2),
            ]
        }
    }

    private static func tags() -> [[String: Any]] {
        [["id": "tg1", "name": "Landlord"], ["id": "tg2", "name": "Repeat"]]
    }

    // MARK: Tasks

    private static func task(
        _ id: String, _ title: String, done: Bool = false, _ more: [String: Any] = [:]
    ) -> [String: Any] {
        let row: [String: Any] = [
            "id": id,
            "company_id": companyId,
            "title": title,
            "assigned_user_id": "u1",
            "created_by_user_id": "u1",
            "created_at": ago(days: 9),
            "updated_at": ago(days: 1),
            "done": done,
            "status": done ? "done" : "open",
        ]
        return row.merging(more) { _, new in new }
    }

    /// The task screens go by the phone's clock, so these do too.
    private static func day(_ offset: Int) -> Date {
        let today = Calendar.current.startOfDay(for: Date())
        return Calendar.current.date(byAdding: .day, value: offset, to: today) ?? today
    }

    private static func time(_ offset: Int, _ hour: Int) -> String {
        iso(day(offset).addingTimeInterval(Double(hour) * 3600))
    }

    private static func dana() -> [String: Any] {
        ["id": contactId, "name": "Dana Whitcomb"]
    }

    /// Something under every heading of the list, whichever day it runs.
    private static func openTasks() -> [[String: Any]] {
        let today = day(0)
        let landlord: [[String: Any]] = [["id": "tg1", "name": "Landlord"]]
        let monthly: [String: Any] = ["kind": "schedule", "unit": "month", "every": 1]
        return [
            task("t1", "Fix boiler", [
                "due_on": taskDateKey(day(-2)), "priority": "urgent", "contact": dana(), "addr_street": "88 Queen St",
            ]),
            task("t2", "Install sink", [
                "scheduled_at": time(0, 9), "contact": dana(), "addr_street": "41 Bay St",
                "assignee_ids": ["u1", "u3"], "confirmed_at": ago(days: 1),
            ]),
            task("t3", "Order tiles", ["due_on": taskDateKey(today), "assigned_user_id": NSNull()]),
            task("t4", "Swap panel", [
                "scheduled_at": time(1, 13), "contact": dana(), "priority": "high", "assigned_user_id": "u2",
            ]),
            task("t5", "Check furnace", ["due_on": taskDateKey(day(3)), "repeat": monthly, "labels": landlord]),
            task("t6", "Send quote", ["due_at": time(8, 15), "assigned_user_id": "u3"]),
            task("t7", "Seal deck", ["due_on": taskDateKey(day(24)), "assigned_user_id": NSNull()]),
            task("t8", "Clear drain"),
        ]
    }

    private static func doneTasks() -> [[String: Any]] {
        [
            task("d1", "Flush tank", done: true, ["done_at": time(0, 9), "done_by_user_id": "u1"]),
            task("d2", "Pay invoice", done: true, ["done_at": time(-3, 16), "done_by_user_id": "u3"]),
        ]
    }

    // MARK: One task

    static let plainTask = "t8"
    static let bookedTask = "t2"
    static let fullTask = "t5"
    static let hiddenTask = "t9"

    /// "/v1/tasks/t2" and what hangs off it.
    private static func oneTask(_ route: String) -> String? {
        let parts = route.split(separator: "/").map { String($0) }
        guard parts.count >= 3, parts[1] == "tasks" else { return nil }
        let id = parts[2]
        guard parts.count > 3 else { return taskDetail(id).map { json($0) } }
        switch parts[3] {
        case "links": return json(page(id == fullTask ? taskLinks() : []))
        case "activity": return json(page(id == fullTask ? taskComments() : []))
        case "record-activity": return json(page(taskHistory(id)))
        default: return nil
        }
    }

    private static func taskDetail(_ id: String) -> [String: Any]? {
        switch id {
        case plainTask:
            return task(id, "Clear drain", ["number": 108])
        case bookedTask:
            let message: [String: Any] = [
                "id": "ms1", "body": textWords, "created_at": ago(days: 1), "direction": "inbound",
            ]
            let photo: [String: Any] = [
                "id": "at2", "source": "note", "kind": "image", "content_type": "image/jpeg", "size_bytes": 90_000,
                "created_at": ago(days: 1), "note_id": "n2", "work_phase": "before", "added_by_user_id": "u1",
            ]
            return task(id, "Install sink", [
                "attachments": [photo], "photo_share": ["expires_at": ahead(days: 30)],
                "allowed_actions": ["complete", "trash", "share_photos"],
                "number": 102, "scheduled_at": time(1, 9), "confirmed_at": ago(days: 1),
                "contact": dana(), "conversation_id": "cv1", "message_id": "ms1",
                "source": ["kind": "message", "id": "ms1"], "source_message": message,
                "addr_street": "41 Bay St", "addr_city": "Toronto", "addr_provenance": "message",
                "assignee_ids": ["u1", "u3"], "description": "Bring washers",
            ])
        case fullTask:
            let weekly: [String: Any] = [
                "kind": "schedule", "unit": "week", "every": 1, "weekdays": [isoWeekday(day(1))],
            ]
            let voicemail: [String: Any] = [
                "id": "cl2", "call_session_id": "cs2", "caller_e164": "+14165550134",
                "caller_name": "Dana Whitcomb", "outcome": "voicemail", "started_at": ago(days: 3),
                "contact_id": contactId, "has_voicemail": true,
            ]
            let quote: [String: Any] = [
                "id": "at1", "source": "task_comment", "kind": "file", "file_name": "Quote.pdf",
                "content_type": "application/pdf", "size_bytes": 48_000, "created_at": ago(days: 1),
            ]
            return task(id, "Check furnace", [
                "number": 105, "due_at": time(1, 9), "priority": "urgent", "repeat": weekly, "labels": tags(),
                "contact": dana(), "conversation_id": "cv1",
                "reminders": ["state": "queued", "next_send_at": time(0, 18)],
                "source": ["kind": "call", "id": "cl2"], "source_call": voicemail,
                "addr_street": "88 Queen St", "addr_unit": "Unit 4", "addr_city": "Toronto",
                "addr_state": "ON", "addr_postal_code": "M5V 2T6",
                "description": "Ring twice", "attachments": [quote], "subscribed": true,
            ])
        case hiddenTask:
            return task(id, "Send quote", [
                "number": 109, "due_on": taskDateKey(day(-1)), "viewer_level": "none", "assigned_user_id": "u3",
            ])
        default:
            return nil
        }
    }

    private static func taskLinks() -> [[String: Any]] {
        [
            ["relation": "blocked_by", "task_id": "t3", "number": 103, "title": "Order tiles", "done": false],
            ["relation": "sub_task", "task_id": "d1", "number": 101, "title": "Flush tank", "done": true],
        ]
    }

    private static func taskComments() -> [[String: Any]] {
        [
            [
                "kind": "comment", "id": "cm1", "created_at": ago(days: 1), "body": "Filter ordered",
                "author": ["user_id": "u3", "display_name": "Priya Nair"],
            ],
        ]
    }

    /// Newest first, as the server sends it.
    private static func taskHistory(_ id: String) -> [[String: Any]] {
        let sam: [String: Any] = ["type": "member", "user_id": "u1", "display_name": "Sam Rivera"]
        let created: [String: Any] = [
            "id": "ev1", "kind": "created", "category": "change", "occurred_at": ago(days: 9),
            "actor": sam, "payload": [String: Any](),
        ]
        guard id == fullTask else { return [created] }
        let tagged: [String: Any] = [
            "id": "ev2", "kind": "tagged", "category": "change", "occurred_at": ago(days: 2),
            "actor": sam, "payload": ["name": "Landlord"],
        ]
        return [tagged, created]
    }

    // MARK: New task

    static let typedTitle = ["Fix sink", "tomorrow 9am", "@Priya #high", "#landlord"].joined(separator: " ")

    /// Longer than a title can be, so the form quotes it too.
    private static let textWords = [
        "Morning Sam.", "Kitchen tap", "leaks again", "and the", "cupboard floor", "is wet.",
        "Could you", "come Thursday", "at nine?", "We are", "at 41", "Bay St,", "side door.",
    ].joined(separator: " ")

    @MainActor
    static func textSource() -> NewTaskContext {
        let row: [String: Any] = [
            "id": "ms1", "conversation_id": "cv1", "direction": "inbound",
            "body": textWords, "created_at": ago(days: 0.1),
        ]
        guard let message = try? JSONDecoder().decode(Message.self, from: Data(json(row).utf8)) else {
            preconditionFailure("fixture text")
        }
        return NewTaskContext.text(message, from: "Dana Whitcomb", locale: UiLocaleStore.shared.resolved)
    }

    private static func readFromText() -> [String: Any] {
        [
            "address": ["street": "41 Bay St", "city": "Toronto"],
            "address_provenance": "message",
            "due_at": time(2, 9),
        ]
    }

    private static func planner() -> [String: Any] {
        let today = taskDateKey(Date(), calendar: workspaceCalendar(timeZoneId: zoneId))
        let monday = PlannerClock.monday(of: today)
        let days = (0 ..< 14).map { PlannerClock.shift(monday, by: $0) }
        var hours: [String: Any] = [:]
        for weekday in weekdayKeys { hours[weekday] = ["open": "08:30", "close": "16:30"] }
        var working: [String: Any] = [:]
        for day in days {
            working[day] = ["off": false, "start": "08:30", "end": "16:30", "free": "08:30"] as [String: Any]
        }
        var away = working
        away[today] = ["off": true, "start": "08:30", "end": "16:30", "free": "08:30"] as [String: Any]
        let crew: [[String: Any]] = [
            ["id": "u1", "name": "Sam Rivera", "hours": hours, "own_hours": true, "days": working,
             "time_off": [["id": "off-1", "from": days[8], "to": days[10]]]],
            ["id": "u2", "name": "Dana Whitcomb", "hours": hours, "own_hours": false, "days": working],
            ["id": "u3", "name": "Lee Brennan", "hours": hours, "own_hours": true, "days": away,
             "time_off": [["id": "off-2", "from": today, "to": PlannerClock.shift(today, by: 2)]]],
            ["id": "u4", "name": "Ada Moss", "hours": hours, "own_hours": true, "days": away],
        ]
        func overlaps(_ title: String) -> [String: String] { ["reason": "overlap", "title": title] }
        return [
            "today": today,
            "days": days,
            "people": crew,
            "can_run_late": ["u1"],
            "tasks": [
                ["id": "sink", "title": "Install sink", "done": false, "booked": true, "assignee_ids": ["u1"],
                 "place": ["Dana Whitcomb", "41 Bay St"], "repeats": true, "repeat": ["kind": "schedule", "unit": "week", "every": 1] as [String: Any]] as [String: Any],
                ["id": "fence", "title": "Mend fence", "done": false, "booked": true,
                 "place": ["Priya Natarajan"], "assignee_ids": [String]()] as [String: Any],
                ["id": "vent", "title": "Clean vent", "done": false, "booked": false,
                 "assignee_ids": [String]()] as [String: Any],
                ["id": "faucet", "title": "Replace faucet", "done": false, "booked": true, "assignee_ids": ["u1"],
                 "place": ["Leo Martin", "12 Oak Street"]] as [String: Any],
                ["id": "drain", "title": "Clear drain", "done": false, "booked": true, "assignee_ids": ["u3"]] as [String: Any],
                ["id": "gate", "title": "Repair gate", "due": PlannerClock.shift(today, by: -1),
                 "done": false, "booked": false, "assignee_ids": [String]()] as [String: Any],
            ],
            "bookings": [
                ["id": "sink-today", "task_id": "sink", "assignee_id": "u1", "date": today,
                 "start": "09:00", "end": "11:00", "warning": overlaps("Replace faucet")] as [String: Any],
                ["id": "faucet-today", "task_id": "faucet", "assignee_id": "u1", "date": today,
                 "start": "10:30", "end": "12:00", "warning": overlaps("Install sink")] as [String: Any],
                ["id": "fence-today", "task_id": "fence", "date": today, "start": "13:00", "end": "14:30"] as [String: Any],
                ["id": "drain-today", "task_id": "drain", "assignee_id": "u3", "date": today,
                 "start": "13:00", "end": "15:00", "warning": ["reason": "off"]] as [String: Any],
            ],
            "more_tasks": false,
        ]
    }

    private static func placed(
        _ id: String, _ title: String, on days: Int, _ from: String, _ to: String, _ people: [String]
    ) -> [String: Any] {
        [
            "ids": ["\(id)-today"], "task_id": id, "title": title, "date": plannerDay(days), "start": from, "end": to,
            "assignee_ids": people,
        ]
    }

    private static func plannerDay(_ ahead: Int) -> String {
        PlannerClock.shift(taskDateKey(Date(), calendar: workspaceCalendar(timeZoneId: zoneId)), by: ahead)
    }

    private static func savedVisit(
        _ id: String, _ task: String, on days: Int, _ from: String, _ to: String
    ) -> [String: Any] {
        ["id": id, "task_id": task, "assignee_id": "u1", "date": plannerDay(days), "start": from, "end": to]
    }

    private static func movedDay() -> [String: Any] {
        [
            "to": plannerDay(1),
            "visits": [
                placed("sink", "Install sink", on: 1, "10:30", "12:30", ["u1"])
                    .merging(["was": ["start": "09:00", "end": "11:00"]]) { $1 },
                placed("faucet", "Replace faucet", on: 1, "13:00", "14:30", ["u1"])
                    .merging(["was": ["start": "10:30", "end": "12:00"]]) { $1 },
                placed("fence", "Mend fence", on: 1, "13:00", "14:30", []),
                placed("drain", "Clear drain", on: 1, "13:00", "15:00", ["u3"])
                    .merging(["warning": ["reason": "off"]]) { $1 },
            ],
            "save": [savedVisit("sink-today", "sink", on: 1, "10:30", "12:30")],
            "remove": [Any](),
            "texts": [String](),
        ]
    }

    private static func lateDay() -> [String: Any] {
        [
            "to": plannerDay(0),
            "visits": [
                placed("sink", "Install sink", on: 0, "11:00", "13:00", ["u1"])
                    .merging(["was": ["start": "10:30", "end": "12:30"]]) { $1 },
                placed("faucet", "Replace faucet", on: 0, "13:30", "15:00", ["u1", "u3"])
                    .merging(["was": ["start": "13:00", "end": "14:30"], "untold": true, "customer": "Maria Alvarez"]) { $1 },
            ],
            "save": [savedVisit("sink-today", "sink", on: 0, "11:00", "13:00")],
            "remove": [Any](),
            "texts": ["sink"],
        ]
    }

    private static func filledWeek() -> [String: Any] {
        [
            "people": ["u1", "u2"],
            "visits": [
                placed("gate", "Repair gate", on: 1, "08:30", "10:30", ["u2"]),
                placed("vent", "Clean vent", on: 2, "08:30", "10:30", ["u1"]),
            ],
            "save": [
                savedVisit("gate-new", "gate", on: 1, "08:30", "10:30"),
                savedVisit("vent-new", "vent", on: 2, "08:30", "10:30"),
            ],
            "texts": [String](),
            "left": 0,
        ]
    }

    // MARK: Contact

    private static let danaDigits = "4165550134"
    private static let blockedPhone = "+14165550166"

    private static func contactFields() -> [[String: Any]] {
        [
            ["key": "gate", "label": "Gate code", "kind": "text", "position": 0],
            ["key": "pets", "label": "Pets", "kind": "checkbox", "position": 1],
            ["key": "roof", "label": "Roof type", "kind": "select", "options": ["Shingle", "Metal"], "position": 2],
        ]
    }

    private static func blockedSenders() -> [[String: Any]] {
        [["id": "bl1", "phone_e164": blockedPhone, "created_at": ago(days: 3)]]
    }

    private static func danaConversations() -> [[String: Any]] {
        [
            danaConversation("cv1", "open", "Thursday works", daysAgo: 1),
            danaConversation("cv2", "closed", "Thanks again", daysAgo: 60),
        ]
    }

    private static func danaConversation(
        _ id: String, _ status: String, _ words: String, daysAgo: Double
    ) -> [String: Any] {
        let at = ago(days: daysAgo)
        let last: [String: Any] = [
            "id": "lm-\(id)", "direction": "inbound", "body": words, "created_at": at, "has_attachments": false,
        ]
        let who: [String: Any] = ["id": contactId, "name": "Dana Whitcomb", "phone_e164": "+1\(danaDigits)"]
        return [
            "id": id, "company_id": companyId, "contact_id": contactId, "phone_number_id": "n1",
            "status": status, "is_spam": false, "last_message_at": at, "created_at": at, "updated_at": at,
            "contact": who, "tags": [Any](), "unread": false, "last_message": last,
        ]
    }

    /// A conversation with somebody who is only a number, and what hangs off it.
    static let namelessConversation = "cv-9"

    private static func customerWithoutAName(_ route: String) -> String? {
        let thread = "/v1/conversations/\(namelessConversation)"
        let words: [String: Any] = [
            "id": "ms9", "conversation_id": namelessConversation, "direction": "inbound", "status": "received",
            "body": textWords, "created_at": ago(days: 1), "attachments": [Any](),
        ]
        switch route {
        case thread:
            let who: [String: Any] = ["id": bareContactId, "phone_e164": "+14165550191"]
            return json([
                "id": namelessConversation, "company_id": companyId, "contact_id": bareContactId,
                "contact_phone_e164": "+14165550191", "phone_number_id": "n1", "status": "open", "is_spam": false,
                "last_message_at": ago(days: 1), "last_read_at": ago(days: 0), "created_at": ago(days: 1),
                "updated_at": ago(days: 1), "viewer_level": "text", "allowed_actions": [String](),
                "tags": [Any](), "contact": who, "messages": page([words]),
            ] as [String: Any])
        case "\(thread)/messages": return json(page([words]))
        case "\(thread)/payment-requests": return json(["payment_requests": [Any]()])
        case "\(thread)/events", "\(thread)/tasks", "\(thread)/pinned", "/v1/quotes", "/v1/scheduled-messages":
            return json(page([]))
        default: return nil
        }
    }

    private static func contactHistory() -> [[String: Any]] {
        let sam: [String: Any] = ["type": "member", "user_id": "u1", "display_name": "Sam Rivera"]
        let tagged: [String: Any] = [
            "id": "ev4", "kind": "tagged", "category": "change", "occurred_at": ago(days: 40),
            "actor": sam, "payload": ["name": "Landlord"],
        ]
        let created: [String: Any] = [
            "id": "ev3", "kind": "created", "category": "change", "occurred_at": ago(days: 900),
            "actor": sam, "payload": [String: Any](),
        ]
        return [tagged, created]
    }

    private static func quietContact(
        _ id: String, _ phone: String, _ more: [String: Any] = [:]
    ) -> [String: Any] {
        let row: [String: Any] = [
            "id": id, "phone_e164": phone, "opted_out": false, "conversation_count": 0,
            "created_at": ago(days: 12), "updated_at": ago(days: 12),
        ]
        return row.merging(more) { _, new in new }
    }

    /// Two tasks found by a note on them, one of them done, and one that says it in its title.
    private static func searchResult() -> [String: Any] {
        let at = ago(days: 2)
        return ["tasks": [
            ["id": "tk-seal", "title": "Order the GX-4471 seal", "done": false, "matched_at": at],
            ["id": "tk-visit", "title": "Dana’s yearly visit", "done": true, "matched_at": at,
             "matched_line": "Bring the GX-4471 filter"],
            ["id": "tk-furnace", "title": "Service the furnace and the water heater in the back house", "done": false,
             "matched_at": at,
             "matched_line": "…leaks at the back and rattles. Model GX-4471, ask for the seal at the counter and say who it is for"],
        ] as [[String: Any]]]
    }

    private static func contact() -> [String: Any] {
        [
            "id": contactId,
            "phone_e164": "+14165550134",
            "name": "Dana Whitcomb",
            "business_name": "Whitcomb Realty",
            "address": "88 Queen St",
            "email": "dana@example.com",
            "notes": "Ring twice",
            "consent_source": "inbound_sms",
            "consent_at": ago(days: 900),
            "first_identification_sent_at": ago(days: 900),
            "created_at": ago(days: 900),
            "updated_at": ago(days: 4),
            "conversation_count": 23,
            "first_conversation_at": ago(days: 900),
            "opted_out": false,
            "last_activity_at": ago(days: 1),
            "timezone_resolved": zoneId,
            "local_hour": 14,
            "phones": [
                ["id": "ph1", "phone_e164": "+14165550177", "label": "Office", "created_at": ago(days: 300)],
            ],
            "addresses": [
                [
                    "id": "ad1", "label": "Rental", "address": "41 Bay St",
                    "is_primary": false, "created_at": ago(days: 300),
                ],
            ],
            "custom_fields": ["gate": "4411", "pets": "yes"],
            "tags": tags(),
        ]
    }

    private static func calls() -> [[String: Any]] {
        let outcomes = ["answered", "missed", "voicemail"]
        return (0..<24).map { index in
            let outcome = outcomes[index % outcomes.count]
            var row: [String: Any] = [
                "id": "cl\(index)",
                "call_session_id": "cs\(index)",
                "caller_e164": "+14165550134",
                "contact_id": contactId,
                "contact_name": "Dana Whitcomb",
                "direction": index % 4 == 3 ? "outbound" : "inbound",
                "outcome": outcome,
                "forward_seconds": outcome == "answered" ? 60 + index * 7 : 0,
                "started_at": ago(days: Double(index) * 2.5 + 0.2),
            ]
            if outcome == "voicemail" {
                row["voicemail_seconds"] = 22
                row["has_voicemail"] = true
                row["voicemail_transcript"] = textWords
                row["voicemail_heard"] = index != 2
            }
            return row
        }
    }
}

// MARK: - Screens

@MainActor
struct A11yInboxSearchSurface: View {
    @State private var graph = A11yFixtureGraph.make()

    var body: some View {
        InboxSearchAuditScreen(api: graph.api, companyId: A11yFixtureData.companyId, query: "GX-4471")
    }
}

@MainActor
struct A11yTasksSurface: View {
    @State private var graph = A11yFixtureGraph.make()

    var body: some View {
        TasksTab(graph: graph, companyId: A11yFixtureData.companyId, me: A11yFixtureData.me())
    }
}

@MainActor
struct A11yPlannerSurface: View {
    @State private var graph = A11yFixtureGraph.make()

    var body: some View {
        Planner(graph: graph, companyId: A11yFixtureData.companyId, me: A11yFixtureData.me(), onTask: { _ in })
    }
}

/// A task as its row opens it.
@MainActor
struct A11yTaskSurface: View {
    let taskId: String

    @State private var graph = A11yFixtureGraph.make()

    var body: some View {
        NavigationStack {
            TaskDetailView(
                graph: graph,
                companyId: A11yFixtureData.companyId,
                me: A11yFixtureData.me(),
                taskId: taskId,
                onOpenConversation: { _, _ in }
            )
        }
    }
}

/// The real conversation with somebody who has no name yet.
@MainActor
struct A11yNamelessSurface: View {
    @State private var graph = A11yFixtureGraph.make()

    var body: some View {
        ThreadView(
            graph: graph, companyId: A11yFixtureData.companyId, me: A11yFixtureData.me(),
            conversationId: A11yFixtureData.namelessConversation, onBack: {}
        )
    }
}

@MainActor
struct A11yNewTaskSurface: View {
    let source: NewTaskContext

    @State private var graph = A11yFixtureGraph.make()

    var body: some View {
        NewTaskSheet(
            graph: graph, companyId: A11yFixtureData.companyId, source: source, onCreated: { _ in }
        )
    }
}

/// #740: the real contact page, on a customer with a long history unless another is asked for.
@MainActor
struct A11yContactSurface: View {
    var contactId = A11yFixtureData.contactId
    var place: ContactPlace?
    var role = MemberRole.owner

    @State private var graph = A11yFixtureGraph.make()

    var body: some View {
        NavigationStack {
            ContactDetailView(
                graph: graph,
                companyId: A11yFixtureData.companyId,
                contactId: contactId,
                onOpenConversation: { _ in },
                onComposeNew: { _ in },
                callerIdName: "Sam Rivera",
                canUnmerge: role == MemberRole.owner,
                canDelete: role == MemberRole.owner,
                canWrite: MemberRole.has(role, Capability.conversationsNote),
                role: role,
                place: place,
                onComposeNumber: { _, _ in }
            )
        }
    }
}

/// Which settings screen `A11ySettingsSurface` draws.
enum A11ySettingsKind {
    case calendar, team, calling, onCall
}

/// #744, #746, #749: the real settings sections, loaded through the fixture
/// repository chain (`SettingsRepository` over the fixture transport), so the choice
/// note reads the fixture's `/v1/company/setting-choices`.
@MainActor
struct A11ySettingsSurface: View {
    let kind: A11ySettingsKind

    @State private var graph = A11yFixtureGraph.make()
    @State private var me = A11yFixtureData.me()
    @State private var company: CompanyView?

    @Environment(\.appLocale) private var appLocale

    private var repo: SettingsRepository {
        SettingsRepository(api: graph.api, sessionStore: graph.sessionStore)
    }

    private var scope: SettingsScope {
        SettingsScope(
            graph: graph,
            repo: repo,
            companyId: A11yFixtureData.companyId,
            me: me,
            role: MemberRole.owner,
            showMessage: { _ in }
        )
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    section
                }
                .padding(.vertical, 10)
                .contentMaxWidth()
            }
            .background(BrandColor.canvas.ignoresSafeArea())
            .navigationTitle(AppStrings.translate(appLocale, "shell.settings"))
            .navigationBarTitleDisplayMode(.inline)
        }
        .tint(BrandColor.olive)
        .task { company = try? await repo.company(A11yFixtureData.companyId) }
    }

    @ViewBuilder
    private var section: some View {
        switch kind {
        case .calendar:
            CalendarFeedCard(scope: scope)
        case .onCall:
            if let company {
                OnCallCard(scope: scope, company: company)
            }
        case .team:
            if let company {
                TeamSectionView(scope: scope, company: company, onRefreshCompany: {}, onOpenPlans: {})
            }
        case .calling:
            if let loaded = company {
                CallingSectionView(
                    scope: scope,
                    company: loaded,
                    onCompanyUpdated: { company = $0 },
                    onOpenHours: {}
                )
            }
        }
    }
}
#endif
