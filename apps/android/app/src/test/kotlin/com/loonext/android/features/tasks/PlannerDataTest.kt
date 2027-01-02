package com.loonext.android.features.tasks

import java.io.File
import java.time.LocalDate
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class PlannerDataTest {

    private val free = PlannerDay(off = false, start = "08:00", end = "17:00", free = "08:00")
    private val off = PlannerDay(off = true, start = "08:00", end = "17:00", free = "08:00")
    private val sam = PlannerPerson(
        "sam",
        "Sam",
        days = mapOf(WED to free.copy(free = "17:30"), THU to free.copy(free = "10:30"), FRI to free, SAT to off),
    )
    private val dana = PlannerPerson("dana", "Dana", days = mapOf(WED to free, THU to free, FRI to free, SAT to off))
    private val paint = PlannerTask("paint", "Paint the Harris house", assignee_ids = listOf("dana", "gone"))
    private val faucet = PlannerTask("faucet", "Fit new faucet", minutes = 45, booked = true)
    private val booked = PlannerBooking("b1", "faucet", "sam", THU, "13:00", "14:00")
    private val week = PlannerWeek(
        today = WED,
        days = listOf(WED, THU, FRI, SAT),
        people = listOf(dana, sam),
        tasks = listOf(paint, faucet),
        bookings = listOf(booked),
    )

    @Test
    fun `a week starts on Monday`() {
        assertEquals(LocalDate.parse("2026-12-21"), mondayOf(LocalDate.parse("2026-12-27")))
        assertEquals(LocalDate.parse("2026-12-21"), mondayOf(LocalDate.parse("2026-12-21")))
    }

    @Test
    fun `a booking starts with the person pressed, else the people on the task, else nobody yet`() {
        assertEquals(listOf("sam"), week.likelyPeople(BookingStart(taskId = "paint", assigneeIds = listOf("sam"))))
        assertEquals(listOf("dana"), week.likelyPeople(BookingStart(taskId = "paint")))
        assertEquals(emptyList<String>(), week.likelyPeople(BookingStart()))
        val open = booked.copy(task_id = "paint", assignee_id = null)
        assertEquals(emptyList<String>(), week.likelyPeople(BookingStart(taskId = "paint", booking = open)))
        assertEquals(listOf("sam"), week.copy(people = listOf(sam)).likelyPeople(BookingStart()))
    }

    @Serializable
    private data class RowCase(
        val name: String,
        val dates: List<String>,
        val people: List<Who>,
        val visits: List<Visit>,
        val rows: List<List<String>>,
    ) {
        @Serializable
        data class Who(val id: String, val away: List<String>? = null)

        @Serializable
        data class Visit(
            val who: String, val task: String, val date: String, val start: String, val end: String, val warning: PlannerWarning? = null,
        )
    }

    private fun vectors(name: String): String = generateSequence(File("").absoluteFile) { it.parentFile }
        .map { File(it, "packages/shared/vectors/$name.json") }.first { it.exists() }.readText()

    @Serializable
    private data class FreeCase(val name: String, val free: String, val booked: List<List<String>>, val planned: List<List<String>>, val next: String)

    @Test
    fun `the next free time passes visits that are only planned, on every client`() {
        val cases = Json.decodeFromString<List<FreeCase>>(vectors("planner-free"))
        assertEquals(7, cases.size)
        val day = "2026-12-22"
        for (case in cases) {
            val week = PlannerWeek(
                today = day,
                days = listOf(day),
                people = listOf(PlannerPerson("sam", "Sam", days = mapOf(day to PlannerDay(off = false, start = "08:00", end = "17:00", free = case.free)))),
                tasks = emptyList(),
                bookings = case.booked.mapIndexed { index, (start, end) -> PlannerBooking("b$index", "paint", "sam", day, start, end) },
            )
            val crew = week.withVisits(case.planned.map { (start, end) -> FilledVisit("quote", "Quote", day, start, end, listOf("sam")) })
            assertEquals(case.name, case.next, crew.people.single().days.getValue(day).free)
            assertEquals(case.name, case.booked.size + case.planned.size, crew.bookings.size)
        }
    }

    @Test
    fun `people whose days are the same share a row, on every client`() {
        val cases = Json.decodeFromString<List<RowCase>>(vectors("planner-rows"))
        assertEquals(8, cases.size)
        for (case in cases) {
            val week = PlannerWeek(
                today = case.dates[0],
                days = case.dates,
                people = case.people.map { (id, away) ->
                    PlannerPerson(
                        id, id, days = case.dates.associateWith { free },
                        time_off = listOfNotNull(away?.let { TimeOff("off", it[0], it[1]) }),
                    )
                },
                tasks = emptyList(),
                bookings = case.visits.mapIndexed { index, it ->
                    PlannerBooking("b$index", it.task, it.who, it.date, it.start, it.end, it.warning)
                },
            )
            assertEquals(case.name, case.rows, week.rows(case.dates).map { row -> row.map { it.id } })
        }
    }

    @Serializable
    private data class StandInCase(
        val name: String, val people: List<Who>, val visits: List<RowCase.Visit>, val onTask: List<String> = emptyList(),
        val held: List<RowCase.Visit> = emptyList(), val going: List<String>, val dates: List<String>, val start: String, val end: String,
        val can: Can?,
    ) {
        @Serializable
        data class Who(val id: String, val off: List<String> = emptyList())

        @Serializable
        data class Can(val id: String, val instead: String)
    }

    @Test
    fun `somebody who can go takes the place of one who can't, on every client`() {
        val cases = Json.decodeFromString<List<StandInCase>>(vectors("planner-stand-in"))
        assertEquals(9, cases.size)
        val days = listOf("2026-12-28", "2026-12-29", "2026-12-30")
        for (case in cases) {
            val week = PlannerWeek(
                today = days[0],
                days = days,
                people = case.people.map { (id, away) -> PlannerPerson(id, id, days = days.associateWith { free.copy(off = it in away) }) },
                tasks = listOf(PlannerTask("paint", "Paint", assignee_ids = case.onTask), PlannerTask("fence", "Fence")),
                bookings = case.visits.mapIndexed { index, it -> PlannerBooking("b$index", it.task, it.who, it.date, it.start, it.end) },
                held = case.held.map { HeldTime(it.task, it.who, it.date, it.start, it.end) },
            )
            val found = week.standIn(BookingChoice("paint", case.going, case.dates, case.start, case.end))
            assertEquals(case.name, case.can, found?.let { StandInCase.Can(it.goes.id, it.instead.id) })
        }
    }

    @Test
    fun `a crew's visit is taken off as one, and what is over stays`() {
        val over = booked.copy(id = "b0", date = "2026-01-05")
        val both = booked.copy(id = "b2", assignee_id = "dana")
        val open = booked.copy(id = "b3", assignee_id = null)
        val all = week.copy(bookings = listOf(over, booked, both, open))
        val left = all.visitsLeft(all.visitOf(booked)).map { visit -> visit.map { it.id } }
        assertEquals(listOf(listOf("b1", "b2"), listOf("b3")), left)
    }

    @Test
    fun `the day offered is the first one with time left`() {
        assertEquals(THU, week.nextWorkingDay("sam", WED))
        assertEquals(WED, week.nextWorkingDay("dana", WED))
        assertEquals(SAT, week.nextWorkingDay("dana", SAT))
        assertEquals(WED, week.nextWorkingDay(null, WED))
        // A weekend nobody said they work counts only when it is asked for.
        val rested = dana.copy(days = mapOf(WED to free.copy(rest = true), THU to free.copy(rest = true), FRI to free))
        val alone = week.copy(people = listOf(rested))
        assertEquals(FRI, alone.nextWorkingDay("dana", null))
        assertEquals(THU, alone.nextWorkingDay("dana", THU))
        assertEquals(FRI, alone.workingDayAfter("dana", WED))
        assertEquals(SAT, alone.workingDayAfter("dana", FRI))
    }

    @Test
    fun `one day starts when the person is free, several are whole days`() {
        assertEquals("10:30" to "11:15", week.usualTimes(faucet, "sam", listOf(THU)))
        assertEquals("10:30" to "12:30", week.usualTimes(paint, "sam", listOf(THU)))
        assertEquals("08:00" to "17:00", week.usualTimes(paint, "sam", listOf(FRI, THU)))
        val alone = PlannerPerson("ana", "Ana", days = mapOf(THU to off))
        assertEquals("08:00" to "10:00", week.usualTimes(paint, null, listOf(THU)))
        assertEquals("10:30" to "12:30", week.copy(people = listOf(alone, sam)).usualTimes(paint, null, listOf(THU)))
    }

    @Test
    fun `a planned time stays when somebody goes along, and changes with the day or for somebody else`() {
        val planned = PlannedTime(listOf(THU), "15:00", "16:00")
        for (people in listOf(listOf("dana"), listOf("dana", "sam"), emptyList())) {
            assertEquals("15:00" to "16:00", week.timesInPlan(planned, listOf("dana"), people, listOf(THU)))
        }
        assertEquals("10:30" to "11:30", week.timesInPlan(planned, listOf("dana"), listOf("sam"), listOf(THU)))
        assertEquals("08:00" to "09:00", week.timesInPlan(planned, listOf("sam"), listOf("sam"), listOf(FRI)))
        // One that is booked keeps the time it has, unless somebody is busy then and another time is free.
        val moves = PlannerBooking("m1", "faucet", "dana", WED, "14:00", "15:30")
        assertEquals("14:00" to "15:30", week.timesInPlan(planned, listOf("dana"), listOf("sam"), listOf(THU), moves))
        val busy = week.copy(bookings = listOf(PlannerBooking("m2", "paint", "sam", THU, "15:00", "16:00")))
        assertEquals("10:30" to "11:30", busy.timesInPlan(planned, listOf("dana"), listOf("sam"), listOf(THU), moves))
        val full = busy.copy(bookings = listOf(PlannerBooking("m2", "paint", "sam", THU, "08:00", "16:00")))
        assertEquals("14:00" to "15:30", full.timesInPlan(planned, listOf("dana"), listOf("sam"), listOf(THU), moves))
    }

    @Test
    fun `a booking says who is busy, off or outside their hours while it is made`() {
        val open = mapOf("mon" to com.loonext.android.core.model.DayHours("08:00", "17:00"))
        val crew = week.copy(people = listOf(dana, sam.copy(hours = open)))
        fun clash(start: String, end: String, people: List<String> = listOf("sam"), dates: List<String> = listOf(THU)) =
            crew.clashOf(BookingChoice("paint", people, dates, start, end))
        assertEquals(PlannerWarning("overlap", title = "Fit new faucet"), clash("13:30", "15:00", listOf("dana", "sam")))
        assertEquals(PlannerWarning("off"), clash("14:00", "15:00", dates = listOf(THU, SAT)))
        assertEquals(PlannerWarning("hours"), clash("07:30", "08:30"))
        assertEquals(PlannerWarning("hours"), clash("22:00", "02:00"))
        assertEquals(null, clash("14:00", "15:00"))
        assertEquals(null, clash("13:00", "14:00", emptyList()))
        // Nobody set hours, and a day that has passed is nobody's problem.
        assertEquals(null, clash("06:00", "07:00", listOf("dana")))
        assertEquals(null, crew.copy(today = FRI).clashOf(BookingChoice("paint", listOf("sam"), listOf(THU), "13:00", "14:00")))
        assertEquals(null, crew.clashOf(BookingChoice("faucet", listOf("sam"), listOf(THU), "13:30", "14:30")))
        // What is done is in nobody's way.
        val finished = crew.copy(tasks = listOf(paint, faucet.copy(done = true)))
        assertEquals(null, finished.clashOf(BookingChoice("paint", listOf("sam"), listOf(THU), "13:30", "14:30")))
    }

    @Test
    fun `a visit after the day its task is due says so`() {
        fun clash(due: String, repeats: Boolean = false, date: String = FRI) =
            week.copy(tasks = listOf(paint.copy(due = due, repeats = repeats)), bookings = emptyList())
                .clashOf(BookingChoice("paint", listOf("dana"), listOf(date), "13:00", "14:00"))
        assertEquals(PlannerWarning("due", due = THU), clash(due = THU))
        assertEquals("After its due date, Thu Dec 24", warningText(clash(due = THU)!!, "en"))
        assertEquals(null, clash(due = THU, date = THU))
        // It was late already, or the repeat made the date.
        assertEquals(null, clash(due = "2026-12-22"))
        assertEquals(null, clash(due = THU, repeats = true))
        assertEquals(null, warningText(PlannerWarning("something new"), "en"))
    }

    @Test
    fun `a visit says whose time it may become while a customer is choosing`() {
        val out = week.copy(held = listOf(HeldTime("fence", "sam", THU, "15:00", "16:00", "Maria")))
        fun clash(start: String, end: String, by: String = "sam", task: String = "paint") =
            out.clashOf(BookingChoice(task, listOf(by), listOf(THU), start, end))
        assertEquals(PlannerWarning("offered", customer = "Maria"), clash("15:30", "17:00"))
        assertEquals(null, clash("16:00", "17:00"))
        assertEquals(null, clash("15:30", "17:00", by = "dana"))
        // Their own visit, at one of the times they were offered.
        assertEquals(null, clash("15:00", "16:00", task = "fence"))
        assertEquals("overlap", clash("13:30", "15:30")?.reason)
        assertEquals("Also offered to Maria", warningText(PlannerWarning("offered", customer = "Maria"), "en"))
        assertEquals("Aussi proposée à un client", warningText(PlannerWarning("offered"), "fr-CA"))
    }

    @Test
    fun `a visit says which time the customer picked when it goes to another one`() {
        val answered = paint.copy(offer = OfferedDay("2026-12-24T14:00:00Z", PickedVisit(THU, "14:00", "15:00")), customer_text = CustomerText("Maria"))
        val waiting = week.copy(tasks = listOf(answered, faucet))
        fun clash(start: String, end: String, dates: List<String> = listOf(THU)) =
            waiting.clashOf(BookingChoice("paint", listOf("sam"), dates, start, end))
        val says = PlannerWarning("picked", pickedAt = "2026-12-24T14:00:00Z", customer = "Maria")
        assertEquals(null, clash("14:00", "16:00"))
        assertEquals(says, clash("15:00", "16:00"))
        assertEquals(says, clash("14:00", "15:00", listOf(THU, FRI)))
        // Who is busy comes first: nobody can go then.
        assertEquals("overlap", clash("13:30", "15:00")?.reason)
        // Another day, or somebody else, keeps the time they agreed to.
        val planned = PlannedTime(listOf(THU), "14:00", "15:00")
        assertEquals("14:00" to "15:00", waiting.timesInPlan(planned, emptyList(), listOf("sam"), listOf(FRI), answered.agreed))
    }

    @Test
    fun `a visit shows what the server found until it is changed`() {
        val visit = booked.copy(warning = PlannerWarning("travel", minutes = 20))
        val choice = BookingChoice("faucet", listOf("sam"), listOf(THU), "13:00", "14:00")
        assertEquals(visit.warning, week.clashOf(choice, listOf(visit)))
        assertEquals(null, week.clashOf(choice.copy(start = "13:30", end = "14:30"), listOf(visit)))
        assertEquals(null, week.clashOf(choice.copy(assigneeIds = emptyList()), listOf(visit)))
    }

    @Test
    fun `lengths carry past midnight`() {
        assertEquals("00:30", addMinutes("22:30", 120))
        assertEquals(120L, minutesBetween("22:30", "00:30"))
        assertEquals(60L, minutesBetween("13:00", "14:00"))
    }

    @Test
    fun `everybody chosen gets a booking on every day, and one already there is changed`() {
        val change = week.changeFor(BookingChoice("faucet", listOf("sam", "dana"), listOf(THU, FRI), "09:00", "10:00"))
        assertEquals(
            listOf("sam" to THU, "dana" to THU, "sam" to FRI, "dana" to FRI),
            change.save.map { it.assignee_id to it.date },
        )
        assertEquals("b1", change.save.first().id)
        assertEquals(4, change.save.map { it.id }.toSet().size)
        assertEquals(emptyList<String>(), change.remove)
    }

    @Test
    fun `moving a booking keeps it, and moving it onto another of the same task leaves one`() {
        val moved = week.changeFor(BookingChoice("faucet", listOf("dana"), listOf(FRI), "13:00", "14:00"), listOf(booked))
        assertEquals(listOf("b1"), moved.save.map { it.id })
        assertEquals(emptyList<String>(), moved.remove)

        val two = week.copy(bookings = listOf(booked, booked.copy(id = "b2", date = FRI)))
        val merged = two.changeFor(BookingChoice("faucet", listOf("sam"), listOf(FRI), "13:00", "14:00"), listOf(booked))
        assertEquals(listOf("b2"), merged.save.map { it.id })
        assertEquals(listOf("b1"), merged.remove)
    }

    @Test
    fun `adding a day to a booking keeps the first and makes the second`() {
        val change = week.changeFor(BookingChoice("faucet", listOf("sam"), listOf(THU, FRI), "13:00", "14:00"), listOf(booked))
        assertEquals("b1", change.save[0].id)
        assertNotEquals("b1", change.save[1].id)
    }

    @Test
    fun `a visit nobody has yet is filled before another is added`() {
        val open = booked.copy(assignee_id = null)
        val change = week.copy(bookings = listOf(open))
            .changeFor(BookingChoice("faucet", listOf("sam", "dana"), listOf(THU), "13:00", "14:00"))
        assertEquals(listOf("sam", "dana"), change.save.map { it.assignee_id })
        assertEquals("b1", change.save[0].id)
        assertNotEquals("b1", change.save[1].id)
    }

    @Test
    fun `taking everybody off a booking keeps the visit`() {
        val change = week.changeFor(BookingChoice("faucet", emptyList(), listOf(THU), "13:00", "14:00"), listOf(booked))
        assertEquals(listOf(booked.copy(assignee_id = null)), change.save)
        assertEquals(emptyList<String>(), change.remove)
    }

    @Test
    fun `the notice says where a visit went`() {
        val visit = PlannerBooking("b", "paint", "sam", THU, "10:00", "11:00")
        val stays = BookingChoice("paint", emptyList(), listOf(THU), "10:00", "11:00")
        fun said(choice: BookingChoice, was: PlannerBooking? = visit) =
            bookedMessage(choice, week, "en", was).replace(Regex("[\\u2009\\u202F]"), " ")
        assertEquals("Moved to Fri Dec 25, 10 – 11 AM.", said(stays.copy(dates = listOf(FRI))))
        assertEquals("Moved to Thu Dec 24, 1 – 2 PM.", said(stays.copy(start = "13:00", end = "14:00")))
        assertEquals("Booked for Thu Dec 24. Nobody is going yet.", said(stays))
        assertEquals("Booked for Fri Dec 25. Nobody is going yet.", said(stays.copy(dates = listOf(FRI)), was = null))
    }

    @Test
    fun `somebody who works alone isn't named`() {
        val alone = week.copy(people = week.people.filter { it.id == "sam" })
        val choice = BookingChoice("paint", listOf("sam"), listOf(FRI), "10:00", "11:00")
        assertEquals("Booked for Fri Dec 25.", bookedMessage(choice, alone, "en"))
    }

    @Test
    fun `the week shows a change before the server answers`() {
        val added = PlannerBooking("b2", "paint", "dana", THU, "08:00", "17:00")
        val next = week.applying(BookingChange(listOf(added)))
        assertEquals(listOf("b2", "b1"), next.bookings.map { it.id })
        assertEquals(emptyList<PlannerTask>(), next.toBook())
        assertEquals(listOf("b1"), next.applying(BookingChange(remove = listOf("b2"))).bookings.map { it.id })
    }

    @Test
    fun `tasks to book are open, unbooked and in due order`() {
        val late = PlannerTask("late", "Quote", due = "2026-12-01")
        val done = PlannerTask("done", "Old", done = true)
        assertEquals(listOf("late", "paint"), week.copy(tasks = listOf(paint, faucet, done, late)).toBook().map { it.id })
    }

    @Test
    fun `a day has work when one of those asked about is booked, or anybody when nobody is named`() {
        assertEquals(listOf(true, false, true), listOf(listOf("sam"), listOf("dana"), emptyList()).map { week.hasWork(it, THU) })
        assertEquals(false, week.hasWork(emptyList(), FRI))
        // Whoever is going to the task that is being booked, it has that day already.
        assertEquals(true, week.hasWork(listOf("dana"), THU, taskId = "faucet"))
    }

    @Test
    fun `days off run from the first pressed to the last`() {
        assertEquals(listOf(THU), daysPicked(emptyList(), THU))
        assertEquals(listOf(WED, THU, FRI), daysPicked(listOf(WED), FRI))
        assertEquals(listOf(THU), daysPicked(listOf(WED, THU, FRI), THU))
        assertEquals(listOf(WED), daysPicked(listOf(THU), WED))
        assertEquals(emptyList<String>(), daysPicked(listOf(THU), THU))
    }

    private companion object {
        const val WED = "2026-12-23"
        const val THU = "2026-12-24"
        const val FRI = "2026-12-25"
        const val SAT = "2026-12-26"
    }
}
