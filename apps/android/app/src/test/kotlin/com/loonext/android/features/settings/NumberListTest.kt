package com.loonext.android.features.settings

import com.loonext.android.core.model.CompanyView
import com.loonext.android.core.model.NumberStatus
import com.loonext.android.core.model.PhoneNumberSummary
import com.loonext.android.core.model.SubscriptionStatus
import java.time.ZoneOffset
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What Settings > Numbers shows, and what it says about a transfer. */
class NumberListTest {

    private val line = "+14165550142"

    private fun row(
        id: String = "n1",
        status: String = NumberStatus.ACTIVE,
        source: String? = "provisioned",
        e164: String? = line,
    ) = PhoneNumberSummary(
        id = id,
        status = status,
        country = "CA",
        number_e164 = e164,
        source = source,
        created_at = "2026-01-01T00:00:00Z",
    )

    private fun transfer(
        status: String = PortStatus.PORTED,
        messaging: String? = "ported",
        isBlocked: Boolean = false,
        switchDate: String? = null,
    ) = PortRequest(
        id = "p1",
        phone_e164 = line,
        country = "CA",
        status = status,
        messaging_port_status = messaging,
        foc_date = switchDate,
        assignment_blocked = isBlocked,
    )

    private fun cards(vararg rows: PhoneNumberSummary) = numbersWithCard(rows.toList()).map { it.id }

    @Test
    fun `a working or held number gets a card however it arrived`() {
        val rows = listOf("provisioned", "ported", "hosted").flatMap { source ->
            listOf(NumberStatus.ACTIVE, NumberStatus.SUSPENDED).map { status ->
                row(id = "$source $status", status = status, source = source)
            }
        }
        assertEquals(rows.map { it.id }, numbersWithCard(rows).map { it.id })
    }

    @Test
    fun `a bought number shows while it is set up and after that failed`() {
        assertEquals(
            listOf("setting up", "failed", "older server"),
            cards(
                row("setting up", NumberStatus.PROVISIONING),
                row("failed", NumberStatus.PROVISION_FAILED),
                row("older server", NumberStatus.PROVISIONING, source = null),
            ),
        )
    }

    @Test
    fun `a number on its way or given up gets none`() {
        assertEquals(
            emptyList<String>(),
            cards(
                row(status = NumberStatus.PROVISIONING, source = "ported", e164 = null),
                row(status = NumberStatus.PROVISIONING, source = "hosted"),
                row(status = NumberStatus.RELEASED),
            ),
        )
    }

    @Test
    fun `a transfer stays until its number can text`() {
        val moved = listOf(row(source = "ported"))
        assertTrue(isTransferOpen(transfer(PortStatus.IN_PROCESS), emptyList()))
        assertTrue(isTransferOpen(transfer(PortStatus.EXCEPTION), emptyList()))
        assertTrue(isTransferOpen(transfer(messaging = "activating"), moved))
        assertTrue(isTransferOpen(transfer(isBlocked = true), moved))
        assertFalse(isTransferOpen(transfer(), moved))
        assertFalse(isTransferOpen(transfer(messaging = "not_applicable"), moved))
    }

    @Test
    fun `a cancelled transfer goes at once`() {
        assertFalse(isTransferOpen(transfer(PortStatus.CANCEL_PENDING), emptyList()))
        assertFalse(isTransferOpen(transfer(PortStatus.CANCELLED), emptyList()))
    }

    @Test
    fun `a finished transfer says nothing over a number on hold or given up`() {
        val moved = transfer(messaging = "activating")
        assertFalse(isTransferOpen(moved, listOf(row(status = NumberStatus.SUSPENDED, source = "ported"))))
        assertFalse(isTransferOpen(moved, emptyList()))
    }

    @Test
    fun `a landline order goes once texting is on or was stopped`() {
        val open = listOf(
            TextEnablementStatus.PENDING,
            TextEnablementStatus.IN_PROGRESS,
            TextEnablementStatus.FAILED,
            TextEnablementStatus.COMPLETED,
            TextEnablementStatus.CANCELLED,
        ).filter { isLandlineOrderOpen(landline(it)) }
        assertEquals(
            listOf(TextEnablementStatus.PENDING, TextEnablementStatus.IN_PROGRESS, TextEnablementStatus.FAILED),
            open,
        )
    }

    @Test
    fun `a landline asks for its papers until both are in, or the carrier wants better ones`() {
        assertTrue(needsDocuments(landline(TextEnablementStatus.PENDING)))
        assertFalse(needsDocuments(landline(TextEnablementStatus.PENDING, hasPapers = true)))
        assertTrue(needsDocuments(landline(TextEnablementStatus.ACTION_REQUIRED, hasPapers = true)))
        assertFalse(needsDocuments(landline(TextEnablementStatus.IN_PROGRESS)))
    }

    private fun landline(status: String, hasPapers: Boolean = false) =
        TextEnablementOrder("o1", line, "CA", status, has_loa = hasPapers, has_bill = hasPapers)

    // -- US registration --

