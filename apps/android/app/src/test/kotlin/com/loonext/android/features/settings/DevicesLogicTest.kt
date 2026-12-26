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
        place: String? = null,
        agent: String? = null,
    ) = DeviceSession(
        id = id,
        client = client,
        location = place,
        user_agent = agent,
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
                signedIn("m-tech", "2026-07-19T12:00:00Z").copy(client = SessionClient.WEB),
                signedIn("m-admin", "2026-07-26T12:00:00Z"),
                signedIn("m-somebody-else", "2026-07-28T12:00:00Z"),
            ),
            listOf(teammate("tech", "Riley"), teammate("admin", ""), teammate("away", "Jo")),
        )
        assertEquals(
            listOf(
                Triple("m-admin", "A teammate", listOf("2026-07-26T12:00:00Z")),
                Triple("m-tech", "Riley", listOf("2026-07-21T12:00:00Z", "2026-07-19T12:00:00Z")),
            ),
            rows.map { row -> Triple(row.memberId, row.name, row.devices.map { it.lastActiveAt }) },
        )
    }

    @Test
    fun `puts sign-ins of the same name and place on one line with the latest time`() {
        val chrome = "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140.0 Safari/537.36"
        val devices = foldDevices(
            listOf(
                session("old", SessionClient.WEB, lastActive = "2026-07-20T10:00:00Z", place = "Toronto", agent = chrome),
                session("new", SessionClient.WEB, lastActive = "2026-07-28T10:00:00Z", place = "Toronto", agent = "$chrome x"),
                session("elsewhere", SessionClient.WEB, lastActive = "2026-07-19T10:00:00Z", place = "Hamilton", agent = chrome),
                session("no place", SessionClient.WEB, lastActive = "2026-07-18T10:00:00Z", agent = chrome),
                session("the app", lastActive = "2026-07-17T10:00:00Z", place = "Toronto"),
            ),
        )
        assertEquals(
            listOf(listOf("new", "old"), listOf("elsewhere"), listOf("no place"), listOf("the app")),
            devices.map { it.sessionIds },
        )
        assertEquals("Chrome on Windows", devices.first().name)
        assertEquals("2026-07-28T10:00:00Z", devices.first().lastActiveAt)
    }

    @Test
    fun `keeps the phone in your hand first and alone, whatever its activity says`() {
        val devices = foldDevices(
            listOf(
                session("twin", lastActive = "2026-07-28T18:00:00Z"),
                session("this-phone", current = true, lastActive = "2026-07-20T09:00:00Z"),
                session("second-twin", lastActive = "2026-07-25T09:00:00Z"),
            ),
        )
        assertEquals(listOf(listOf("this-phone"), listOf("twin", "second-twin")), devices.map { it.sessionIds })
        assertTrue(devices.first().current)
    }

    @Test
    fun `leaves an empty list empty rather than inventing a row`() {
        assertTrue(foldDevices(emptyList()).isEmpty())
    }
}
