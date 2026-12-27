package com.loonext.android.features.contacts

import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Clock
import java.time.Instant
import java.time.ZoneId

/**
 * The consent card's one line — ported copy from the web /contacts/[id]
 * ConsentLine, so the two clients never explain consent differently.
 */
class ConsentLineTest {

    private val clock: Clock =
        Clock.fixed(Instant.parse("2026-07-15T12:00:00Z"), ZoneId.of("UTC"))

    private val members = mapOf("u1" to "Dana Fields")
    private fun memberName(userId: String?): String? = members[userId]

    @Test
    fun `no consent recorded teaches how it gets recorded`() {
        assertEquals(
            "No consent recorded yet. Texting them first records that they asked for it.",
            consentLine(null, null, null, ::memberName, clock),
        )
    }

    @Test
    fun `inbound sms reads texted-you-first with the date`() {
        assertEquals(
            "Consent: they texted you first, Jul 8",
            consentLine(
                ConsentSource.INBOUND_SMS,
                "2026-07-08T15:00:00Z",
                null,
                ::memberName,
                clock,
            ),
        )
    }

    @Test
    fun `the date is said in the reader's language`() {
        assertEquals(
            "Consentement : vous a texté en premier, 8 juill.",
            consentLine(ConsentSource.INBOUND_SMS, "2026-07-08T15:00:00Z", null, ::memberName, clock, "fr-CA"),
        )
    }

    @Test
    fun `inbound sms without a date omits the suffix`() {
        assertEquals(
            "Consent: they texted you first",
            consentLine(ConsentSource.INBOUND_SMS, null, null, ::memberName, clock),
        )
    }

    @Test
    fun `inbound call identifies how the customer got in touch`() {
        assertEquals(
            "Consent: they called you first",
            consentLine(ConsentSource.INBOUND_CALL, null, null, ::memberName, clock),
        )
    }

    @Test
    fun `attested consent names the member who recorded it`() {
        assertEquals(
            "Consent recorded by Dana Fields, Jul 8",
            consentLine(
                ConsentSource.ATTESTED,
                "2026-07-08T15:00:00Z",
                "u1",
                ::memberName,
                clock,
            ),
        )
    }

    @Test
    fun `an unresolvable attester is omitted, not faked`() {
        assertEquals(
            "Consent recorded, Jul 8",
            consentLine(
                ConsentSource.ATTESTED,
                "2026-07-08T15:00:00Z",
                "u-gone",
                ::memberName,
                clock,
            ),
        )
    }

    @Test
    fun `import-sourced consent reads as recorded`() {
        assertEquals(
            "Consent recorded",
            consentLine(ConsentSource.IMPORT, null, null, ::memberName, clock),
        )
    }

    @Test
    fun `an unparseable consent date drops the suffix rather than crashing`() {
        assertEquals(
            "Consent: they texted you first",
            consentLine(ConsentSource.INBOUND_SMS, "garbage", null, ::memberName, clock),
        )
    }
}
