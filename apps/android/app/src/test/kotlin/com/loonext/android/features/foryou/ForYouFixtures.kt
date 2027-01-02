package com.loonext.android.features.foryou

import com.loonext.android.core.model.Call
import com.loonext.android.core.model.CallOutcome
import com.loonext.android.core.model.ContactSummary
import com.loonext.android.core.model.ConversationSnippet
import com.loonext.android.core.model.FailedText
import com.loonext.android.core.model.ForYou
import com.loonext.android.core.model.ForYouFollowUp
import com.loonext.android.core.model.ForYouTask
import com.loonext.android.core.model.ForYouTextAlert
import com.loonext.android.core.model.ForYouTotals
import com.loonext.android.core.model.ForYouTriage
import com.loonext.android.core.model.ForYouTriageConversation
import com.loonext.android.core.model.ForYouTriageTask
import com.loonext.android.core.model.ForYouWaiting
import com.loonext.android.core.model.LeadSourceCount
import com.loonext.android.core.model.LeadSourceReport
import com.loonext.android.core.model.DecidedQuote
import com.loonext.android.core.model.PipelineReport
import com.loonext.android.core.model.PipelineReportResponse
import com.loonext.android.core.model.PoorRatedJob
import com.loonext.android.core.model.ResponseTimeBaseline
import com.loonext.android.core.model.ResponseTimeNumber
import com.loonext.android.core.model.ResponseTimeReport
import com.loonext.android.core.model.ResponseTimeSide
import com.loonext.android.core.model.SatisfactionBaseline
import com.loonext.android.core.model.SatisfactionReport
import com.loonext.android.core.model.UnansweredCustomer
import com.loonext.android.core.model.ScheduleDecision
import com.loonext.android.core.model.ScheduleDecisionConnection
import com.loonext.android.core.model.ScheduleDecisionDifferences
import com.loonext.android.core.model.ScheduleDecisionRefusal
import com.loonext.android.core.model.ScheduleDecisionSnapshot
import com.loonext.android.core.model.ScheduleDecisionTask
import com.loonext.android.features.payments.MoneyOwed
import com.loonext.android.features.payments.MoneyTotal
import com.loonext.android.features.payments.PaymentContact
import com.loonext.android.features.payments.PaymentRequest
import com.loonext.android.features.quotes.Quote
import com.loonext.android.features.quotes.QuoteContact
import com.loonext.android.features.quotes.QuoteOption
import com.loonext.android.features.quotes.QuoteStatus
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime

