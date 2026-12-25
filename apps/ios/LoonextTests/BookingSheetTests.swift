import SwiftUI
import XCTest

@testable import Loonext

@MainActor
final class BookingSheetTests: XCTestCase {
    func testTextingTheCustomerIsInTheBookingSheet() async throws {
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
                    customer_text: CustomerText(customer: "Maria Alvarez", on: true, from: "2026-12-24T12:00"),
                    repeats: true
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
                onRemove: { _, _ in },
                onOpenTask: { _ in }
            )
        }
        try await keepPictures("move a visit", height: 844) { _ in
            BookingSheet(
                week: week,
                start: BookingStart(booking: week.bookings[0]),
                loadWeek: { _ in week },
                onBook: { _, _ in nil },
                onRemove: { _, _ in },
                onOpenTask: { _ in }
            )
        }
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
                                task_id: "t1", title: "Swap the water heater", date: "2026-12-29", start: "09:00",
                                end: "12:00", assignee_ids: ["Dana", "Sam"]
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
        try await keepPictures("book everything", height: 844) { _ in
            FillWeekSheet(
                week: week,
                from: "2026-12-24",
                load: { _, _ in Self.filledWeek },
                onBook: { _, _ in }
            )
        }
    }

    private static let filledWeek = FilledWeek(
        people: ["Sam"],
        visits: [
            MovedVisit(
                task_id: "t1", title: "Swap the water heater", date: "2026-12-29", start: "09:00", end: "12:00",
                assignee_ids: ["Sam"]
            ),
            MovedVisit(
                task_id: "t2", title: "Mend the fence", date: "2026-12-30", start: "08:00", end: "10:00",
                assignee_ids: ["Dana"]
            ),
        ],
        save: [],
        texts: ["t1"],
        left: 1
    )

    func testTheTextAboutAMovedVisitCanBeEditedStraightAway() async throws {
        try await keepPictures("the customer's text", height: 460) { server in
            BookingCorrectionSheet(
                repository: MessagingRepository(
                    api: AppGraph(sessionStore: signedInStore(), transport: server).api
                ),
                companyId: "c1",
                notice: BookingCorrectionNotice(
                    id: "m1",
                    body: "Harbour Painting: your visit has moved to Tuesday, December 29 at 9 AM. "
                        + "Reply here if that doesn't work.",
                    recipient: "Maria Alvarez"
                )
            )
        }
    }
}
