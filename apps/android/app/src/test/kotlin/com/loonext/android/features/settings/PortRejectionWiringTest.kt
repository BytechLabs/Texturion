package com.loonext.android.features.settings

import com.loonext.android.core.model.RejectionDomain
import com.loonext.android.core.model.explainRejection
import com.loonext.android.core.model.readRejection
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File

/** A turned-down transfer is fixed in the form, at the field or file the shared catalogue names. */
class PortRejectionWiringTest {

    /** What a carrier writes, and what each one is about. */
    private val routedReasons = mapOf(
        "Invalid account number on record" to "account_number",
        "AUTH_PERSON_MISMATCH" to "auth_person_name",
        "CUSTOMER_NAME_MISMATCH" to "entity_name",
        "SERVICE_ADDRESS_MISMATCH" to "service_street",
        "PORT_OUT_PIN_INVALID" to "pin_passcode",
        "LOA_MISMATCH" to "loa",
        "INVOICE_ILLEGIBLE" to "invoice",
    )

    @Test
    fun `everything the catalogue names is in the form`() {
        val src = readMainSource("features/settings/PortCards.kt")
        for ((reason, expected) in routedReasons) {
            val guidance = explainRejection(RejectionDomain.PORT, reason)
            assertNotNull("the catalogue stopped recognising \"$reason\"", guidance)
            assertEquals("\"$reason\" routes somewhere new", expected, guidance!!.field)
            assertTrue(
                "\"$reason\" is about \"$expected\", which the form doesn't have",
                src.contains("key = \"$expected\"") || src.contains("file(\"$expected\""),
            )
        }
    }

    private fun refused(reason: String, hasInvoice: Boolean = true) = PortRequest(
        id = "p1", phone_e164 = "+14165550144", country = "CA", status = PortStatus.EXCEPTION,
        rejection_reason = reason, has_loa = true, has_invoice = hasInvoice, has_account_number = true,
    )

    @Test
    fun `the form opens on what was refused or is missing`() {
        assertEquals(setOf("account_number"), whatToFix(refused("ACCOUNT_NUMBER_MISMATCH")))
        assertEquals(setOf("loa", "invoice"), whatToFix(refused("LOA_MISMATCH", hasInvoice = false)))
        // The whole address was turned down, whichever line of it is wrong.
        assertEquals(
            setOf("service_street", "service_locality", "service_admin_area", "service_postal_code"),
            whatToFix(refused("SERVICE_ADDRESS_MISMATCH")),
        )
        assertNull(whatToFix(refused("Call us about this line")))
    }

    @Test
    fun `a Canadian mobile number needs no PIN unless its carrier turned one down`() {
        val mobile = refused("ACCOUNT_NUMBER_MISMATCH").copy(is_wireless = true)
        assertEquals(setOf("account_number"), whatToFix(mobile))
        assertEquals(setOf("account_number", "pin_passcode"), whatToFix(mobile.copy(country = "US")))
        assertTrue("pin_passcode" in whatToFix(mobile.copy(rejection_reason = "PASSCODE_PIN_INVALID"))!!)
        val sent = mobile.copy(status = PortStatus.IN_PROCESS, rejection_reason = null)
        assertTrue(portStateLine(sent)!!.startsWith("Your carrier will text (416) 555-0144. Reply Yes within 90 minutes"))
        assertEquals("Reply Yes to your carrier's text", portRowLine(sent))
        assertFalse("90" in portStateLine(sent.copy(country = "US"))!!)
    }

    @Test
    fun `an account number and PIN left blank stay as they are`() {
        val form = PortForm("Northside", "Dana Chen", street = "12 King St W", locality = "Toronto", adminArea = "ON", postalCode = "M5H 1A1")
        assertFalse(form.isComplete(needsPin = true, onFile = setOf("account_number")))
        assertTrue(form.isComplete(needsPin = true, onFile = setOf("account_number", "pin_passcode")))
        val sent = form.fieldsJson(asksForPin = true).keys
        assertFalse("account_number" in sent || "pin_passcode" in sent)
    }

    @Test
    fun `the carrier's own words reach the customer, and its codes do not`() {
        assertNull(explainRejection(RejectionDomain.PORT, null))
        val code = readRejection(RejectionDomain.PORT, "ERR_9471_VENDOR_SPECIFIC")
        assertTrue(code.known.isEmpty())
        assertNull(code.said)
        assertEquals("Call us about this line", readRejection(RejectionDomain.PORT, "Call us about this line").said)
    }

    @Test
    fun `the statuses that have a date match the shared module`() {
        val shared = repoFile("packages/shared/src/porting.ts")
            .substringAfter("PORT_DATED_STATUSES")
            // Past the type, which has brackets of its own.
            .substringAfter("= [")
            .substringBefore("]")
        assertEquals(
            Regex("\"([a-z-]+)\"").findAll(shared).map { it.groupValues[1] }.toSet(),
            PORT_DATED_STATUSES,
        )
    }

    /** Walk UP to the repo root, so the shared module can be read from Gradle. */
    private fun repoFile(relative: String): String {
        var dir: File? = File("").absoluteFile
        while (dir != null) {
            val candidate = File(dir, relative)
            if (candidate.exists()) return candidate.readText()
            dir = dir.parentFile
        }
        fail("$relative not found walking up from ${File("").absolutePath}")
        error("unreachable")
    }

    private fun mainRoot(): File {
        val bases = listOf(
            "src/main/kotlin/com/loonext/android",
            "app/src/main/kotlin/com/loonext/android",
            "apps/android/app/src/main/kotlin/com/loonext/android",
        )
        for (base in bases) {
            val dir = File(base)
            if (dir.exists()) return dir
        }
        fail("main source root not found (cwd=${File(".").absolutePath})")
        error("unreachable")
    }

    private fun readMainSource(relative: String): String {
        val f = File(mainRoot(), relative)
        if (!f.exists()) fail("source not found: $relative")
        return f.readText()
    }
}