/** A full working day, the same one the website's pictures show. */
internal fun fullDay(now: ZonedDateTime = ZonedDateTime.now()): ForYouContent {
    fun ago(minutes: Long) = now.minusMinutes(minutes).toInstant().toString()
    val decided = listOf(
        DecidedQuote(
            "q1", "lost", ago(4320), ContactSummary("p11", "Hank Howell", "+14155560190"),
            description = "Repipe the basement", decline_reason = "Went with somebody cheaper", amount_cents = 240_000, highest_cents = 310_000, currency = "usd",
        ),
        DecidedQuote(
            "q2", "won", ago(7200), ContactSummary("p12", "June Park", "+14155560191"),
            description = "New water heater", amount_cents = 185_000, currency = "usd",
        ),
    )
    fun on(days: Long, hour: Int) = now.plusDays(days).withHour(hour).withMinute(0).withSecond(0).withNano(0).toInstant().toString()
    fun day(days: Long) = now.toLocalDate().plusDays(days).toString()
    fun said(text: String, minutes: Long) =
        ConversationSnippet("m$minutes", "inbound", text, created_at = ago(minutes), has_attachments = false)
    fun owed(id: String, who: String, what: String, cents: Int, days: Long) = PaymentRequest(
        id, "c-$id", amount_cents = cents, description = what, created_at = ago(days * 24 * 60),
        allowed_actions = listOf("mark_paid", "remind"), contact = PaymentContact(who, "+14155560150"),
    )
    fun quote(id: String, who: String, what: String, cents: Int, status: String, days: Long) = Quote(
        id = id, conversation_id = "c-$id", amount_cents = cents, currency = "usd", description = what, status = status,
        sent_at = ago(days * 24 * 60), allowed_actions = listOf("remind", "accept"), contact = QuoteContact(who, "+14155560151"),
    )
    return ForYouContent(
        forYou = ForYou(
            text_alerts = listOf(ForYouTextAlert("c1", "text_failed", ContactSummary("p1", "Jake Thompson", "+14155560144"))),
            follow_ups = listOf(
                ForYouFollowUp(
                    "c2", "open", ContactSummary("p2", "Priya Natarajan", "+14155560122"),
                    last_message_at = ago(6000), due_at = ago(60), note = "Chase the deck quote",
                ),
            ),
            waiting_on_you = listOf(
                ForYouWaiting(
                    "c3", "open", ContactSummary("p3", "Maria Alvarez", "+14155560111"), last_message_at = ago(1500),
                    last_message = said("Sounds good. One more thing, the upstairs bathroom faucet has really low pressure", 1500),
                ),
            ),
            my_tasks = listOf(
                ForYouTask("t1", "Send Dana the estimate", due_on = day(-1), overdue = true, customer = "Dana Whitcomb"),
                ForYouTask("t2", "Replace the shower valve", scheduled_at = on(0, 14), customer = "Jake Thompson", address = "12 Oak Street"),
                ForYouTask("t3", "Repipe the upstairs bath", scheduled_at = on(3, 9), customer = "Priya Natarajan", address = "4 Mill Road"),
                ForYouTask("t4", "Order the tiles"),
            ),
            triage = ForYouTriage(
                conversations = listOf(
                    ForYouTriageConversation(
                        "c4", "new", ContactSummary("p4", null, "+14155560133"), last_message_at = ago(24),
                        last_message = said("Hey do you guys do tankless installs? Ballpark for a 2 bath house?", 24),
                    ),
                ),
                tasks = listOf(
                    ForYouTriageTask("t5", "Swap the kitchen faucet", due_on = day(-2), overdue = true),
                    ForYouTriageTask("t6", "Replace the back steps", customer = "Maria Alvarez"),
                    ForYouTriageTask("t7", "Quote the fence", due_at = on(2, 15)),
                ),
            ),
            totals = ForYouTotals(
                waiting_on_you = 1, my_tasks = 4, triage_conversations = 1, triage_tasks = 3, follow_ups = 1,
            ),
        ),
        moneyOwed = MoneyOwed(
            data = listOf(
                owed("r1", "Maria Alvarez", "Water heater, second half", 45_000, 9),
                owed("r2", "Sam Ortiz", "Drain clearing", 18_500, 4).copy(reminded_at = ago(60), allowed_actions = listOf("mark_paid")),
                owed("r3", "Lee Chan", "Bathroom rough-in", 120_000, 0).copy(allowed_actions = listOf("mark_paid")),
            ),
            total = 3,
            totals = listOf(MoneyTotal("usd", 183_500)),
        ),
        quotes = listOf(
            quote("q1", "Priya Natarajan", "New deck boards", 280_000, QuoteStatus.VIEWED, 5)
                .copy(options = listOf(QuoteOption("Pine", 280_000), QuoteOption("Cedar", 415_000))),
            quote("q2", "Ada Bell", "Paint the hallway", 64_000, QuoteStatus.SENT, 2),
            quote("q3", "Tom Reyes", "Fix the gate", 32_000, QuoteStatus.VIEWED, 6).copy(reminded_at = ago(60), allowed_actions = listOf("accept")),
            quote("q4", "Nina Cole", "Stain the fence", 41_000, QuoteStatus.SENT, 1).copy(failed_text = FailedText("m4", send_again = true)),
        ),
        recentCalls = listOf(
            Call(
                id = "k1", call_session_id = "s1", caller_e164 = "+14155560134", contact_name = "Dana Whitcomb", conversation_id = "c1",
                outcome = CallOutcome.ANSWERED, direction = "inbound", forward_seconds = 184, started_at = ago(30),
            ),
            Call(
                id = "k2", call_session_id = "s2", caller_e164 = "+14155560155", contact_name = "Leo Martin", conversation_id = "c9",
                outcome = CallOutcome.MISSED, direction = "inbound", started_at = ago(40),
            ),
            Call(
                id = "k2b", call_session_id = "s2b", caller_e164 = "+14155560155", contact_name = "Leo Martin", conversation_id = "c9",
                outcome = CallOutcome.MISSED, direction = "inbound", started_at = ago(41),
            ),
            Call(
                id = "k3", call_session_id = "s3", caller_e164 = "+14155560145", contact_name = "Sam Ortiz", conversation_id = "c3",
                outcome = CallOutcome.MISSED, direction = "outbound", started_at = ago(240),
            ),
            Call(
                id = "k4", call_session_id = "s4", caller_e164 = "+14155560122", contact_name = "Priya Natarajan", conversation_id = "c2",
                outcome = CallOutcome.VOICEMAIL, direction = "inbound", started_at = ago(1500), voicemail_heard = false,
            ),
        ),
        responseTime = ResponseTimeReport(
            leads = 14, answered = 12, unanswered = 2, median_seconds = 372.0,
            unanswered_customers = listOf(
                UnansweredCustomer("c20", ContactSummary("p20", "Ella Novak", "+14155560188"), ago(2 * 1440)),
                UnansweredCustomer("c21", ContactSummary("p21", null, "+14155560189"), ago(9 * 1440)),
            ),
            business_hours = ResponseTimeSide(leads = 10, answered = 10, median_seconds = 240.0),
            after_hours = ResponseTimeSide(leads = 4, answered = 2, median_seconds = 5_400.0),
            by_number = listOf(
                ResponseTimeNumber("n2", "+14155560177", label = "Truck line", leads = 5, answered = 4, median_seconds = 660.0),
                ResponseTimeNumber("n1", "+14155560100", leads = 9, answered = 8, median_seconds = 300.0),
            ),
            baseline = ResponseTimeBaseline(leads = 5, answered = 5, median_seconds = 10_800.0),
            improved_by_seconds = 10_428.0,
        ),
        satisfaction = SatisfactionReport(
            asked = 20, answered = 12, average = 4.6, distribution = mapOf("5" to 9, "4" to 2, "2" to 1), minimum_sample = 5,
            poor = 1, poor_jobs = listOf(PoorRatedJob("t9", 2, "Fix the kitchen tap")),
            baseline = SatisfactionBaseline(answered = 9, average = 4.1), improved_by = 0.5,
        ),
        pipeline = PipelineReportResponse(days = 30, current = PipelineReport(quoted = 5, won = 1, lost = 1, open = 3, decided = decided)),
        leadSources = LeadSourceReport(
            sources = listOf(LeadSourceCount("s1", "Google", by_number = 6, total = 6), LeadSourceCount("s2", "Truck", by_number = 3, total = 3)),
            unknown = 2, total = 11,
        ),
    )
}

