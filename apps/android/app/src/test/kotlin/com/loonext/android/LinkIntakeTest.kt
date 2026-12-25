package com.loonext.android

import android.net.Uri
import com.loonext.android.push.APP_ORIGIN
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class LinkIntakeTest {
    private val id = "c0000000-0000-4000-8000-000000000001"
    private val member = "d0000000-0000-4000-8000-000000000002"

    private fun open(link: String) = parseDeepLink(Uri.parse(link))

    @Test
    fun `links to the app's own address open`() {
        assertEquals(DeepLink.Thread(id), open("$APP_ORIGIN/inbox/$id"))
        assertEquals(
            DeepLink.Dial("+15552223333", id, member),
            open("$APP_ORIGIN/calls?dial=%2B15552223333&workspace=$id&member=$member"),
        )
    }

    @Test
    fun `links to any other address do not`() {
        val host = Uri.parse(APP_ORIGIN).host
        for (origin in listOf(
            "http://$host",
            "https://example.com",
            "https://$host.example.com",
            "https://someone@$host",
            "https://$host:8443",
            "loonext://$host",
        )) {
            assertNull(origin, open("$origin/inbox/$id"))
        }
        assertNull(open("mailto:someone@example.com"))
    }

    @Test
    fun `a dial link needs a whole workspace and member`() {
        assertEquals(
            DeepLink.Calls(null),
            open("$APP_ORIGIN/calls?dial=%2B15552223333&workspace=one&member=$member"),
        )
    }
}
