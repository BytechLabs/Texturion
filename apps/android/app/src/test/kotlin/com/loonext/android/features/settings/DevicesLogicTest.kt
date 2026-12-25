package com.loonext.android.features.settings

import com.loonext.android.core.model.Member
import com.loonext.android.core.model.MemberRole
import com.loonext.android.core.model.MessageLocale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * #236 — the pieces of the signed-in-devices screen that are logic
 * rather than layout, and that are hand-ported to three clients (so a silent
 * divergence here is a real risk rather than a theoretical one).
 */
class DevicesLogicTest {
    private fun session(
        id: String,
        client: String = SessionClient.ANDROID,
        current: Boolean = false,
        lastActive: String = "2026-07-28T10:00:00Z",
    ) = DeviceSession(
        id = id,
        client = client,
        signed_in_at = "2026-07-01T10:00:00Z",
        last_active_at = lastActive,
        current = current,
    )

    @Test
    fun `names each app, and says so plainly when it does not know`() {
        assertEquals("Web browser", deviceClientLabel(SessionClient.WEB))
        assertEquals("Android app", deviceClientLabel(SessionClient.ANDROID))
        assertEquals("iPhone or iPad", deviceClientLabel(SessionClient.IOS))
        // A client that predates the X-Client header. "Unrecognised device" is
        // the row somebody SHOULD look twice at, so it must not read as a bug.
        assertEquals("Unrecognised device", deviceClientLabel(SessionClient.UNKNOWN))
        assertEquals("Unrecognised device", deviceClientLabel("something-new"))
        assertEquals("Navigateur web", deviceClientLabel(SessionClient.WEB, MessageLocale.FR_CA))
    }

    private fun teammate(id: String, name: String, role: String = MemberRole.MEMBER, removedAt: String? = null) = Member(
        id = "m-$id",
        user_id = "u-$id",
        role = role,
        display_name = name,
        deactivated_at = removedAt,
        created_at = "2026-01-01T00:00:00Z",
    )

    private fun signedIn(memberId: String, lastActive: String) = WorkspaceSession(
        id = "$memberId-$lastActive",
        member_id = memberId,
        signed_in_at = "2026-07-01T10:00:00Z",
        last_active_at = lastActive,
    )

    @Test
    fun `offers the sign-outs the server will take`() {
        val members = listOf(
            teammate("owner", "Sam", MemberRole.OWNER),
            teammate("admin", "Avery", MemberRole.ADMIN),
            teammate("tech", "Riley"),
            teammate("gone", "Alex", removedAt = "2026-06-01T00:00:00Z"),
        )
        assertEquals(listOf("m-admin", "m-tech"), teammatesToSignOut(members, "u-owner").map { it.id })
        assertEquals(listOf("m-tech"), teammatesToSignOut(members, "u-admin").map { it.id })
    }

    @Test
    fun `gives each teammate one row, latest first`() {
        val rows = devicesByTeammate(
            listOf(
                signedIn("m-tech", "2026-07-20T12:00:00Z"),
                signedIn("m-tech", "2026-07-21T12:00:00Z"),
                signedIn("m-admin", "2026-07-26T12:00:00Z"),
                signedIn("m-somebody-else", "2026-07-28T12:00:00Z"),
            ),
            listOf(teammate("tech", "Riley"), teammate("admin", ""), teammate("away", "Jo")),
            "A teammate",
        )
        assertEquals(
            listOf(
                TeammateDevices("m-admin", "A teammate", 1, "2026-07-26T12:00:00Z"),
                TeammateDevices("m-tech", "Riley", 2, "2026-07-21T12:00:00Z"),
            ),
            rows,
        )
    }

    @Test
    fun `puts the phone in your hand first, whatever its activity says`() {
        val ordered = orderMyDevices(
            listOf(
                session("busy-laptop", lastActive = "2026-07-28T18:00:00Z"),
                session("this-phone", current = true, lastActive = "2026-07-20T09:00:00Z"),
                session("old-tablet", lastActive = "2026-07-25T09:00:00Z"),
            ),
        )
        // The device being read on comes first even though it is the LEAST
        // recently active — the reader has to identify and dismiss it before
        // any other row means anything.
        assertEquals("this-phone", ordered.first().id)
        // Everything else falls back to most recently active.
        assertEquals(listOf("busy-laptop", "old-tablet"), ordered.drop(1).map { it.id })
    }

    @Test
    fun `leaves an empty list empty rather than inventing a row`() {
        assertTrue(orderMyDevices(emptyList()).isEmpty())
    }
}
