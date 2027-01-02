package com.loonext.android.features.thread

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performFirstLinkClick
import androidx.compose.ui.text.LinkAnnotation
import com.loonext.android.core.model.AlsoTo
import com.loonext.android.core.model.Message
import com.loonext.android.core.model.MessageDirection
import com.loonext.android.ui.theme.LoonextTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w390dp-h844dp-xhdpi")
class AlsoSentToTest {
    @get:Rule
    val compose = createComposeRule()

    private fun text(id: String, direction: String, vararg to: String) = Message(
        id = id,
        conversation_id = "c1",
        direction = direction,
        body = "hi",
        created_at = "2026-07-15T13:54:00Z",
        also_to = to.map { AlsoTo(it) }.ifEmpty { null },
    )

    @Test
    fun `the others are named at the last text that went to them, and again when they change`() {
        val inbound = MessageDirection.INBOUND
        val oldestFirst = listOf(
            text("alone", inbound),
            text("first", inbound, "+1", "+2"),
            text("ours", MessageDirection.OUTBOUND),
            text("same", inbound, "+2", "+1"),
            text("fewer", inbound, "+2"),
            text("private", inbound),
            text("again", inbound, "+2"),
        )
        assertEquals(setOf("same", "fewer", "again"), lastToSameOthers(oldestFirst.reversed()))
    }

    @Test
    fun `a text that went to others says who, and that only the customer gets the reply`() {
        val pressed = mutableListOf<String>()
        compose.setContent {
            LoonextTheme {
                OthersLine(
                    others = listOf(AlsoTo("+14155550101", "k2", "Dana Sample"), AlsoTo("+14155550102"), AlsoTo("+14155550103")),
                    replyGoesTo = "Maria",
                    onOpenContact = { pressed += it },
                    onSelectPhone = { pressed += it },
                )
            }
        }
        val line = compose.onNodeWithText("Also sent to Dana Sample and 2 others. Only Maria gets your reply.")
        line.assertIsDisplayed()
        line.performFirstLinkClick()
        assertEquals(listOf("k2"), pressed)
        line.performFirstLinkClick { (it.item as LinkAnnotation.Clickable).tag == "2 others" }
        compose.onNodeWithText("Also sent to Dana Sample, (415)\u00A0555-0102, and (415)\u00A0555-0103", substring = true).assertIsDisplayed()
    }
}
