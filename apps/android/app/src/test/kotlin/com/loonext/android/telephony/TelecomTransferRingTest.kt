package com.loonext.android.telephony

import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class TelecomTransferRingTest {
    @Test
    fun `a different transfer rings while the old Telecom call is closing`() = runTest {
        val bridge = IncomingRings()
        val registry = TelecomCallRegistry(ApplicationProvider.getApplicationContext(), backgroundScope, bridge)

        registry.ensureIncomingCall("session", "Original caller", "")
        registry.disconnect("session")
        registry.ensureIncomingCall("session", "Original duplicate", "")
        registry.ensureIncomingCall("session", "First transfer", "", transferId = "first-attempt")
        registry.ensureIncomingCall("session", "Duplicate transfer", "", transferId = "first-attempt")
        registry.disconnect("session")
        registry.ensureIncomingCall("session", "Late transfer duplicate", "", transferId = "first-attempt")
        registry.ensureIncomingCall("session", "Second transfer", "", transferId = "second-attempt")

        assertEquals(listOf("Original caller", "First transfer", "Second transfer"), bridge.posted)
    }

    @Test
    fun `a transfer wake cannot replace a live ring for the same session`() = runTest {
        val bridge = IncomingRings()
        val registry = TelecomCallRegistry(ApplicationProvider.getApplicationContext(), backgroundScope, bridge)

        registry.ensureIncomingCall("session", "Original caller", "")
        registry.ensureIncomingCall("session", "Transfer", "", transferId = "attempt")

        assertEquals(listOf("Original caller"), bridge.posted)
    }

    @Test
    fun `the call names the caller on a ring that began with only a number`() = runTest {
        val bridge = IncomingRings(acceptsLeg = true)
        val registry = TelecomCallRegistry(ApplicationProvider.getApplicationContext(), backgroundScope, bridge)

        registry.ensureIncomingCall("session", "", "+14155550134")
        registry.ensureIncomingCall("session", "Dana Fix-It", "+14155550134")
        registry.ensureIncomingCall("session", "Dana Fix-It", "+14155550134")

        assertEquals("it rang once", 1, bridge.posted.size)
        assertEquals(listOf("Dana Fix-It" to "+14155550134"), bridge.updated)

        registry.onLegBound("session", "leg")
        registry.answerFromNotification("session")
        registry.ensureIncomingCall("session", "Somebody Else", "+14155550134")
        assertEquals("an answered call is not a ring any more", 1, bridge.updated.size)
    }

    @Test
    fun `a call that knows less than the push leaves the name alone`() = runTest {
        val bridge = IncomingRings()
        val registry = TelecomCallRegistry(ApplicationProvider.getApplicationContext(), backgroundScope, bridge)

        registry.ensureIncomingCall("named", "Dana Fix-It", "+14155550134")
        registry.ensureIncomingCall("named", "+14155550134", "+14155550134")
        registry.ensureIncomingCall("named", "Unknown caller", "")

        assertEquals(emptyList<Pair<String, String>>(), bridge.updated)
    }

    @Test
    fun `an answered update keeps the accepted local call through media and terminal cleanup`() = runTest {
        val bridge = IncomingRings(acceptsLeg = true)
        val registry = TelecomCallRegistry(ApplicationProvider.getApplicationContext(), backgroundScope, bridge)

        registry.ensureIncomingCall("session", "Caller", "")
        registry.onLegBound("session", "leg")
        assertTrue(registry.answerFromNotification("session"))
        registry.disconnect("session", unansweredOnly = true)
        assertTrue(registry.hasActiveCalls())

        registry.driveInbound("session", "leg", TelecomCallReducer.LegState.ACTIVE)
        registry.disconnect("session", unansweredOnly = true)
        assertTrue(registry.hasActiveCalls())

        registry.disconnect("session")
        assertFalse(registry.hasActiveCalls())
    }

    @Test
    fun `another device answering clears the original ring without an accepted leg`() = runTest {
        val bridge = IncomingRings()
        val registry = TelecomCallRegistry(ApplicationProvider.getApplicationContext(), backgroundScope, bridge)

        registry.ensureIncomingCall("session", "Caller", "")
        registry.disconnect("session", unansweredOnly = true)
        assertFalse(registry.hasActiveCalls())

        registry.ensureIncomingCall("unbound", "Other caller", "")
        assertTrue(registry.answerFromNotification("unbound"))
        registry.disconnect("unbound", unansweredOnly = true)
        assertFalse(registry.hasActiveCalls())
    }

    @Test
    fun `every ring and call ends together`() = runTest {
        val bridge = IncomingRings(acceptsLeg = true)
        val registry = TelecomCallRegistry(ApplicationProvider.getApplicationContext(), backgroundScope, bridge)
        registry.ensureIncomingCall("answered", "Caller", "")
        registry.onLegBound("answered", "leg")
        assertTrue(registry.answerFromNotification("answered"))
        registry.ensureIncomingCall("ringing", "Other caller", "")

        registry.disconnectAll()

        assertFalse(registry.hasActiveCalls())
        assertTrue("ringing" in bridge.cancelled)
    }

    private class IncomingRings(private val acceptsLeg: Boolean = false) : TelecomCallRegistry.Bridge {
        val posted = mutableListOf<String>()
        val updated = mutableListOf<Pair<String, String>>()
        val cancelled = mutableListOf<String>()

        override fun updateIncomingCall(session: String, callerName: String, callerNumber: String) {
            updated += callerName to callerNumber
        }

        override fun showIncomingCall(session: String, callerName: String, callerNumber: String) {
            posted += callerName
        }

        override fun acceptLeg(session: String) = acceptsLeg
        override fun endLeg(session: String) = Unit
        override fun holdLeg(session: String, hold: Boolean) = Unit
        override fun declineMine() = Unit
        override fun declineSession(session: String) = Unit
        override fun releaseHeldSession(session: String) = Unit
        override fun onAnswerFailedTeardown(session: String) = Unit
        override fun mirrorRouteToTelnyx(route: AudioRoute) = Unit
        override fun onCallRegistered(session: String, callerName: String, callerNumber: String) = Unit
        override fun onCallUnregistered(session: String) = Unit
        override fun cancelIncomingCall(session: String) {
            cancelled += session
        }
    }
}
