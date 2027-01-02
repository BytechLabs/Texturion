import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class BookingSheetTests: XCTestCase {
    private var noOffers: VisitOffersApi {
        VisitOffersApi(api: AppGraph(sessionStore: signedInStore(), transport: AnsweringServer([:])).api, companyId: "c1")
    }

    func testTheSheetsThatBookAndMoveVisits() async throws {
        let days = (0 ..< 14).map { PlannerClock.shift("2026-12-21", by: $0) }
        let workingDays = Dictionary(uniqueKeysWithValues: days.map {
            ($0, PlannerDay(off: false, start: "08:00", end: "17:00", free: "08:00"))
        })
        let week = PlannerWeek(
            today: "2026-12-24",
            days: days,
            people: ["Dana", "Sam"].map {
                PlannerPerson(id: $0, name: $0, hours: [:], own_hours: false, days: workingDays)
            },
            tasks: [
                PlannerTask(
                    id: "t1", title: "Swap the water heater", due: nil, done: false, booked: false, minutes: nil,
                    assignee_ids: ["Sam"],
                    repeats: true,
                    repeat: TaskRepeatRule(kind: TaskRepeatKind.schedule, unit: TaskRepeatUnit.week, every: 1)
                ),
            ],
            bookings: ["Dana", "Sam"].map {
                PlannerBooking(id: $0, task_id: "t1", assignee_id: $0, date: "2026-12-28", start: "09:00", end: "12:00")
            },
            more_tasks: false
        )
        try await keepPictures("book a visit", height: 844) { _ in
            BookingSheet(
                week: week,
                start: BookingStart(taskId: "t1", date: "2026-12-29"),
                loadWeek: { _ in week },
                onBook: { _, _ in nil },
                onRemove: { _, _ in nil },
                onOpenTask: { _ in },
                offers: noOffers,
                onOffered: { _ in }
            )
        }
        try await keepPictures("move a visit", height: 844) { _ in
            BookingSheet(
                week: week,
                start: BookingStart(booking: week.bookings[0]),
                loadWeek: { _ in week },
                onBook: { _, _ in nil },
                onRemove: { _, _ in nil },
                onOpenTask: { _ in },
                offers: noOffers,
                onOffered: { _ in }
            )
        }
        // From the task's own page. Its name opens nothing there, and its repeat is behind the sheet.
        try await keepPictures("change a visit from its task", height: 844) { _ in
            BookingSheet(
                week: week,
                start: BookingStart(taskId: "t1", booking: week.bookings[0]),
                loadWeek: { _ in week },
                onBook: { _, _ in nil },
                onRemove: { _, _ in nil },
                onOpenTask: nil,
                offers: noOffers,
                onOffered: { _ in }
            )
        }
        try await keepPictures("add a day to a job", height: 844) { _ in
            BookingSheet(
                week: week,
                start: BookingStart(taskId: "t1", after: week.bookings[0]),
                loadWeek: { _ in week },
                onBook: { _, _ in nil },
                onRemove: { _, _ in nil },
                onOpenTask: nil,
                offers: noOffers,
                onOffered: { _ in }
            )
        }
        try await keepPictures("visits of two people", height: 420) { _ in visitsOfTwoPeople() }
        try await keepPictures("move a day", height: 844) { _ in
            MoveDaySheet(
                week: week,
                date: "2026-12-28",
                loadWeek: { _ in week },
                loadMove: { _ in
                    DayMove(
                        to: "2026-12-29",
                        visits: [
                            MovedVisit(
                                ids: ["Dana", "Sam"], task_id: "t1", title: "Swap the water heater", date: "2026-12-29",
                                start: "09:00", end: "12:00", assignee_ids: ["Dana", "Sam"]
                            ),
                        ],
                        save: [
                            SavedBooking(
                                id: "Dana", task_id: "t1", assignee_id: "Dana", date: "2026-12-29", start: "09:00",
                                end: "12:00"
                            ),
                        ],
                        remove: [],
                        texts: ["t1"]
                    )
                },
                onMove: { _, _ in }
            )
        }
        try await keepPictures("move one person's visits", height: 844) { _ in
            MoveDaySheet(
                week: week,
                date: "2026-12-28",
                people: ["Sam"],
                loadWeek: { _ in week },
                loadMove: { _ in
                    DayMove(
                        to: "2026-12-29",
                        visits: [
                            MovedVisit(
                                ids: ["Dana", "Sam"], task_id: "t1", title: "Swap the water heater", date: "2026-12-29",
                                start: "09:00", end: "12:00", assignee_ids: ["Dana", "Sam"]
                            ),
                        ],
                        save: ["Dana", "Sam"].map {
                            SavedBooking(
                                id: $0, task_id: "t1", assignee_id: $0, date: "2026-12-29", start: "09:00", end: "12:00"
                            )
                        },
                        remove: [],
                        texts: []
                    )
                },
                onMove: { _, _ in }
            )
        }
        for people in [["Dana"], ["Sam"]] {
            try await keepPictures(people == ["Dana"] ? "running late" : "teammate running late", height: 844) { _ in
                RunningLateSheet(
                    people: people, meUserId: "Dana", nameOf: { $0 }, load: { _, _ in self.lateDay(people[0]) }, onMove: { _, _ in }
                )
            }
        }
        try await keepPictures("book everything", height: 844) { _ in
            FillWeekSheet(
                week: week,
                from: "2026-12-24",
                load: { _, _ in Self.filledWeek }, loadWeek: { _ in week },
                onBook: { _, _ in }
            )
        }
    }

    /// Another day for one visit, at the time that is free beside the others, and where it stands then.
    func testAVisitIsChangedBeforeEverythingIsBooked() async throws {
        let days = (0 ..< 14).map { PlannerClock.shift("2026-12-28", by: $0) }
        let working = PlannerDay(off: false, start: "08:00", end: "17:00", free: "08:00")
        func task(_ id: String, _ title: String) -> PlannerTask {
            PlannerTask(id: id, title: title, due: nil, done: false, booked: false, minutes: 120, assignee_ids: [], repeats: false)
        }
        func visit(_ id: String, _ title: String, _ day: String, _ start: String, _ end: String) -> FilledVisit {
            FilledVisit(task_id: id, title: title, date: day, start: start, end: end, assignee_ids: ["Sam"])
        }
        let week = PlannerWeek(
            today: "2026-12-28", days: days,
            people: ["Dana", "Sam"].map {
                PlannerPerson(
                    id: $0, name: $0, hours: [:], own_hours: false, days: Dictionary(uniqueKeysWithValues: days.map { ($0, working) })
                )
            },
            tasks: [task("t1", "Swap heater"), task("t2", "Mend fence"), task("t3", "Paint hallway")],
            bookings: [], more_tasks: false
        )
        let fence = visit("t2", "Mend fence", "2026-12-29", "08:00", "10:00")
        let filled = FilledWeek(
            people: ["Sam"], visits: [visit("t1", "Swap heater", "2026-12-28", "08:00", "10:00"), fence],
            save: [], texts: [], left: 1
        )
        let tuesday = week.with([fence]).usualTimes(task: week.task("t1"), assigneeId: "Sam", dates: ["2026-12-29"])
        XCTAssertEqual(tuesday, BookingTimes(start: "10:00", end: "12:00"))
        let early = BookingTimes(start: "09:00", end: "11:00")
        func chosen(_ times: BookingTimes) -> [String: ChosenVisit] {
            let choice = BookingChoice(taskId: "t1", assigneeIds: ["Sam"], dates: ["2026-12-29"], times: times)
            return ["t1": ChosenVisit(choice: choice, looked: week)]
        }
        for (name, chosen) in [("can change", [:]), ("changed", chosen(tuesday)), ("overlaps", chosen(early))] {
            try await keepPictures("book everything, one visit \(name)", height: 844) { _ in
                FillWeekSheet(
                    week: week, from: "2026-12-28", load: { _, _ in filled }, loadWeek: { _ in week }, onBook: { _, _ in }, chosen: chosen
                )
            }
        }
        try await keepPictures("book everything, one visit left out", height: 844) { _ in
            FillWeekSheet(
                week: week, from: "2026-12-28", load: { _, _ in filled }, loadWeek: { _ in week }, onBook: { _, _ in }, skipped: ["t2"]
            )
        }
        // A customer picked Wednesday at 8, when nobody is free. It gets another time by hand.
        var answered = week
        answered.tasks[2] = PlannerTask(
            id: "t3", title: "Paint hallway", due: nil, done: false, booked: false, minutes: 120, assignee_ids: [],
            offer: OfferedDay(
                picked_at: "2026-12-30T08:00:00Z", picked: PickedVisit(date: "2026-12-30", start: "08:00", end: "10:00")
            ),
            customer_text: CustomerText(customer: "Rita Moreau")
        )
        let noon = BookingChoice(taskId: "t3", assigneeIds: ["Sam"], dates: ["2026-12-30"], times: BookingTimes(start: "12:00", end: "14:00"))
        for (name, chosen) in [("has no room", [:]), ("goes to another time", ["t3": ChosenVisit(choice: noon, looked: answered)])] {
            try await keepPictures("book everything, what a customer picked \(name)", height: 844) { _ in
                FillWeekSheet(
                    week: answered, from: "2026-12-28", load: { _, _ in filled }, loadWeek: { _ in answered }, onBook: { _, _ in },
                    chosen: chosen
                )
                .environment(\.workspaceZone, .gmt)
            }
        }
        for (name, times) in [("before it is booked", tuesday), ("into one that is about to be booked", early)] {
            try await keepPictures("change a visit \(name)", height: 844) { _ in
                BookingSheet(
                    week: week,
                    start: BookingStart(taskId: "t1", assigneeIds: ["Sam"], planned: PlannedTime(dates: ["2026-12-29"], times: times)),
                    loadWeek: { _ in week }, onBook: { _, _ in nil }, onRemove: { _, _ in nil }, onOpenTask: nil, offers: nil,
                    besides: [fence]
                )
            }
        }
    }

    /// Due the day before its visit, in each place a visit is made or moved.
    func testAVisitAfterItsTaskIsDueSaysSo() async throws {
        let days = (0 ..< 14).map { PlannerClock.shift("2026-12-28", by: $0) }
        let open = PlannerDay(off: false, start: "08:00", end: "17:00", free: "08:00")
        let day = "2026-12-30"
        func task(_ id: String, _ title: String, due: String?) -> PlannerTask {
            PlannerTask(
                id: id, title: title, due: due, done: false, booked: false, minutes: nil, assignee_ids: ["Sam"], repeats: false
            )
        }
        let week = PlannerWeek(
            today: "2026-12-28",
            days: days,
            people: [
                PlannerPerson(
                    id: "Sam", name: "Sam Rivera", hours: [:], own_hours: false,
                    days: Dictionary(uniqueKeysWithValues: days.map { ($0, open) }), time_off: []
                ),
            ],
            tasks: [task("t1", "Swap the water heater", due: "2026-12-29"), task("t2", "Mend the fence", due: nil)],
            bookings: [
                PlannerBooking(id: "b1", task_id: "t1", assignee_id: "Sam", date: "2026-12-29", start: "09:00", end: "12:00"),
            ],
            more_tasks: false
        )
        try await keepPictures("book a visit after the due date", height: 844) { _ in
            BookingSheet(
                week: week, start: BookingStart(taskId: "t1", date: day), loadWeek: { _ in week },
                onBook: { _, _ in nil }, onRemove: { _, _ in nil }, onOpenTask: { _ in },
                offers: noOffers, onOffered: { _ in }
            )
        }
        // A time that is out with another customer.
        var offered = week
        offered.held = [HeldTime(task_id: "t9", assignee_id: "Sam", date: day, start: "08:00", end: "10:00", customer: "Rita Moreau")]
        let warning = PlannerWarning(reason: "offered", customer: "Rita Moreau")
        try await keepPictures("book a visit also offered to somebody", height: 844) { [offered] _ in
            BookingSheet(
                week: offered, start: BookingStart(taskId: "t2", date: day), loadWeek: { _ in offered },
                onBook: { _, _ in nil }, onRemove: { _, _ in nil }, onOpenTask: { _ in },
                offers: noOffers, onOffered: { _ in }
            )
        }
        offered.bookings.append(PlannerBooking(
            id: "b2", task_id: "t1", assignee_id: "Sam", date: day, start: "09:00", end: "12:00", warning: warning
        ))
        try await keepPictures("a visit also offered to somebody", height: 300) { [offered] _ in
            VStack {
                PlannerDayCard(
                    week: offered, date: day, onBook: { _ in }, onMove: { _ in }, canSetOff: { _ in true },
                    onTimeOff: { _ in }, onOpen: { _ in }
                )
                Spacer()
            }
            .padding(18)
            .background(BrandColor.canvas)
        }
        try await keepPictures("move a day after the due date", height: 844) { _ in
            MoveDaySheet(
                week: week, date: "2026-12-29", loadWeek: { _ in week },
                loadMove: { _ in
                    DayMove(
                        to: day,
                        visits: [
                            MovedVisit(
                                ids: ["b1"], task_id: "t1", title: "Swap the water heater", date: day, start: "09:00",
                                end: "12:00", assignee_ids: ["Sam"]
                            ),
                        ],
                        save: [SavedBooking(id: "b1", task_id: "t1", assignee_id: "Sam", date: day, start: "09:00", end: "12:00")],
                        remove: [], texts: []
                    )
                },
                onMove: { _, _ in }
            )
        }
        try await keepPictures("book everything after a due date", height: 844) { _ in
            FillWeekSheet(
                week: week, from: "2026-12-28",
                load: { _, _ in
                    FilledWeek(
                        people: ["Sam"],
                        visits: [("t1", "Swap the water heater", "09:00", "12:00"), ("t2", "Mend the fence", "13:00", "15:00")].map {
                            FilledVisit(task_id: $0.0, title: $0.1, date: day, start: $0.2, end: $0.3, assignee_ids: ["Sam"])
                        },
                        save: [], texts: [], left: 0
                    )
                },
                loadWeek: { _ in week },
                onBook: { _, _ in }
            )
        }
        let clock = TaskClock(in: .current)
        let tomorrow = Date(timeIntervalSinceNow: 86_400)
        let visit = Date(timeIntervalSinceNow: 2 * 86_400)
        let values = TaskFieldValues(
            booked: TaskWhen(day: clock.day(of: visit), at: visit, booked: true), due: TaskDue(day: clock.day(of: tomorrow)),
            people: [AssigneeFace(id: "Sam", name: "Sam Rivera")], customer: TaskCustomer(contactId: "c1", name: "Priya Shah")
        )
        try await keepPictures("a task with its visit after the due date", height: 480) { _ in taskPage(values) }
    }

    /// Rain stops the fence and not the kitchen: one visit stays, and one goes to a day of its own.
    func testADayMovesWithoutTheVisitsThatStay() async throws {
        let monday = "2026-12-28"
        let tuesday = "2026-12-29"
        let days = (0 ..< 14).map { PlannerClock.shift(monday, by: $0) }
        let working = Dictionary(uniqueKeysWithValues: days.map {
            ($0, PlannerDay(off: false, start: "08:00", end: "17:00", free: "08:00"))
        })
        let day: [(id: String, title: String, who: String, start: String, end: String)] = [
            ("fence", "Mend the fence", "Sam", "08:00", "12:00"), ("deck", "Stain the deck", "Dana", "08:00", "16:00"),
            ("faucet", "Swap the faucet", "Sam", "12:30", "14:00"), ("gate", "Hang the gate", "Sam", "14:30", "16:30"),
        ]
        let week = PlannerWeek(
            today: monday, days: days,
            people: ["Dana", "Sam"].map { PlannerPerson(id: $0, name: $0, hours: [:], own_hours: false, days: working) },
            tasks: day.map {
                PlannerTask(id: $0.id, title: $0.title, due: nil, done: false, booked: true, minutes: nil, assignee_ids: [$0.who])
            },
            bookings: day.map {
                PlannerBooking(id: $0.id, task_id: $0.id, assignee_id: $0.who, date: monday, start: $0.start, end: $0.end)
            },
            more_tasks: false
        )
        func move(_ ask: DayMoveAsk) -> DayMove {
            let going = day.filter { !ask.keep.contains($0.id) }
            return DayMove(
                to: tuesday,
                visits: going.map {
                    MovedVisit(
                        ids: [$0.id], task_id: $0.id, title: $0.title, date: tuesday, start: $0.start, end: $0.end,
                        assignee_ids: [$0.who]
                    )
                },
                save: going.map {
                    SavedBooking(id: $0.id, task_id: $0.id, assignee_id: $0.who, date: tuesday, start: $0.start, end: $0.end)
                },
                remove: [], texts: []
            )
        }
        func sheet(keep: [String] = [], chosen: [String: ChosenVisit] = [:]) -> some View {
            MoveDaySheet(
                week: week, date: monday, keep: keep, chosen: chosen, loadWeek: { _ in week }, loadMove: { move($0) },
                onMove: { _, _ in }
            )
        }
        let thursday = BookingChoice(
            taskId: "gate", assigneeIds: ["Sam"], dates: ["2026-12-31"], times: BookingTimes(start: "14:30", end: "16:30")
        )
        try await keepPictures("move a day, everything goes", height: 844) { _ in sheet() }
        try await keepPictures("move a day, one visit stays", height: 844) { _ in sheet(keep: ["faucet"]) }
        try await keepPictures("move a day, one visit goes elsewhere", height: 844) { _ in
            sheet(keep: ["faucet"], chosen: ["gate": ChosenVisit(choice: thursday, looked: week)])
        }
        try await keepPictures("change a visit while its day moves", height: 844) { _ in
            BookingSheet(
                week: week,
                start: BookingStart(
                    taskId: "gate", assigneeIds: ["Sam"], booking: week.bookings[3],
                    planned: PlannedTime(dates: [tuesday], times: thursday.times)
                ),
                loadWeek: { _ in week }, onBook: { _, _ in nil }, onRemove: { _, _ in nil }, onOpenTask: nil, offers: nil, besides: []
            )
        }
    }

    /// The task list marks the visit that comes too late, beside one that is in time.
    func testTheListMarksAVisitAfterItsTaskIsDue() async throws {
        let clock = TaskClock(in: .current)
        let visit = Date(timeIntervalSinceNow: 2 * 86_400)
        let at = encodeDueAt(visit)
        func booked(_ title: String, due: Double) -> TaskItem {
            TaskItem(
                id: title, company_id: "c1", message_id: nil, conversation_id: nil, title: title, description: "",
                assigned_user_id: nil, due_at: nil, due_on: clock.day(of: Date(timeIntervalSinceNow: due * 86_400)),
                scheduled_at: at, created_by_user_id: "u1", created_at: at, updated_at: at, done: false, done_at: nil,
                done_by_user_id: nil, status: "open", contact: nil, attachment_count: nil,
                assignees: [TaskProfile(user_id: "u2", display_name: "Sam Rivera")]
            )
        }
        let rows = [booked("Swap heater", due: 1), booked("Mend fence", due: 5)].map { DatedTask($0, clock: clock) }
        XCTAssertEqual(rows.map { $0.dueBeforeVisit != nil }, [true, false])
        try await keepPictures("a visit after the due date in the list", height: 260) { _ in
            VStack(alignment: .leading, spacing: 0) {
                TaskGroupSection(
                    group: GroupedTasks(group: .later, rows: rows), clock: clock, isOnePerson: false, showsAll: true,
                    context: TaskListContext(
                        showsPeople: true, people: [], selection: nil, ticks: [:],
                        onOpen: { _ in }, onTick: { _, _ in }, onAssign: { _ in }, onSelect: { _ in }
                    ),
                    onShowAll: {}
                )
            }
            .padding(.horizontal, 16)
            .background(BrandColor.canvas)
        }
    }

    func testTimesPickedOnAPhoneElsewhereNameTheirZone() async throws {
        // Hours from any clock a test phone is set to.
        let zone = try XCTUnwrap(TimeZone(identifier: "Asia/Tokyo"))
        let days = (0 ..< 14).map { PlannerClock.shift("2026-12-21", by: $0) }
        let task = PlannerTask(
            id: "t1", title: "Swap the water heater", due: nil, done: false, booked: false, minutes: nil, assignee_ids: [], repeats: false
        )
        let week = PlannerWeek(today: "2026-12-24", days: days, people: [], tasks: [task], bookings: [], more_tasks: false)
        try await keepPictures("book a visit elsewhere", height: 844) { _ in
            BookingSheet(
                week: week,
                start: BookingStart(taskId: "t1", date: "2026-12-29"),
                loadWeek: { _ in week },
                onBook: { _, _ in nil },
                onRemove: { _, _ in nil },
                onOpenTask: { _ in },
                offers: noOffers,
                onOffered: { _ in }
            )
            .environment(\.workspaceZone, zone)
        }
        let clock = TaskClock(in: zone)
        try await keepPictures("a due time elsewhere", height: 844) { _ in
            TaskDueSheet(initial: TaskDue(at: clock.now, clock: clock), clock: clock, onSave: { _ in })
        }
    }

    func testADayOffLooksLikeOneBesideAFreeDay() async throws {
        let date = "2026-12-29"
        let open = PlannerDay(off: false, start: "08:00", end: "17:00", free: "08:00")
        let shut = PlannerDay(off: true, start: "08:00", end: "17:00", free: "08:00")
        func person(_ name: String, _ day: PlannerDay, off: [TimeOff] = []) -> PlannerPerson {
            PlannerPerson(id: name, name: name, hours: [:], own_hours: false, days: [date: day], time_off: off)
        }
        func task(_ id: String, _ title: String, due: String? = nil, booked: Bool, repeats: Bool = false) -> PlannerTask {
            PlannerTask(
                id: id, title: title, due: due, done: false, booked: booked, minutes: nil, assignee_ids: [],
                repeats: repeats
            )
        }
        let week = PlannerWeek(
            today: "2026-12-28",
            days: (0 ..< 14).map { PlannerClock.shift("2026-12-28", by: $0) },
            people: [
                person("Mia Chen", open),
                person("Sam Rivera", shut, off: [TimeOff(id: "off-1", from: date, to: "2026-12-30")]),
                person("Leo Park", open),
                person("Ana Silva", shut),
            ],
            tasks: [
                task("t1", "Swap the water heater", booked: true, repeats: true),
                task("t2", "Mend the fence", booked: true),
                task("t3", "Paint the porch", booked: true),
                task("t4", "Patch the garage ceiling", due: "2026-12-23", booked: false),
                task("t5", "Clean the gutters", due: "2027-01-04", booked: false),
            ],
            bookings: [
                PlannerBooking(id: "b1", task_id: "t1", assignee_id: "Mia Chen", date: date, start: "09:00", end: "12:00"),
                PlannerBooking(
                    id: "b2", task_id: "t2", assignee_id: "Sam Rivera", date: date, start: "13:00", end: "15:00",
                    warning: PlannerWarning(reason: "off")
                ),
                PlannerBooking(id: "b3", task_id: "t3", assignee_id: nil, date: date, start: "10:00", end: "11:00"),
            ],
            more_tasks: false
        )
        try await keepPictures("a day in the planner", height: 844) { _ in
            VStack(spacing: 20) {
                ToBookLine(week: week, onBookAll: {}, onPick: { _ in })
                PlannerDayCard(
                    week: week, date: date, onBook: { _ in }, onMove: { _ in }, canSetOff: { _ in true },
                    onTimeOff: { _ in }, onOpen: { _ in }
                )
                Spacer()
            }
            .padding(18)
            .background(BrandColor.canvas)
        }
        var busier = week
        busier.tasks.append(task("t6", "Replace the rotten boards on the back porch", booked: true))
        busier.bookings.append(PlannerBooking(
            id: "b4", task_id: "t6", assignee_id: "Sam Rivera", date: date, start: "15:30", end: "17:00",
            warning: PlannerWarning(reason: "off")
        ))
        try await keepPictures("a day in the planner in large text", height: 1300, locale: MessageLocale.frCA) { _ in
            // As in the Planner, where nothing has to share the height of the screen.
            ScrollView {
                VStack(spacing: 20) {
                    ToBookLine(week: busier, onBookAll: {}, onPick: { _ in })
                    PlannerDayCard(
                        week: busier, date: date, onBook: { _ in }, onMove: { _ in }, canSetOff: { _ in true },
                        onTimeOff: { _ in }, onOpen: { _ in }
                    )
                }
                .padding(18)
            }
            .background(BrandColor.canvas)
            .dynamicTypeSize(.accessibility2)
        }
    }

    /// Somebody can't come. Their visits go to whoever is free, from beside their day off.
    func testTheVisitsOfSomebodyWhoIsOffGoToWhoeverIsFree() async throws {
        let date = "2026-12-28"
        let days = (0 ..< 14).map { PlannerClock.shift(date, by: $0) }
        func hours(off: Bool) -> PlannerDay { PlannerDay(off: off, start: "08:00", end: "17:00", free: "08:00") }
        func person(_ name: String, off: [TimeOff] = []) -> PlannerPerson {
            let plan = Dictionary(uniqueKeysWithValues: days.map { ($0, hours(off: $0 == date && !off.isEmpty)) })
            return PlannerPerson(id: name, name: name, hours: [:], own_hours: false, days: plan, time_off: off)
        }
        // Nobody is free for the last one, so they do it themselves once they are back.
        let work: [(id: String, title: String, start: String, end: String, who: String, on: String)] = [
            ("heater", "Swap the water heater", "08:00", "10:00", "Dana", date),
            ("gate", "Mend the fence", "10:30", "12:00", "Mia", date),
            ("faucet", "Paint the porch", "13:00", "15:00", "Sam", days[1]),
        ]
        let week = PlannerWeek(
            today: date, days: days,
            people: [person("Dana"), person("Sam", off: [TimeOff(id: "off-1", from: date, to: date)]), person("Mia")],
            tasks: work.map { PlannerTask(id: $0.id, title: $0.title, due: nil, done: false, booked: true, minutes: nil, assignee_ids: ["Sam"]) },
            bookings: work.map {
                PlannerBooking(
                    id: $0.id, task_id: $0.id, assignee_id: "Sam", date: date, start: $0.start, end: $0.end,
                    warning: PlannerWarning(reason: "off")
                )
            },
            more_tasks: false
        )
        let shared = DayMove(
            to: date,
            visits: work.map {
                MovedVisit(
                    ids: [$0.id], task_id: $0.id, title: $0.title, date: $0.on, start: $0.start, end: $0.end, assignee_ids: [$0.who]
                )
            },
            save: work.map { SavedBooking(id: $0.id, task_id: $0.id, assignee_id: $0.who, date: $0.on, start: $0.start, end: $0.end) },
            remove: [], texts: []
        )
        func card() -> some View {
            PlannerDayCard(
                week: week, date: date, onBook: { _ in }, onMove: { _ in }, canSetOff: { _ in true },
                onTimeOff: { _ in }, onOpen: { _ in }
            )
            .padding(18)
            .frame(maxHeight: .infinity, alignment: .top)
            .background(BrandColor.canvas)
        }
        try await keepPictures("somebody is off, planner", height: 520) { _ in card() }
        try await keepPictures("somebody is off, planner, narrow in French", width: 320, height: 560, locale: MessageLocale.frCA) { _ in card() }
        // One visit alone is given away in its own form, and in a crew it says who makes room.
        let late = BookingTimes(start: "15:00", end: "16:30")
        func visit(_ people: [String]? = nil) -> some View {
            BookingSheet(
                week: week, start: people.map { BookingStart(taskId: "gate", assigneeIds: $0, planned: PlannedTime(dates: [date], times: late)) } ?? BookingStart(booking: week.bookings[1]),
                loadWeek: { _ in week }, onBook: { _, _ in nil }, onRemove: { _, _ in nil }, onOpenTask: nil, offers: nil
            )
        }
        try await keepPictures("a visit somebody can't go to", height: 844) { _ in visit() }
        try await keepPictures("a visit one of a crew can't go to, narrow in French", width: 320, height: 760, locale: MessageLocale.frCA) { _ in
            visit(["Sam", "Mia"])
        }
        var asked: [DayMoveAsk] = []
        try await keepPictures("somebody is off, whoever is free", height: 844) { _ in
            MoveDaySheet(
                week: week, date: date, people: ["Sam"], loadWeek: { _ in week },
                loadMove: { ask in
                    asked.append(ask)
                    return shared
                },
                onMove: { _, _ in }
            )
        }
        XCTAssertEqual(asked.first, DayMoveAsk(from: date, person: "Sam", isShared: true))
    }

    func testATaskWhoseCustomerIsPickingATimeStandsBelowTheOthers() async throws {
        let today = TaskClock(in: .gmt).today
        func task(_ id: String, _ title: String, offer: OfferedDay? = nil) -> PlannerTask {
            PlannerTask(id: id, title: title, due: nil, done: false, booked: false, minutes: nil, assignee_ids: [], offer: offer, customer_text: offer == nil ? nil : CustomerText(customer: "Rita Moreau"))
        }
        let heater = task("t1", "Swap the water heater", offer: OfferedDay())
        let tap = task("t2", "Mend the fence", offer: OfferedDay(
            picked_at: "\(PlannerClock.shift(today, by: 1))T13:00:00Z",
            picked: PickedVisit(date: PlannerClock.shift(today, by: 1), start: "13:00", end: "15:00")
        ))
        func week(_ tasks: [PlannerTask]) -> PlannerWeek {
            PlannerWeek(
                today: today, days: (0 ..< 14).map { PlannerClock.shift(today, by: $0) }, people: [], tasks: tasks, bookings: [],
                more_tasks: false
            )
        }
        let both = week([heater, tap, task("t3", "Paint the porch"), task("t4", "Clean the gutters")])
        XCTAssertEqual(both.toBook.map(\.id), ["t2", "t3", "t4"])
        XCTAssertEqual(both.offered.map(\.id), ["t1"])
        for (name, week) in [("with others to book", both), ("with nothing to book", week([heater])), ("one has answered", week([tap]))] {
            try await keepPictures("customers picking a time, \(name)", height: 500) { _ in
                VStack {
                    ToBookLine(week: week, onBookAll: {}, onPick: { _ in }, isOpen: true)
                    Spacer()
                }
                .padding(18)
                .background(BrandColor.canvas)
                .environment(\.workspaceZone, .gmt)
            }
        }
    }

    func testACrewOnTheSameVisitIsOneRow() async throws {
        let date = "2026-12-28"
        let days = (0 ..< 14).map { PlannerClock.shift(date, by: $0) }
        let working = Dictionary(uniqueKeysWithValues: days.enumerated().map { index, day in
            (day, PlannerDay(off: index % 7 > 4, start: "08:00", end: "17:00", free: "16:00"))
        })
        // The crews are busy until Wednesday, so Thursday is the first day with room.
        let taken = Array(days.prefix(3))
        let thursday = days[3]
        let crews = [
            "garage": ["Ana Silva", "Ben Carter", "Chris Doyle", "Dana Brightside"],
            "driveway": ["Eli Novak", "Faye Lund", "Gus Romero"],
            "drywall": ["Hana Ito", "Ivan Petrov", "Kai Brooks"],
        ]
        let names = crews.values.flatMap { $0 } + ["Jo Walsh", "Leo Park"]
        func task(_ id: String, _ title: String, _ place: [String]) -> PlannerTask {
            var task = PlannerTask(
                id: id, title: title, due: nil, done: false, booked: true, minutes: nil, assignee_ids: []
            )
            task.place = place
            return task
        }
        let week = PlannerWeek(
            today: "2026-12-27",
            days: days,
            people: names.sorted().map { name in
                PlannerPerson(id: name, name: name, hours: [:], own_hours: false, days: working)
            },
            tasks: [
                task("garage", "Frame the garage", ["Mercer Homes", "41 Quarry Road"]),
                task("driveway", "Pour the driveway", ["Dale Finch", "9 Harbour Lane"]),
                task("drywall", "Drywall, second floor", ["Oak Street Dental", "220 Oak Street"]),
            ],
            bookings: crews.flatMap { crew in
                crew.value.flatMap { name in
                    taken.map { day in
                        PlannerBooking(
                            id: "\(name) \(day)", task_id: crew.key, assignee_id: name, date: day, start: "08:00",
                            end: "16:00"
                        )
                    }
                }
            },
            more_tasks: false
        )
        XCTAssertEqual(week.rows(on: [date]).map(\.people.count), [4, 3, 3, 1, 1])
        try await keepPictures("crews in the planner", height: 844) { _ in
            VStack(spacing: 20) {
                PlannerDayCard(
                    week: week, date: date, onBook: { _ in }, onMove: { _ in }, canSetOff: { _ in true },
                    onTimeOff: { _ in }, onOpen: { _ in }
                )
                Spacer()
            }
            .padding(18)
            .background(BrandColor.canvas)
        }
        let crew = crews["garage"] ?? []
        try await keepPictures("move a crew's visits", height: 844) { _ in
            MoveDaySheet(
                week: week,
                date: date,
                people: crew,
                loadWeek: { _ in week },
                loadMove: { ask in
                    XCTAssertEqual(ask.person, "Ana Silva")
                    return DayMove(
                        to: thursday,
                        visits: [
                            MovedVisit(
                                ids: crew.map { "\($0) \(date)" }, task_id: "garage", title: "Frame the garage",
                                date: thursday, start: "08:00", end: "16:00", assignee_ids: crew
                            ),
                        ],
                        save: [],
                        remove: ["Ana Silva"],
                        texts: ["garage"],
                        full: ["2026-12-29", "2026-12-30"]
                    )
                },
                onMove: { _, _ in }
            )
        }
        try await keepPictures("book a task for a crew", height: 844) { _ in
            BookingSheet(
                week: week,
                start: BookingStart(taskId: "garage", assigneeIds: crew, date: date),
                loadWeek: { _ in week },
                onBook: { _, _ in nil },
                onRemove: { _, _ in nil },
                onOpenTask: { _ in },
                offers: noOffers,
                onOffered: { _ in }
            )
        }
    }

    private static let filledWeek = FilledWeek(
        people: ["Sam"],
        visits: [
            FilledVisit(
                task_id: "garage", title: "Frame the garage", date: "2026-12-28", start: "08:00", end: "16:00",
                assignee_ids: ["Dana", "Sam"], carried: true
            ),
            FilledVisit(
                task_id: "garage", title: "Frame the garage", date: "2026-12-29", start: "08:00", end: "16:00",
                assignee_ids: ["Dana", "Sam"], carried: true
            ),
            FilledVisit(
                task_id: "garage", title: "Frame the garage", date: "2026-12-31", start: "08:00", end: "16:00",
                assignee_ids: ["Dana", "Sam"], carried: true
            ),
            FilledVisit(
                task_id: "t1", title: "Swap the water heater", date: "2026-12-29", start: "09:00", end: "12:00",
                assignee_ids: ["Sam"]
            ),
            FilledVisit(
                task_id: "t2", title: "Mend the fence", date: "2026-12-30", start: "08:00", end: "10:00",
                assignee_ids: ["Sam"]
            ),
        ],
        save: [],
        texts: ["t1"],
        left: 1
    )

    /// The rows of a task that both go to tomorrow, one the day after, and nobody the day after that.
    func testFinishedWorkCanBeDoneAgain() async throws {
        func next(_ year: Int) -> OtherTask {
            OtherTask(id: "t\(year)", when: TaskWhen(day: "\(year)-12-27", at: nil, booked: false))
        }
        let sam = AssigneeFace(id: "Sam", name: "Sam Rivera")
        let priya = TaskCustomer(contactId: "c1", name: "Priya Shah")
        var values = TaskFieldValues(people: [sam], customer: priya, address: "14 Birch Lane", isDone: true)
        try await keepPictures("finished work to do again", height: 420) { _ in taskPage(values) }
        values.nextOne = next(2027)
        try await keepPictures("finished work that comes back", height: 420) { _ in taskPage(values) }
        values.isDone = false
        values.nextOne = nil
        values.lastOne = next(2025)
        values.repeatRule = TaskRepeatRule(kind: TaskRepeatKind.afterDone, unit: TaskRepeatUnit.month, every: 12)
        try await keepPictures("work that came back", height: 480) { _ in taskPage(values) }
    }

    /// Its own page says when and by whom. In the list the newest is on top, each with its day.
    func testFinishedWorkSaysWhenItWasDone() async throws {
        let clock = TaskClock(in: .current)
        func done(_ title: String, daysAgo: Int) -> TaskItem {
            let at = encodeDueAt(Date(timeIntervalSinceNow: TimeInterval(-daysAgo) * 86_400))
            return TaskItem(
                id: title, company_id: "c1", message_id: nil, conversation_id: nil, title: title, description: "",
                assigned_user_id: nil, due_at: nil, due_on: "2026-12-01", scheduled_at: nil, created_by_user_id: "u1",
                created_at: at, updated_at: at, done: true, done_at: at, done_by_user_id: "u2", status: "done",
                contact: nil, attachment_count: nil,
                assignees: [TaskProfile(user_id: "u2", display_name: "Sam Rivera")]
            )
        }
        let sam = AssigneeFace(id: "Sam", name: "Sam Rivera")
        let finished = TaskWhen(day: "2026-12-24", at: Date(timeIntervalSince1970: 1_798_146_600), booked: false)
        let values = TaskFieldValues(
            booked: TaskWhen(day: "2026-12-24", at: Date(timeIntervalSince1970: 1_798_128_000), booked: true),
            people: [sam], customer: TaskCustomer(contactId: "c1", name: "Priya Shah"), address: "14 Birch Lane",
            isDone: true, finished: finished, finishedBy: sam
        )
        try await keepPictures("a finished task", height: 420) { _ in taskPage(values) }
        let page = Page(data: [done("Fix faucet", daysAgo: 0), done("Flush tank", daysAgo: 3)], next_cursor: nil)
        try await keepPictures("finished tasks in the list", height: 260) { _ in
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    DoneTasksSection(
                        done: page, failure: nil, loadingMore: false, clock: clock,
                        context: TaskListContext(
                            showsPeople: true, people: [], selection: nil, ticks: [:],
                            onOpen: { _ in }, onTick: { _, _ in }, onAssign: { _ in }, onSelect: { _ in }
                        ),
                        onRetry: {}, onLoadMore: {}
                    )
                }
            }
            .background(BrandColor.canvas)
        }
    }

    /// Somebody who can only look reads the same page without a single button on it (D335).
    func testATaskToReadOffersNothing() async throws {
        let clock = TaskClock(in: .current)
        let soon = Date(timeIntervalSinceNow: 86_400)
        let values = TaskFieldValues(
            booked: TaskWhen(day: clock.day(of: soon), at: soon, booked: true),
            due: TaskDue(day: clock.day(of: soon)),
            people: [AssigneeFace(id: "Sam", name: "Sam Rivera")],
            customer: TaskCustomer(contactId: "c1", name: "Priya Shah"), address: "14 Birch Lane",
            notes: "Shut the water off first", priority: .high,
            labels: [TaskLabel(id: "l1", name: "Warranty", color: nil)]
        )
        let clear = TaskFieldActions(
            setDue: { _ in }, setPeople: { _ in }, setAddress: { _ in }, setNotes: { _, _ in }, setPriority: { _ in },
            setRepeat: { _, _ in }, addTag: { _ in }, createTag: { _ in }, removeTag: { _ in }
        )
        try await keepPictures("a task to read", height: 520) { _ in
            taskPage(values, actions: clear, isReadOnly: true)
        }
    }

    /// The customer's row on the day of the visit: before the text, on the way, and when it never arrived.
    func testOnTheDayTheCustomerCanBeToldFromTheTask() async throws {
        let clock = TaskClock(in: .current)
        let nine = Calendar.current.date(bySettingHour: 9, minute: 0, second: 0, of: Date())
        let today = VisitAhead(id: "b0", when: TaskWhen(day: clock.today, at: nine, booked: true), crew: [])
        var values = TaskFieldValues(
            booked: today.when, visits: [today], customer: TaskCustomer(contactId: "c1", name: "Priya Shah"), address: "14 Birch Lane"
        )
        let choices = [10, 20, 30, 45].map { OnMyWayChoice(minutes: $0, text: "On my way - about \($0) minutes.") }
        values.onMyWay = choices
        try await keepPictures("on my way from the task", height: 420) { _ in taskPage(values) }
        // Whoever said it is on the visit from then on, also when the text failed (D307).
        let sam = AssigneeFace(id: "Sam", name: "Sam Rivera")
        values.visits = [VisitAhead(id: "b0", when: today.when, crew: [sam])]
        values.people = [sam]
        values.told = ToldCustomer(words: "Text not delivered", state: .failed)
        try await keepPictures("on my way that never arrived", height: 440) { _ in taskPage(values) }
        values.onMyWay = []
        values.canRunLate = true
        values.told = ToldCustomer(words: "You arrive about 9:20 AM")
        try await keepPictures("on the way to a task", height: 440) { _ in taskPage(values) }
        // Pushed back to ten, and the customer hasn't heard.
        let ten = Calendar.current.date(bySettingHour: 10, minute: 0, second: 0, of: Date())
        let later = TaskWhen(day: clock.today, at: ten, booked: true)
        values.booked = later
        values.visits = [VisitAhead(id: "b0", when: later, crew: [sam])]
        values.onMyWay = choices
        values.canTell = true
        values.told = ToldCustomer(words: "Still expects you about 9:20 AM", state: .outdated)
        try await keepPictures("a customer who wasn't told", height: 440) { _ in taskPage(values) }
        // And now they have.
        values.canTell = false
        values.canRunLate = false
        values.told = nil
        try await keepPictures("a customer who was told", height: 440) { _ in taskPage(values) }
    }

    private func taskPage(_ values: TaskFieldValues, actions: TaskFieldActions, isReadOnly: Bool) -> some View {
        TaskFields(
            values: values,
            actions: actions,
            choices: TaskFieldChoices(
                members: [], tags: [], meUserId: "Dana", textingCustomer: nil,
                searchCustomers: { _ in nil }, searchReferences: { _ in [] }
            ),
            isReadOnly: isReadOnly
        )
        .padding(18)
        .background(BrandColor.canvas)
    }

    private func taskPage(_ values: TaskFieldValues) -> some View {
        var actions = TaskFieldActions(
            setDue: { _ in }, setPeople: { _ in }, setAddress: { _ in }, setNotes: { _, _ in }, setPriority: { _ in },
            setRepeat: { _, _ in }, addTag: { _ in }, createTag: { _ in }, removeTag: { _ in }
        )
        if !values.isDone { actions.book = { _ in } }
        actions.again = { _ in }
        actions.sayOnMyWay = { _ in }
        actions.runLate = {}
        actions.tellThem = {}
        actions.openConversation = {}
        return taskPage(values, actions: actions, isReadOnly: false)
    }

    private func lateDay(_ person: String) -> DayMove {
        DayMove(
            to: "2026-12-28",
            visits: [
                MovedVisit(
                    task_id: "t1", title: "Swap the water heater", date: "2026-12-28", start: "13:30", end: "15:00",
                    assignee_ids: [person], was: VisitTimes(start: "13:00", end: "14:30")
                ),
                MovedVisit(
                    task_id: "t2", title: "Fix the porch light", date: "2026-12-28", start: "15:30", end: "16:30",
                    assignee_ids: ["Dana", "Sam"], was: VisitTimes(start: "15:00", end: "16:00"), untold: true, customer: "Maria Alvarez"
                ),
            ],
            save: [
                SavedBooking(
                    id: "b1", task_id: "t1", assignee_id: person, date: "2026-12-28", start: "13:30", end: "15:00"
                ),
            ],
            remove: [],
            texts: ["t1"]
        )
    }

    private func visitsOfTwoPeople() -> some View {
        let dana = AssigneeFace(id: "Dana", name: "Dana Brightside")
        let sam = AssigneeFace(id: "Sam", name: "Sam Rivera")
        let clock = TaskClock(in: .current)
        let visits = [[dana, sam], [sam], []].enumerated().map { index, crew in
            let at = Date(timeIntervalSinceNow: TimeInterval(index + 1) * 86_400)
            return VisitAhead(id: "b\(index)", when: TaskWhen(day: clock.day(of: at), at: at, booked: true), crew: crew)
        }
        return taskPage(TaskFieldValues(booked: visits[0].when, visits: visits, isConfirmed: true, people: [dana, sam]))
    }
}
