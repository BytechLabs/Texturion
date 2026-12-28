package com.loonext.android.features.compose

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performFirstLinkClick
import com.loonext.android.core.model.DestinationClock
import com.loonext.android.core.model.OutboundMedia
import com.loonext.android.features.thread.PickedMention
import com.loonext.android.ui.theme.LoonextTheme
import java.time.Instant
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class TheirTimezoneLinkTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private object NoDrafts : ComposerDrafts {
        override suspend fun load(conversationId: String) = ""
        override suspend fun save(conversationId: String, text: String) = Unit
        override suspend fun clear(conversationId: String) = Unit
        override suspend fun loadMentions(conversationId: String) = emptyList<PickedMention>()
        override suspend fun saveMentions(conversationId: String, mentions: List<PickedMention>) = Unit
    }

    private fun show(
        source: String,
        typed: String = "On it",
        onScheduleSend: (suspend (String, List<OutboundMedia>, String, Boolean) -> ScheduleOutcome)? = null,
        onSetTheirTimezone: () -> Unit = {},
    ) {
        val state = ComposerState("timezone", NoDrafts).apply { onTextChange(typed) }
        compose.setContent {
            LoonextTheme {
                ThreadComposer(
                    state = state,
                    noteOnly = false,
                    banner = null,
                    contactName = "Dana Whitcomb",
                    businessName = "Loonext Fencing",
                    loadTemplates = { emptyList() },
                    onSendText = { _, _, _, _ -> true },
                    onSaveNote = { _, _, _, _ -> },
                    onNotice = {},
                    destinationClock = DestinationClock(
                        timezone = "America/Toronto",
                        source = source,
                        local_hour = 21,
                        quiet = true,
                    ),
                    onSetTheirTimezone = onSetTheirTimezone,
                    onScheduleSend = onScheduleSend,
                )
            }
        }
    }

    @Test
    fun `an unknown time zone is set on the contact`() {
        var opened = 0
        show("company") { opened++ }
        compose.onNodeWithText("Set their time zone", substring = true).performFirstLinkClick()
        compose.runOnIdle { assertEquals(1, opened) }
    }

    @Test
    fun `one press sends it in their morning`() {
        val sent = mutableListOf<Pair<String, Instant>>()
        show("contact", onScheduleSend = { body, _, at, _ ->
            sent += body to Instant.parse(at)
            ScheduleOutcome.Scheduled
        })
        compose.onNodeWithText("Send at 8\u00A0AM").performClick()
        compose.waitUntil(30_000) { sent.isNotEmpty() }
        val (body, at) = sent.single()
        assertEquals("On it", body)
        assertEquals(8, at.atZone(ZoneId.of("America/Toronto")).hour)
    }

    @Test
    fun `their own hour offers no correction`() {
        show("contact")
        compose.onNodeWithText("It's about 9\u00A0PM where they are.").assertExists()
    }

    @Test
    fun `nothing is said about their night before there is something to send`() {
        show("contact", typed = "")
        compose.onNodeWithText("It's about 9\u00A0PM where they are.").assertDoesNotExist()
    }
}
