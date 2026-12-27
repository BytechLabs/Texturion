package com.loonext.android.features.tasks

import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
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

    @Test
    fun `people whose days are the same share a row, on every client`() {
        val file = generateSequence(File("").absoluteFile) { it.parentFile }
            .map { File(it, "packages/shared/vectors/planner-rows.json") }.first { it.exists() }
        val cases = Json.decodeFromString<List<RowCase>>(file.readText())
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
    fun `texting the customer is offered for a visit that is new or moves, while there is time`() {
        val roof = paint.copy(customer_text = CustomerText("Maria", on = true, from = "${THU}T09:00"))
        val booked = PlannerBooking("b", "paint", "sam", THU, "10:00", "11:00")
        assertEquals("Maria", roof.customerToText(listOf(FRI, THU), "09:01")?.customer)
        assertEquals(null, roof.customerToText(listOf(FRI, THU), "09:00"))
        assertEquals(null, roof.customerToText(emptyList(), "09:01"))
        assertEquals(null, paint.customerToText(listOf(FRI), "09:01"))
        assertEquals(null, roof.customerToText(listOf(THU), "10:00", booked))
        assertEquals("Maria", roof.customerToText(listOf(THU), "11:00", booked)?.customer)
    }

    @Test
    fun `the customer isn't told about another day of the visit they expect`() {
        val roof = paint.copy(customer_text = CustomerText("Maria", on = true, from = "${WED}T09:00", next = "${THU}T10:00"))
        val expected = booked.copy(date = THU, start = "10:00")
        assertEquals(null, roof.customerToText(listOf(FRI), "10:00"))
        assertEquals("Maria", roof.customerToText(listOf(WED), "10:00")?.customer)
        assertEquals("Maria", roof.customerToText(listOf(FRI), "10:00", expected)?.customer)
        assertEquals(null, roof.customerToText(listOf(SAT), "10:00", expected.copy(date = FRI)))
    }

    @Test
    fun `the customer is only told when the choice is on`() {
        val choice = BookingChoice("faucet", listOf("sam"), listOf(THU), "13:00", "14:00")
        fun sent(text: Boolean?) = week.changeFor(choice.copy(text = text)).let { it.reminders to it.texts }
        assertEquals(null to null, sent(null))
        assertEquals(listOf(TaskReminder("faucet", on = false)) to emptyList<String>(), sent(false))
        assertEquals(listOf(TaskReminder("faucet", on = true)) to listOf("faucet"), sent(true))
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
    fun `the message says when the text goes`() {
        val now = Instant.parse("2026-12-24T14:31:00Z")
        fun news(name: String?, at: String) = textNews(VisitText(name, at), "en", now, ZoneOffset.UTC)
        assertEquals("Maria gets a text at 2:41 PM.", news("Maria", "2026-12-24T14:41:00Z"))
        assertEquals("The customer gets a text tomorrow at 8:00 AM.", news(null, "2026-12-25T08:00:00Z"))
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