    private fun company(country: String, usTexting: Boolean) = CompanyView(
        id = "co_1",
        name = "Northside Plumbing",
        country = country,
        us_texting_enabled = usTexting,
        requested_area_code = "416",
        timezone = "America/Toronto",
        subscription_status = SubscriptionStatus.ACTIVE,
        plan = "starter",
        created_at = "2026-01-01T00:00:00Z",
        updated_at = "2026-01-01T00:00:00Z",
    )

    private fun registration(
        campaign: String?,
        brand: String = RegistrationStatus.APPROVED,
        deactivatedAt: String? = null,
    ) = RegistrationDetailPair(
        brand = detail("brand", brand),
        campaign = campaign?.let { detail("campaign", it, deactivatedAt) },
    )

    private fun detail(kind: String, status: String, deactivatedAt: String? = null) = RegistrationDetail(
        kind = kind,
        status = status,
        sole_proprietor = false,
        submission_count = 1,
        deactivated_at = deactivatedAt,
    )

    @Test
    fun `registration is unfinished until the campaign is approved and still on`() {
        val us = company("US", usTexting = false)
        assertTrue(isRegistrationUnfinished(us, registration(campaign = null)))
        assertTrue(isRegistrationUnfinished(us, registration(RegistrationStatus.PENDING)))
        assertTrue(
            isRegistrationUnfinished(
                us,
                registration(RegistrationStatus.APPROVED, brand = RegistrationStatus.REJECTED),
            ),
        )
        assertTrue(
            isRegistrationUnfinished(
                us,
                registration(RegistrationStatus.APPROVED, deactivatedAt = "2026-02-01T00:00:00Z"),
            ),
        )
        assertFalse(isRegistrationUnfinished(us, registration(RegistrationStatus.APPROVED)))
    }

    @Test
    fun `a Canadian workspace has nothing to finish until it turns US texting on`() {
        assertFalse(isRegistrationUnfinished(company("CA", usTexting = false), registration(campaign = null)))
        assertTrue(isRegistrationUnfinished(company("CA", usTexting = true), registration(campaign = null)))
    }

    // -- the transfer's steps --

    private fun states(port: PortRequest) = portSteps(port).map { it.state }

    @Test
    fun `each step finishes in turn`() {
        val done = PortStepState.Done
        val active = PortStepState.Active
        val todo = PortStepState.Todo
        assertEquals(listOf(active, todo, todo, todo), states(transfer(PortStatus.DRAFT, messaging = null)))
        assertEquals(listOf(done, active, todo, todo), states(transfer(PortStatus.IN_PROCESS, messaging = null)))
        assertEquals(
            listOf(done, done, active, todo),
            states(transfer(PortStatus.FOC_DATE_CONFIRMED, messaging = null)),
        )
        assertEquals(listOf(done, done, done, active), states(transfer(messaging = "activating")))
        assertEquals(listOf(done, done, done, done), states(transfer()))
    }

    @Test
    fun `texting is not live while the old provider still holds it`() {
        assertEquals(PortStepState.Active, states(transfer(isBlocked = true)).last())
    }

    @Test
    fun `nothing is under way after the carrier turned it back`() {
        assertFalse(PortStepState.Active in states(transfer(PortStatus.EXCEPTION, messaging = null)))
    }

    @Test
    fun `the sentence names the day of the switch`() {
        val port = transfer(PortStatus.FOC_DATE_CONFIRMED, null, switchDate = "2026-12-24T15:00:00+00:00")
        assertTrue(portStateLine(port, zone = ZoneOffset.UTC)!!.contains("Thursday, December 24"))
        assertTrue(portStateLine(port, "fr-CA", ZoneOffset.UTC)!!.contains("jeudi 24 décembre"))
        assertEquals("Thursday, December 24", portRowLine(port, zone = ZoneOffset.UTC))
        assertEquals("Le jeudi 24 décembre", portRowLine(port, "fr-CA", ZoneOffset.UTC))
    }

    @Test
    fun `before and after that day the row says what it waits for`() {
        assertEquals("Waiting for your current carrier", portRowLine(transfer(PortStatus.SUBMITTED, null)))
        assertEquals("Turning on texting", portRowLine(transfer(messaging = "activating")))
        assertEquals("Activation des textos", portRowLine(transfer(messaging = "activating"), "fr-CA"))
    }

    @Test
    fun `a refusal is left to the notice that explains it`() {
        assertNull(portStateLine(transfer(PortStatus.EXCEPTION, messaging = null)))
    }

    @Test
    fun `every other state says what is happening`() {
        val spoken = listOf(
            transfer(PortStatus.DRAFT, messaging = null),
            transfer(PortStatus.SUBMITTED, messaging = null),
            transfer(PortStatus.FOC_DATE_CONFIRMED, messaging = null),
            transfer(messaging = "activating"),
            transfer(messaging = "exception"),
            transfer(isBlocked = true),
        ).map { portStateLine(it) }
        assertEquals("each state has its own sentence", spoken.size, spoken.filterNotNull().toSet().size)
        assertTrue(spoken.filterNotNull().none { it.contains("settingsMore.") || it.contains("{") })
    }
}
