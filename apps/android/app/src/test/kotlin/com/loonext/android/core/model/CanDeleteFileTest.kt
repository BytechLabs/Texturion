package com.loonext.android.core.model

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Who is offered the delete on a file. The server refuses everybody else. */
class CanDeleteFileTest {
    @Test
    fun `a member may delete the files they added`() {
        assertTrue(canDeleteFile(MemberRole.MEMBER, "me", "me"))
        assertFalse(canDeleteFile(MemberRole.MEMBER, "me", "somebody-else"))
        assertFalse(canDeleteFile(MemberRole.MEMBER, "me", null))
    }

    @Test
    fun `an owner or admin may delete any file`() {
        assertTrue(canDeleteFile(MemberRole.OWNER, "me", "somebody-else"))
        assertTrue(canDeleteFile(MemberRole.ADMIN, "me", null))
    }

    @Test
    fun `a read-only member deletes nothing`() {
        assertFalse(canDeleteFile(MemberRole.READ_ONLY, "me", "me"))
    }
}