private fun version(title: String, daysAhead: Long, from: Int, to: Int): ScheduleDecisionSnapshot {
    val zone = ZoneId.systemDefault()
    val at = { hour: Int -> LocalDate.now(zone).plusDays(daysAhead).atTime(hour, 0).atZone(zone).toInstant().toString() }
    return ScheduleDecisionSnapshot(start = at(from), end = at(to), time_zone = zone.id, title = title)
}

/** A task whose calendar event somebody changed. */
internal fun changed(
    id: String,
    title: String,
    state: String,
    condition: String = state,
    refusal: String? = null,
    theirTitle: String = title,
    notes: Boolean = false,
) = ScheduleDecision(
    id = id,
    state = state,
    provider_condition = condition,
    allowed_actions = when (state) {
        "conflict" -> listOf("resolve_conflict")
        "event_removed" -> listOf("resolve_event_removed")
        else -> emptyList()
    },
    task = ScheduleDecisionTask("task $id", title),
    connection = ScheduleDecisionConnection(ZoneId.systemDefault().id, "google"),
    ours = version(title, 0, 9, 11),
    theirs = version(theirTitle, 1, 13, 15),
    differences = ScheduleDecisionDifferences(notes),
    refusal = refusal?.let(::ScheduleDecisionRefusal),
)
